#!/usr/bin/env python3
"""Resolve safe audio boundaries and create reviewable lightweight proofs.

No full-resolution video is rendered here. Approval locks the exact candidate
plan so the renderer cannot become a boundary-tuning tool.
"""

import argparse
import copy
import json
import os
import re
import subprocess
from pathlib import Path

from locking import plan_content_hash, verify_render_lock


FFMPEG = os.environ.get("HEYCLAW_FFMPEG", "ffmpeg")


def safe_name(value):
    value = re.sub(r"[\\/:*?\"<>|\r\n]+", "-", str(value)).strip(" .-")
    return value[:70] or "clip"


def run(command):
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode:
        raise RuntimeError(result.stderr[-2000:] or f"Command failed with code {result.returncode}")
    return result


def extract_frame(ffmpeg, source, source_time, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    result = subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-ss", f"{source_time:.3f}",
        "-i", str(source), "-frames:v", "1", "-vf", "scale=640:-2",
        "-q:v", "3", "-y", str(destination),
    ], capture_output=True, text=True, check=False)
    if result.returncode or not destination.is_file():
        raise RuntimeError(f"Frame extraction failed at {source_time:.3f}s: {result.stderr[-1000:]}")


def clip_frame_points(parts):
    points = []
    first = parts[0]
    points.append((first, "opening", first["start"] + min(0.15, first["duration"] / 4)))
    for index, part in enumerate(parts):
        points.append((part, f"part-{index + 1}-middle", part["start"] + part["duration"] / 2))
        if index < len(parts) - 1:
            following = parts[index + 1]
            points.append((part, f"join-{index + 1}-before", part["end"] - min(0.15, part["duration"] / 4)))
            points.append((following, f"join-{index + 1}-after", following["start"] + min(0.15, following["duration"] / 4)))
    last = parts[-1]
    points.append((last, "ending", last["end"] - min(0.15, last["duration"] / 4)))
    unique = []
    seen = set()
    for part, label, source_time in points:
        key = (label, round(max(part["start"], source_time), 3))
        if key not in seen:
            seen.add(key)
            unique.append((part, label, max(part["start"], source_time)))
    return unique


def write_paper_edit(plan, destination):
    lines = [
        "# 纸面成片预检",
        "",
        "按最终播放顺序审查，不看后期包装。句段文本可能包含句内边界外的 ASR 文字；实际切点同时以 quote_start/quote_end 为准。",
        "逐项修正残句、未答问题、错指代、重复推进、错误发言人或视觉依赖，再重新校验计划。",
        "",
    ]
    for clip in plan["clips"]:
        lines.extend([
            f"## {clip['id']}｜{clip['topic']}｜{clip['duration']:.2f} 秒",
            f"观众收益：{clip.get('viewer_value', {}).get('takeaway', '')}",
            f"构图：{clip.get('composition')}；视觉依赖：{clip.get('visual', {}).get('dependency')}；主讲人提示：{clip.get('visual', {}).get('speaker_hint', 'auto')}",
            "",
        ])
        parts = clip["parts"]
        for index, part in enumerate(parts, 1):
            lines.extend([
                f"### 片段 {index}｜{part['role']}｜原片 {part['start']:.3f}–{part['end']:.3f}",
                f"句内边界：{part.get('quote_start', '')} → {part.get('quote_end', '')}",
                part["text"],
                "",
            ])
            if index < len(parts):
                lines.extend([f"**接缝 {index}：上述结尾 → 下段开头**", ""])
        lines.extend([
            f"开头复核：{clip.get('editing', {}).get('opening_strategy', '')}",
            f"节奏复核：{clip.get('editing', {}).get('pace_review', '')}",
            f"结尾复核：{clip.get('ending_review', '')}",
            "",
        ])
    destination.write_text("\n".join(lines), encoding="utf-8")


def silence_intervals(ffmpeg, source, start, end):
    """Read only the selected audio range and return absolute silence intervals."""
    window_start = max(0.0, start - 0.6)
    window_duration = end + 0.6 - window_start
    result = run([
        ffmpeg, "-hide_banner", "-loglevel", "info", "-ss", f"{window_start:.3f}",
        "-i", str(source), "-t", f"{window_duration:.3f}", "-vn",
        "-af", "silencedetect=n=-38dB:d=0.06", "-f", "null", "-",
    ])
    intervals = []
    current = None
    for line in result.stderr.splitlines():
        found_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        if found_start:
            current = float(found_start.group(1)) + window_start
        found_end = re.search(r"silence_end:\s*([0-9.]+)", line)
        if found_end and current is not None:
            intervals.append((current, float(found_end.group(1)) + window_start))
            current = None
    return intervals


def protect_part_boundaries(ffmpeg, source, part):
    """Expand coarse ASR cuts to nearby natural pauses; never tune via final MP4."""
    refined = copy.deepcopy(part)
    start = float(part["start"])
    end = float(part["end"])
    report = {
        "start_word_timing": bool(part.get("start_refined")),
        "end_word_timing": bool(part.get("end_refined")),
        "start_adjustment": 0.0,
        "end_adjustment": 0.0,
        "notes": [],
    }
    if part.get("start_refined") and part.get("end_refined"):
        report["status"] = "pass"
        return refined, report

    intervals = silence_intervals(ffmpeg, source, start, end)
    if not part.get("start_refined"):
        if any(left - 0.03 <= start <= right + 0.03 for left, right in intervals):
            report["notes"].append("开头已落在自然静音区")
        else:
            previous = [right for left, right in intervals if right <= start + 0.03 and start - right <= 0.6]
            if previous:
                new_start = max(0.0, max(previous) - 0.04)
                if new_start < start:
                    report["start_adjustment"] = round(new_start - start, 3)
                    start = new_start
                    report["notes"].append("开头扩到前一个自然静音点，避免粗句段切掉起音")
            else:
                report["notes"].append("开头附近未找到可靠静音点，必须试听音频底片")
    if not part.get("end_refined"):
        if any(left - 0.03 <= end <= right + 0.03 for left, right in intervals):
            report["notes"].append("结尾已落在自然静音区")
        else:
            following = [left for left, right in intervals if left >= end - 0.03 and left - end <= 0.6]
            if following:
                new_end = min(following) + 0.04
                if new_end > end:
                    report["end_adjustment"] = round(new_end - end, 3)
                    end = new_end
                    report["notes"].append("结尾扩到后一个自然静音点，避免吞掉尾音")
            else:
                report["notes"].append("结尾附近未找到可靠静音点，必须试听音频底片")
    if end <= start:
        raise RuntimeError("Acoustic boundary protection produced an empty fragment")
    refined.update({
        "start": start,
        "end": end,
        "duration": end - start,
        "acoustic_boundary_protection": True,
    })
    unresolved = [note for note in report["notes"] if "必须试听" in note]
    report["status"] = "review" if unresolved else "pass"
    return refined, report


def protect_plan_boundaries(ffmpeg, source, plan):
    candidate = copy.deepcopy(plan)
    reports = []
    adjustments = []
    settings = candidate.get("settings", {})
    for clip in candidate["clips"]:
        original_parts = copy.deepcopy(clip["parts"])
        clip_reports = []
        for index, part in enumerate(clip["parts"], 1):
            refined, report = protect_part_boundaries(ffmpeg, source, part)
            clip["parts"][index - 1] = refined
            report.update({
                "part": index,
                "boundary_ids": [f"part-{index}-start", f"part-{index}-end"],
            })
            clip_reports.append(report)
            if report["start_adjustment"] or report["end_adjustment"]:
                adjustments.append({
                    "clip_id": str(clip["id"]), "part": index,
                    "start_adjustment": report["start_adjustment"],
                    "end_adjustment": report["end_adjustment"],
                })
        # Never let automatic padding make two source ranges overlap.
        for first in range(len(clip["parts"])):
            for second in range(first + 1, len(clip["parts"])):
                a, b = clip["parts"][first], clip["parts"][second]
                if min(a["end"], b["end"]) - max(a["start"], b["start"]) > 0.05:
                    for index in (first, second):
                        clip["parts"][index] = original_parts[index]
                        clip_reports[index]["status"] = "review"
                        clip_reports[index]["notes"].append("自动保护会与另一保留段重叠，已撤销，必须试听")
        clip["duration"] = sum(part["duration"] for part in clip["parts"])
        if clip["duration"] > float(settings.get("max_duration", 120)) + 0.05:
            raise RuntimeError(f"{clip['id']}: boundary protection exceeds the hard duration limit")
        if clip["duration"] < float(settings.get("min_duration", 8)):
            raise RuntimeError(f"{clip['id']}: boundary protection violates the minimum duration")
        reports.append({"clip_id": str(clip["id"]), "parts": clip_reports})
    return candidate, {"clips": reports, "automatic_adjustments": adjustments}


def create_audio_preview(ffmpeg, source, parts, destination):
    """Encode only audio in final play order, using the exact candidate cuts."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    offset = max(0.0, min(part["start"] for part in parts))
    span = max(part["end"] for part in parts) - offset
    filters = []
    labels = []
    for index, part in enumerate(parts):
        start = part["start"] - offset
        end = part["end"] - offset
        filters.append(f"[0:a]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{index}]")
        labels.append(f"[a{index}]")
    filters.append("".join(labels) + f"concat=n={len(parts)}:v=0:a=1[acat]")
    run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-ss", f"{offset:.3f}",
        "-i", str(source), "-t", f"{span:.3f}", "-vn",
        "-filter_complex", ";".join(filters), "-map", "[acat]",
        "-c:a", "aac", "-b:a", "96k", "-y", str(destination),
    ])


def boundary_ids(clip):
    return [f"part-{index}-{side}" for index in range(1, len(clip["parts"]) + 1) for side in ("start", "end")]


def review_template(candidate, audio_paths):
    return {
        "plan_sha256": plan_content_hash(candidate),
        "instructions": "AI 内部预检：通读纸面成片、查看所有代表帧、播放每条音频底片的首尾和全部接缝。任何修改都回到计划并重新预检，不生成正式试片调边界。",
        "clips": [{
            "clip_id": str(clip["id"]),
            "status": "pending",
            "content_reviewed": False,
            "visual_reviewed": False,
            "audio_reviewed": False,
            "reviewed_boundaries": [],
            "required_boundaries": boundary_ids(clip),
            "audio_preview": audio_paths[str(clip["id"])],
            "evidence": "",
        } for clip in candidate["clips"]],
    }


def approve_plan(out_dir, review_path, locked_output):
    candidate_path = out_dir / "candidate_plan.json"
    if not candidate_path.is_file():
        raise RuntimeError("candidate_plan.json is missing; run lightweight preflight first")
    candidate = json.loads(candidate_path.read_text(encoding="utf-8"))
    review = json.loads(review_path.read_text(encoding="utf-8"))
    digest = plan_content_hash(candidate)
    if review.get("plan_sha256") != digest:
        raise RuntimeError("Review belongs to a different plan; rerun lightweight preflight")
    reviews = {str(item.get("clip_id")): item for item in review.get("clips", [])}
    if set(reviews) != {str(clip["id"]) for clip in candidate["clips"]}:
        raise RuntimeError("Preflight review must cover exactly all planned clips")
    for clip in candidate["clips"]:
        clip_id = str(clip["id"])
        item = reviews[clip_id]
        if item.get("status") != "pass":
            raise RuntimeError(f"{clip_id}: lightweight preflight has not passed")
        if not all(item.get(key) is True for key in ("content_reviewed", "visual_reviewed", "audio_reviewed")):
            raise RuntimeError(f"{clip_id}: content, visual and audio reviews are all required")
        if set(map(str, item.get("reviewed_boundaries", []))) != set(boundary_ids(clip)):
            raise RuntimeError(f"{clip_id}: every fragment start and end must be reviewed in the audio proof")
        if len(str(item.get("evidence", "")).strip()) < 12:
            raise RuntimeError(f"{clip_id}: preflight evidence is missing or too short")
    locked = copy.deepcopy(candidate)
    locked["render_lock"] = {
        "status": "ready",
        "plan_sha256": digest,
        "reviewed_clip_ids": [str(clip["id"]) for clip in candidate["clips"]],
        "review_file": str(review_path.resolve()),
    }
    verify_render_lock(locked)
    locked_output.parent.mkdir(parents=True, exist_ok=True)
    locked_output.write_text(json.dumps(locked, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "locked_plan": str(locked_output.resolve()),
        "clips": len(locked["clips"]),
        "status": "ready_for_one_pass_final_render",
    }, ensure_ascii=False, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("resolved_plan", type=Path)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--review", type=Path, help="Completed preflight_review.json")
    parser.add_argument("--locked-output", type=Path, help="Write the approved production plan")
    args = parser.parse_args()
    if bool(args.review) != bool(args.locked_output):
        raise RuntimeError("--review and --locked-output must be used together")
    if args.review:
        approve_plan(args.out_dir, args.review, args.locked_output)
        return

    source = args.source.resolve()
    plan = json.loads(args.resolved_plan.read_text(encoding="utf-8"))
    if plan.get("version") != 2 or not plan.get("clips"):
        raise RuntimeError("Preflight requires a validated version-2 resolved plan")
    if not source.is_file():
        raise RuntimeError(f"Source not found: {source}")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    candidate, boundary_report = protect_plan_boundaries(FFMPEG, source, plan)
    candidate["preflight"] = {
        "mode": "lightweight_only",
        "source_plan_sha256": plan_content_hash(plan),
        "boundary_adjustments": len(boundary_report["automatic_adjustments"]),
    }
    (args.out_dir / "candidate_plan.json").write_text(
        json.dumps(candidate, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (args.out_dir / "boundary_report.json").write_text(
        json.dumps(boundary_report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    write_paper_edit(candidate, args.out_dir / "paper_edit.md")
    manifest = []
    audio_paths = {}
    for clip in candidate["clips"]:
        clip_dir = args.out_dir / f"{safe_name(clip['id'])}-{safe_name(clip['topic'])}"
        audio_path = clip_dir / "audio-proof.m4a"
        create_audio_preview(FFMPEG, source, clip["parts"], audio_path)
        audio_paths[str(clip["id"])] = str(audio_path.resolve())
        frames = []
        for part, label, source_time in clip_frame_points(clip["parts"]):
            frame_path = clip_dir / f"{label}.jpg"
            extract_frame(FFMPEG, source, source_time, frame_path)
            frames.append({
                "label": label,
                "source_time": round(source_time, 3),
                "part_start_segment_id": part.get("start_segment_id"),
                "part_end_segment_id": part.get("end_segment_id"),
                "path": str(frame_path.resolve()),
            })
        manifest.append({
            "clip_id": str(clip["id"]),
            "topic": clip["topic"],
            "composition": clip.get("composition"),
            "visual": clip.get("visual", {}),
            "audio_preview": str(audio_path.resolve()),
            "required_boundaries": boundary_ids(clip),
            "frames": frames,
        })
    digest = plan_content_hash(candidate)
    (args.out_dir / "preflight_manifest.json").write_text(
        json.dumps({"plan_sha256": digest, "clips": manifest}, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    template = review_template(candidate, audio_paths)
    (args.out_dir / "preflight_review.template.json").write_text(
        json.dumps(template, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({
        "candidate_plan": str((args.out_dir / "candidate_plan.json").resolve()),
        "paper_edit": str((args.out_dir / "paper_edit.md").resolve()),
        "manifest": str((args.out_dir / "preflight_manifest.json").resolve()),
        "review_template": str((args.out_dir / "preflight_review.template.json").resolve()),
        "clips": len(manifest),
        "frames": sum(len(item["frames"]) for item in manifest),
        "audio_previews": len(audio_paths),
        "automatic_boundary_adjustments": len(boundary_report["automatic_adjustments"]),
        "next": "Review all text, frames and audio proofs; then approve with --review and --locked-output",
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, KeyError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Preflight failed: {exc}")
