#!/usr/bin/env python3
"""Prepare an isolated, complete runtime without modifying global Python."""

import argparse
import json
import os
import shlex
import shutil
import subprocess
import sys
from pathlib import Path


SKILL_ROOT = Path(__file__).resolve().parent.parent


def run(command, **kwargs):
    result = subprocess.run(command, check=False, **kwargs)
    if result.returncode:
        raise RuntimeError(f"Command failed ({result.returncode}): {command[0]}")
    return result


def venv_python(env_dir):
    return env_dir / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def prepare_python(env_dir):
    python = venv_python(env_dir)
    if not python.is_file():
        env_dir.parent.mkdir(parents=True, exist_ok=True)
        run([sys.executable, "-m", "venv", str(env_dir)])
    pip_check = subprocess.run([str(python), "-m", "pip", "--version"], capture_output=True, check=False)
    if pip_check.returncode:
        run([str(python), "-m", "ensurepip", "--upgrade"])
    run([
        str(python), "-m", "pip", "install", "--disable-pip-version-check",
        "-r", str(SKILL_ROOT / "requirements.txt"),
    ])
    code = (
        "import cv2,json,numpy,sys;"
        "cv2.FaceDetectorYN_create(sys.argv[1],'',(320,320),0.6,0.45,5000);"
        "print(json.dumps({'opencv':cv2.__version__,'numpy':numpy.__version__}))"
    )
    result = run([
        str(python), "-c", code, str(SKILL_ROOT / "assets/models/face_detection_yunet_2023mar.onnx"),
    ], capture_output=True, text=True)
    # Keep the venv launcher path. Resolving its symlink would bypass pyvenv.cfg
    # and run the base interpreter without the installed face dependencies.
    return python, json.loads(result.stdout.strip().splitlines()[-1])


def executable_path(value):
    if not value:
        return None
    found = shutil.which(value)
    if found:
        return str(Path(found).resolve())
    path = Path(value).expanduser()
    if path.is_file() and os.access(path, os.X_OK):
        return str(path.resolve())
    return None


def valid_tool(value, kind):
    path = executable_path(value)
    if not path:
        return None
    commands = [[path, "-version"]]
    if kind == "ffmpeg":
        commands.extend([
            [path, "-hide_banner", "-h", "encoder=libx264"],
            [path, "-hide_banner", "-h", "encoder=aac"],
            [path, "-hide_banner", "-h", "filter=gblur"],
            [path, "-hide_banner", "-h", "filter=loudnorm"],
        ])
    try:
        for command in commands:
            result = subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30, check=False)
            if result.returncode:
                return None
    except (OSError, subprocess.TimeoutExpired):
        return None
    return path


def system_ffmpeg():
    ffmpeg = valid_tool(os.environ.get("HEYCLAW_FFMPEG"), "ffmpeg") or valid_tool("ffmpeg", "ffmpeg")
    ffprobe = valid_tool(os.environ.get("HEYCLAW_FFPROBE"), "ffprobe") or valid_tool("ffprobe", "ffprobe")
    if ffmpeg and ffprobe:
        return ffmpeg, ffprobe, "Heyclaw/system"
    return None


def download_ffmpeg(python, out_dir):
    run([
        str(python), "-m", "pip", "install", "--disable-pip-version-check",
        "static-ffmpeg>=3,<4",
    ])
    paths_file = out_dir / "static-ffmpeg-paths.json"
    code = (
        "import json,sys;"
        "from static_ffmpeg import run;"
        "ffmpeg,ffprobe=run.get_or_fetch_platform_executables_else_raise();"
        "open(sys.argv[1],'w',encoding='utf-8').write(json.dumps({'ffmpeg':ffmpeg,'ffprobe':ffprobe}))"
    )
    run([str(python), "-c", code, str(paths_file)])
    paths = json.loads(paths_file.read_text(encoding="utf-8"))
    ffmpeg = valid_tool(paths["ffmpeg"], "ffmpeg")
    ffprobe = valid_tool(paths["ffprobe"], "ffprobe")
    if not ffmpeg or not ffprobe:
        raise RuntimeError("Downloaded FFmpeg/FFprobe failed codec or executable validation")
    return ffmpeg, ffprobe, "workspace static-ffmpeg"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--env-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()
    if sys.version_info < (3, 9):
        raise RuntimeError("Python 3.9 or newer is required")
    env_dir = args.env_dir.expanduser().resolve()
    out_dir = args.out_dir.expanduser().resolve()
    for path in (env_dir, out_dir):
        if path == SKILL_ROOT or SKILL_ROOT in path.parents:
            raise RuntimeError("Environment files and outputs must not be created inside the skill directory")
    out_dir.mkdir(parents=True, exist_ok=True)
    args.out_dir = out_dir

    print("[1/3] Preparing workspace Python and face dependencies...", flush=True)
    python, versions = prepare_python(env_dir)
    print(f"[2/3] OpenCV {versions['opencv']} and NumPy {versions['numpy']} verified.", flush=True)
    tools = system_ffmpeg() or download_ffmpeg(python, args.out_dir)
    ffmpeg, ffprobe, ffmpeg_source = tools
    print(f"[3/3] FFmpeg and FFprobe verified ({ffmpeg_source}).", flush=True)

    report = {
        "status": "ready",
        "python": str(python),
        "opencv": versions["opencv"],
        "numpy": versions["numpy"],
        "ffmpeg": ffmpeg,
        "ffprobe": ffprobe,
        "ffmpeg_source": ffmpeg_source,
        "face_dependency_fallback": "disabled",
    }
    (args.out_dir / "environment.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    exports = {
        "LONG_VIDEO_PYTHON": str(python),
        "HEYCLAW_FFMPEG": ffmpeg,
        "HEYCLAW_FFPROBE": ffprobe,
        "LONG_VIDEO_ENV_READY": "1",
    }
    shell = "".join(f"export {key}={shlex.quote(value)}\n" for key, value in exports.items())
    (args.out_dir / "environment.sh").write_text(shell, encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as exc:
        print(f"Environment setup failed: {exc}", file=sys.stderr)
        raise SystemExit(2)
