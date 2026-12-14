#!/usr/bin/env python3
"""Create a source contact sheet for composition and slide/poster review."""

import argparse
import json
import os
import subprocess
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=12)
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)
    ffmpeg = os.environ.get("HEYCLAW_FFMPEG", "ffmpeg")
    ffprobe = os.environ.get("HEYCLAW_FFPROBE", "ffprobe")
    probe = subprocess.run([
        ffprobe, "-v", "error", "-show_entries",
        "format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels",
        "-of", "json", str(args.source),
    ], capture_output=True, text=True, check=True)
    info = json.loads(probe.stdout)
    duration = float(info["format"]["duration"])
    video_stream = next(item for item in info["streams"] if item["codec_type"] == "video")
    info_path = args.out_dir / "source-info.json"
    sheet_path = args.out_dir / "source-contact-sheet.jpg"
    info_path.write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    interval = max(0.1, duration / max(1, args.samples))
    command = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-i", str(args.source),
        "-vf", f"fps=1/{interval:.6f},scale=320:-2,tile=4x3:padding=4:margin=4:color=white",
        "-frames:v", "1", "-update", "1", "-y", str(sheet_path),
    ]
    subprocess.run(command, check=True)
    print(json.dumps({
        "source_info": str(info_path.resolve()),
        "contact_sheet": str(sheet_path.resolve()),
        "duration": duration,
        "width": video_stream.get("width"),
        "height": video_stream.get("height"),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
