#!/usr/bin/env python3
"""Render resolved edit plans with FFmpeg, without captions or title cards.

Every output uses only source picture and source audio. Multi-part plans may be
reordered; part boundaries are treated as hard cuts. Face mode uses a locked
virtual camera, not continuous recentering.
"""

import argparse
import hashlib
import importlib.util
import json
import math
import os
import re
import subprocess
import sys
from fractions import Fraction
from pathlib import Path

from locking import verify_render_lock
from reframe import render_crop_expression


SKILL_ROOT = Path(__file__).resolve().parent.parent
FFMPEG = os.environ.get("HEYCLAW_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("HEYCLAW_FFPROBE", "ffprobe")
RENDERER_VERSION = 4


def run(command, log_path=None):
    if log_path:
        with log_path.open("w", encoding="utf-8") as log:
            result = subprocess.run(command, stdout=subprocess.PIPE, stderr=log, text=True, check=False)
    else:
        result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode:
        message = result.stderr[-3000:] if result.stderr else f"Command failed with code {result.returncode}"
        raise RuntimeError(message)
    return result


def probe(video):
    result = run([
        FFPROBE, "-v", "error", "-show_entries",
        "format=duration,size:stream=index,codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels",
        "-of", "json", str(video),
    ])
    data = json.loads(result.stdout)
    video_stream = next(item for item in data["streams"] if item["codec_type"] == "video")
    audio_stream = next((item for item in data["streams"] if item["codec_type"] == "audio"), None)
    if audio_stream is None:
        raise RuntimeError("Source has no audio stream; silent export is not part of this skill")
    fps = float(Fraction(video_stream.get("r_frame_rate", "30/1")))
    return {
        "width": int(video_stream["width"]),
        "height": int(video_stream["height"]),
        "fps": fps,
        "duration": float(data["format"]["duration"]),
        "raw": data,
    }


def safe_name(value):
    value = re.sub(r"[\\/:*?\"<>|\r\n]+", "-", value).strip(" .-")
    return value[:70] or "clip"


def concat_filter(parts, offset):
    """Build the final timeline directly from the source; no intermediate MP4."""
    filters = []
    labels = []
    for index, part in enumerate(parts):
        start, end = part["start"] - offset, part["end"] - offset
        filters.append(f"[0:v]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{index}]")
        filters.append(f"[0:a]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{index}]")
        labels.extend([f"[v{index}]", f"[a{index}]"])
    filters.append("".join(labels) + f"concat=n={len(parts)}:v=1:a=1[vcat][acat]")
    return ";".join(filters)


def face_filter(source, clip_dir, info, output_width, output_height, parts, speaker_hint="auto"):
    crop_plan_path = clip_dir / "crop-plan.json"
    cuts = []
    elapsed = 0.0
    for part in parts[:-1]:
        elapsed += part["duration"]
        cuts.append(f"{elapsed:.3f}")
    run([
        sys.executable, str(SKILL_ROOT / "scripts" / "detect_faces.py"), str(source),
        "--model", str(SKILL_ROOT / "assets" / "models" / "face_detection_yunet_2023mar.onnx"),
        "--output", str(crop_plan_path), "--width", str(info["width"]), "--height", str(info["height"]),
        "--cuts", ",".join(cuts), "--ffmpeg", FFMPEG, "--speaker-hint", speaker_hint,
        "--parts", json.dumps([{"start": item["start"], "end": item["end"]} for item in parts]),
    ], clip_dir / "face-detection.log")
    plan = json.loads(crop_plan_path.read_text(encoding="utf-8"))
    if plan["minimum_visible_fraction"] < 0.95 or plan["clipped_samples"] > max(1, len(plan["coverage"]) * 0.02):
        return None, plan, "face plan did not retain enough of the main face"
    expression = render_crop_expression(plan["keyframes"])
    graph = (
        f"[vcat]crop=w={plan['crop_width']}:h={plan['crop_height']}:x='{expression}':y=0,"
        f"scale={output_width}:{output_height}:flags=lanczos,setsar=1,format=yuv420p[outv]"
    )
    return graph, plan, None


def video_filter(mode, info, output_width, output_height, source, clip_dir, parts, speaker_hint="auto"):
    source_ratio = info["width"] / info["height"]
    target_ratio = output_width / output_height
    plan = None
    fallback = None
    if mode == "original":
        return "[vcat]setsar=1,format=yuv420p[outv]", None, None, info["width"], info["height"]
    if mode == "auto":
        if abs(source_ratio - target_ratio) < 0.03:
            mode = "scale"
        elif importlib.util.find_spec("cv2") and importlib.util.find_spec("numpy"):
            mode = "face"
        else:
            raise RuntimeError(
                "OpenCV/NumPy are missing. Run scripts/setup_env.py and source "
                "environment.sh; dependency-based fallback is disabled"
            )
    if mode == "face":
        graph, plan, fallback = face_filter(source, clip_dir, info, output_width, output_height, parts, speaker_hint)
        if graph is not None:
            return graph, plan, None, output_width, output_height
        mode = "full"
    if mode == "full":
        graph = (
            "[vcat]split=2[bgsrc][fgsrc];"
            f"[bgsrc]scale={output_width}:{output_height}:force_original_aspect_ratio=increase,"
            f"crop={output_width}:{output_height},gblur=sigma=35[bg];"
            f"[fgsrc]scale={output_width}:-2:flags=lanczos[fg];"
            "[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[outv]"
        )
        return graph, plan, fallback, output_width, output_height
    if mode == "scale":
        graph = f"[vcat]scale={output_width}:{output_height}:flags=lanczos,setsar=1,format=yuv420p[outv]"
        return graph, plan, fallback, output_width, output_height
    crop_width = min(info["width"], math.floor(info["height"] * target_ratio / 2) * 2)
    crop_height = min(info["height"], math.floor(info["width"] / target_ratio / 2) * 2)
    graph = (
        f"[vcat]crop={crop_width}:{crop_height},"
        f"scale={output_width}:{output_height}:flags=lanczos,setsar=1,format=yuv420p[outv]"
    )
    return graph, plan, fallback, output_width, output_height


def analyze_qa(video, expected_duration, expected_width, expected_height):
    info = probe(video)
    result = run([
        FFMPEG, "-hide_banner", "-nostats", "-i", str(video), "-map", "0:v:0", "-map", "0:a:0",
        "-vf", "blackdetect=d=0.5:pix_th=0.02", "-af", "silencedetect=n=-45dB:d=2.0", "-f", "null", "-",
    ])
    log = result.stderr
    black_spans = re.findall(r"black_start:[^\n]+", log)
    silence_spans = re.findall(r"silence_start:[^\n]+|silence_end:[^\n]+", log)
    issues = []
    if abs(info["duration"] - expected_duration) > 0.6:
        issues.append(f"duration mismatch: expected {expected_duration:.2f}s, got {info['duration']:.2f}s")
    if (info["width"], info["height"]) != (expected_width, expected_height):
        issues.append(f"unexpected dimensions: {info['width']}x{info['height']}")
    if black_spans:
        issues.append("black frames detected")
    return {
        "duration": info["duration"],
        "width": info["width"],
        "height": info["height"],
        "fps": info["fps"],
        "black_spans": black_spans,
        "silence_spans": silence_spans,
        "issues": issues,
        "status": "warn" if issues or silence_spans else "pass",
    }


def render_fingerprint(source, clip, info, settings, preset):
    """Identify everything that changes the actual rendered clip."""
    stat = source.stat()
    payload = {
        "renderer_version": RENDERER_VERSION,
        "source": {"path": str(source), "size": stat.st_size, "mtime_ns": stat.st_mtime_ns},
        "clip": clip,
        "settings": {
            "width": int(settings.get("width", 1080)),
            "height": int(settings.get("height", 1920)),
            "normalize_loudness": bool(settings.get("normalize_loudness", True)),
            "fps": info["fps"],
            "preset": preset,
        },
    }
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def read_json_array(path):
    if not path.is_file():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise RuntimeError(f"Expected a JSON array in {path}")
    return data


def merge_reports(existing, current, ordered_ids):
    """Keep passed clips from prior selective renders and restore plan order."""
    merged = {str(item.get("clip_id")): item for item in existing if item.get("clip_id") is not None}
    merged.update({str(item["clip_id"]): item for item in current})
    ordered = [merged[clip_id] for clip_id in ordered_ids if clip_id in merged]
    ordered.extend(item for clip_id, item in merged.items() if clip_id not in ordered_ids)
    return ordered


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("resolved_plan", type=Path)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--preset", default="medium")
    parser.add_argument("--clip-id", action="append", help="Render only this stable clip id; repeat for multiple clips")
    parser.add_argument("--skip-unchanged", action="store_true", help="Reuse passed outputs whose source, plan and settings are unchanged")
    args = parser.parse_args()
    source = args.source.resolve()
    plan = json.loads(args.resolved_plan.read_text(encoding="utf-8"))
    if plan.get("version") != 2:
        raise RuntimeError("Render requires a resolved version-2 plan validated with a selection pool")
    verify_render_lock(plan)
    if not source.is_file():
        raise RuntimeError(f"Source not found: {source}")
    info = probe(source)
    settings = plan.get("settings", {})
    output_width = int(settings.get("width", 1080))
    output_height = int(settings.get("height", 1920))
    normalize_loudness = settings.get("normalize_loudness", True)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    work_root = args.out_dir / "work"
    work_root.mkdir(parents=True, exist_ok=True)
    receipt_path = args.out_dir / "render_receipt.json"
    qa_path = args.out_dir / "qa_report.json"
    existing_receipts = read_json_array(receipt_path)
    existing_qa = read_json_array(qa_path)
    existing_receipts_by_id = {
        str(item.get("clip_id")): item for item in existing_receipts if item.get("clip_id") is not None
    }
    existing_qa_by_id = {str(item.get("clip_id")): item for item in existing_qa if item.get("clip_id") is not None}
    requested_ids = set(args.clip_id or [])
    available_ids = {str(clip["id"]) for clip in plan["clips"]}
    missing_ids = requested_ids - available_ids
    if missing_ids:
        raise RuntimeError(f"Unknown clip ids: {sorted(missing_ids)}")
    indexed_clips = [
        (index, clip) for index, clip in enumerate(plan["clips"], 1)
        if not requested_ids or str(clip["id"]) in requested_ids
    ]
    if not indexed_clips:
        raise RuntimeError(f"No requested clip ids found in plan: {sorted(requested_ids)}")
    ordered_ids = [str(clip["id"]) for clip in plan["clips"]]
    receipts = []
    qa_reports = []

    for index, clip in indexed_clips:
        raw_clip_id = str(clip["id"] or f"{index:02d}")
        clip_id = safe_name(raw_clip_id)
        filename = f"{index:02d}-{clip_id}-{safe_name(clip['topic'])}.mp4"
        destination = args.out_dir / filename
        fingerprint = render_fingerprint(source, clip, info, settings, args.preset)
        previous_receipt = existing_receipts_by_id.get(raw_clip_id)
        previous_qa = existing_qa_by_id.get(raw_clip_id)
        if (
            args.skip_unchanged and previous_receipt and previous_qa
            and previous_receipt.get("render_fingerprint") == fingerprint
            and previous_receipt.get("file") == str(destination.resolve())
            and destination.is_file()
        ):
            receipts.append(previous_receipt)
            qa_reports.append(previous_qa)
            print(json.dumps({"clip_id": raw_clip_id, "status": "skipped_unchanged", "file": str(destination.resolve())}, ensure_ascii=False))
            continue
        clip_dir = work_root / f"{index:02d}-{clip_id}"
        clip_dir.mkdir(parents=True, exist_ok=True)
        graph, crop_plan, fallback, actual_width, actual_height = video_filter(
            clip.get("composition", "auto"), info, output_width, output_height,
            source, clip_dir, clip["parts"], clip.get("visual", {}).get("speaker_hint", "auto"),
        )
        offset = max(0.0, min(part["start"] for part in clip["parts"]))
        span = max(part["end"] for part in clip["parts"]) - offset
        audio = "loudnorm=I=-14:TP=-1.5:LRA=11[outa]" if normalize_loudness else "anull[outa]"
        full_graph = concat_filter(clip["parts"], offset) + ";" + graph + ";[acat]" + audio
        (clip_dir / "filter-graph.txt").write_text(full_graph, encoding="utf-8")
        run([
            FFMPEG, "-hide_banner", "-loglevel", "warning", "-ss", f"{offset:.3f}",
            "-i", str(source), "-t", f"{span:.3f}",
            "-filter_complex", full_graph, "-map", "[outv]", "-map", "[outa]",
            "-r", f"{info['fps']:.6f}", "-c:v", "libx264", "-preset", args.preset, "-crf", "20",
            "-c:a", "aac", "-b:a", "192k", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-y", str(destination),
        ], clip_dir / "render.log")
        qa = analyze_qa(destination, clip["duration"], actual_width, actual_height)
        qa["file"] = str(destination.resolve())
        qa["clip_id"] = raw_clip_id
        qa["render_fingerprint"] = fingerprint
        qa["scope"] = "technical_only"
        qa["content_visual_status"] = "pending_manual_review"
        qa_reports.append(qa)
        receipts.append({
            "file": str(destination.resolve()),
            "clip_id": raw_clip_id,
            "render_fingerprint": fingerprint,
            "topic": clip["topic"],
            "candidate_id": clip.get("candidate_id"),
            "content_type": clip.get("content_type"),
            "viewer_takeaway": clip.get("viewer_value", {}).get("takeaway"),
            "visual_dependency": clip.get("visual", {}).get("dependency"),
            "visual_reason": clip.get("visual", {}).get("reason"),
            "speaker_hint": clip.get("visual", {}).get("speaker_hint", "auto"),
            "removed_range_count": len(clip.get("editing", {}).get("removed_ranges", [])),
            "editorial_qa_status": "pending_manual_review",
            "requested_composition": clip.get("composition", "auto"),
            "face_tracking_used": crop_plan is not None and fallback is None,
            "fallback_reason": fallback,
            "source_parts": [{"start": item["start"], "end": item["end"]} for item in clip["parts"]],
            "join_reviews": clip.get("join_reviews", []),
            "crop_keyframes": crop_plan.get("keyframes") if crop_plan and fallback is None else None,
            "minimum_face_coverage": crop_plan.get("minimum_visible_fraction") if crop_plan else None,
            "crop_upscale_factor": round(output_width / crop_plan["crop_width"], 3) if crop_plan else None,
            "qa_status": qa["status"],
            "qa_scope": "technical_only",
        })
        print(json.dumps(receipts[-1], ensure_ascii=False))

    merged_receipts = merge_reports(existing_receipts, receipts, ordered_ids)
    merged_qa = merge_reports(existing_qa, qa_reports, ordered_ids)
    receipt_path.write_text(json.dumps(merged_receipts, ensure_ascii=False, indent=2), encoding="utf-8")
    qa_path.write_text(json.dumps(merged_qa, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "output_dir": str(args.out_dir.resolve()),
        "processed": len(receipts),
        "available": len(merged_receipts),
        "skipped_unchanged": sum(1 for item in receipts if item in existing_receipts),
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, KeyError, ValueError, subprocess.SubprocessError) as exc:
        print(f"Render failed: {exc}", file=sys.stderr)
        raise SystemExit(2)
