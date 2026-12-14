#!/usr/bin/env python3
"""Detect the main face and create a locked-camera-first crop plan.

Requires opencv-python-headless and numpy, installed by setup_env.py. The
bundled YuNet model comes from OpenCV Zoo (Apache-2.0). No video is uploaded.
"""

import argparse
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

from reframe import evaluate_coverage, plan_locked_camera


def iou(first, second):
    ax, ay, aw, ah = first
    bx, by, bw, bh = second
    x1, y1 = max(ax, bx), max(ay, by)
    x2, y2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    intersection = max(0, x2 - x1) * max(0, y2 - y1)
    union = aw * ah + bw * bh - intersection
    return intersection / union if union > 0 else 0


def pick_main(faces, previous, misses, speaker_hint="auto"):
    if not faces:
        return None
    by_area = sorted(faces, key=lambda item: item[2] * item[3], reverse=True)
    if speaker_hint in {"left", "right", "center"}:
        significant = [item for item in faces if item[2] * item[3] >= by_area[0][2] * by_area[0][3] * 0.04]
        if speaker_hint == "left":
            return min(significant, key=lambda item: item[0] + item[2] / 2)
        if speaker_hint == "right":
            return max(significant, key=lambda item: item[0] + item[2] / 2)
        return min(significant, key=lambda item: abs(item[0] + item[2] / 2 - 320))
    if previous is None:
        return by_area[0]
    overlapping = [item for item in by_area if iou(item, previous) > 0.15]
    if overlapping:
        return overlapping[0]
    if misses <= 3:
        px, py = previous[0] + previous[2] / 2, previous[1] + previous[3] / 2
        nearest = min(by_area, key=lambda item: (item[0] + item[2] / 2 - px) ** 2 + (item[1] + item[3] / 2 - py) ** 2)
        area = nearest[2] * nearest[3]
        previous_area = previous[2] * previous[3]
        if previous_area > 0 and 0.35 <= area / previous_area <= 2.8:
            return nearest
    return by_area[0]


def read_exact(stream, size):
    chunks = []
    remaining = size
    while remaining:
        chunk = stream.read(remaining)
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def selected_video_command(ffmpeg, video, parts, tail, map_output=True):
    """Decode only selected source ranges on one concatenated timeline."""
    if not parts:
        return [ffmpeg, "-hide_banner", "-loglevel", "info", "-i", str(video), "-an", "-vf", tail]
    offset = max(0.0, min(part["start"] for part in parts))
    span = max(part["end"] for part in parts) - offset
    filters = []
    labels = []
    for index, part in enumerate(parts):
        start = part["start"] - offset
        end = part["end"] - offset
        filters.append(f"[0:v]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{index}]")
        labels.append(f"[v{index}]")
    filters.append("".join(labels) + f"concat=n={len(parts)}:v=1:a=0[vcat]")
    filters.append(f"[vcat]{tail}[selected]")
    command = [
        ffmpeg, "-hide_banner", "-loglevel", "info", "-ss", f"{offset:.3f}",
        "-i", str(video), "-t", f"{span:.3f}", "-an",
        "-filter_complex", ";".join(filters),
    ]
    if map_output:
        command.extend(["-map", "[selected]"])
    return command


def scene_cuts(ffmpeg, video, parts=None):
    command = selected_video_command(
        ffmpeg, video, parts, "fps=6,scale=160:-2,select='gt(scene,0.3)',showinfo", map_output=bool(parts),
    )
    command.extend(["-f", "null", "-"])
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    return [float(value) for value in re.findall(r"pts_time:([0-9.]+)", result.stderr)]


def detect_samples(ffmpeg, video, model, width, height, sample_fps, speaker_hint="auto", parts=None):
    try:
        import cv2
        import numpy as np
    except ImportError as exc:
        raise RuntimeError("Face mode requires opencv-python-headless and numpy") from exc

    input_size = 640
    detector = cv2.FaceDetectorYN_create(str(model), "", (input_size, input_size), 0.6, 0.45, 5000)
    scale = min(input_size / width, input_size / height)
    scaled_width = round(width * scale)
    scaled_height = round(height * scale)
    pad_x = (input_size - scaled_width) // 2
    pad_y = (input_size - scaled_height) // 2
    tail = f"fps={sample_fps},scale={input_size}:{input_size}:force_original_aspect_ratio=decrease,pad={input_size}:{input_size}:(ow-iw)/2:(oh-ih)/2:black"
    command = selected_video_command(ffmpeg, video, parts, tail, map_output=bool(parts))
    command[command.index("-loglevel") + 1] = "error"
    command.extend(["-f", "rawvideo", "-pix_fmt", "bgr24", "-"])
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    frame_size = input_size * input_size * 3
    samples = []
    previous = None
    misses = 0
    index = 0
    while True:
        raw = read_exact(process.stdout, frame_size)
        if len(raw) != frame_size:
            break
        frame = np.frombuffer(raw, dtype=np.uint8).reshape((input_size, input_size, 3))
        _, detected = detector.detect(frame)
        candidates = []
        if detected is not None:
            for row in detected:
                x, y, w, h = map(float, row[:4])
                if x + w <= pad_x or x >= pad_x + scaled_width or y + h <= pad_y or y >= pad_y + scaled_height:
                    continue
                left = max(x, pad_x)
                top = max(y, pad_y)
                right = min(x + w, pad_x + scaled_width)
                bottom = min(y + h, pad_y + scaled_height)
                if right > left and bottom > top:
                    candidates.append((left, top, right - left, bottom - top))
        main = pick_main(candidates, previous, misses, speaker_hint)
        if main is None:
            misses += 1
            samples.append({"t": index / sample_fps, "cx": None, "left": None, "right": None})
        else:
            misses = 0
            previous = main
            x, y, w, h = main
            samples.append({
                "t": index / sample_fps,
                "cx": clamp((x + w / 2 - pad_x) / scaled_width, 0, 1),
                "left": clamp((x - pad_x) / scaled_width, 0, 1),
                "right": clamp((x + w - pad_x) / scaled_width, 0, 1),
            })
        index += 1
    process.stdout.close()
    stderr = process.stderr.read().decode("utf-8", errors="replace")
    return_code = process.wait()
    if return_code:
        raise RuntimeError(f"FFmpeg frame decoding failed: {stderr[-2000:]}")
    return samples


def clamp(value, low, high):
    return min(max(value, low), high)


def plan_with_cuts(samples, cuts, width, height):
    boundaries = sorted(set(round(value, 3) for value in cuts if 0 < value < samples[-1]["t"]))
    groups = []
    group = []
    index = 0
    for sample in samples:
        while index < len(boundaries) and sample["t"] >= boundaries[index]:
            if group:
                groups.append(group)
            group = []
            index += 1
        group.append(sample)
    if group:
        groups.append(group)
    keyframes = []
    for group in groups:
        planned = plan_locked_camera(group, width, height)
        if planned is None:
            crop_width = math.floor((height * 9 / 16) / 2) * 2
            planned = [{"t": group[0]["t"], "x": max(0, (width - crop_width) // 2), "hold": True}]
        if keyframes:
            keyframes[-1]["hold"] = True
        keyframes.extend(planned)
    return keyframes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--cuts", default="")
    parser.add_argument("--ffmpeg", default=os.environ.get("HEYCLAW_FFMPEG", "ffmpeg"))
    parser.add_argument("--sample-fps", type=int, default=3)
    parser.add_argument("--speaker-hint", choices=["auto", "largest", "left", "right", "center"], default="auto")
    parser.add_argument("--parts", default="", help="JSON array of source start/end ranges on the final concatenated timeline")
    args = parser.parse_args()
    if not args.model.is_file():
        raise RuntimeError(f"YuNet model not found: {args.model}")
    parts = json.loads(args.parts) if args.parts else None
    samples = detect_samples(args.ffmpeg, args.video, args.model, args.width, args.height, args.sample_fps, args.speaker_hint, parts)
    if not samples:
        raise RuntimeError("No frames decoded for face detection")
    explicit_cuts = [float(value) for value in args.cuts.split(",") if value.strip()]
    cuts = sorted(set(explicit_cuts + scene_cuts(args.ffmpeg, args.video, parts)))
    keyframes = plan_with_cuts(samples, cuts, args.width, args.height)
    crop_width = math.floor((args.height * 9 / 16) / 2) * 2
    coverage = evaluate_coverage(samples, keyframes, args.width, crop_width)
    result = {
        "width": args.width,
        "height": args.height,
        "crop_width": crop_width,
        "crop_height": args.height,
        "cuts": cuts,
        "speaker_hint": args.speaker_hint,
        "keyframes": keyframes,
        "samples": len(samples),
        "detected_samples": sum(item.get("cx") is not None for item in samples),
        "coverage": coverage,
        "minimum_visible_fraction": min((item["visible_fraction"] for item in coverage), default=0),
        "clipped_samples": sum(item["visible_fraction"] < 0.98 for item in coverage),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key not in {"coverage", "keyframes"}}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
        print(str(exc), file=sys.stderr)
        raise SystemExit(2)
