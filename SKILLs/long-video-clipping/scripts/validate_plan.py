#!/usr/bin/env python3
"""Validate audience value, editorial choices and exact source boundaries."""

import argparse
import json
import sys
import unicodedata
from pathlib import Path


DANGLING_ENDINGS = (
    "因为", "如果", "比如", "例如", "包括", "一群", "一个", "一种", "一些",
    "但是", "所以", "然后", "而且", "就是", "也就是", "以及", "为什么",
    "怎么", "怎样", "通过", "按照", "对于", "关于", "和", "与", "或",
)
AMBIGUOUS_STARTS = ("他", "她", "它", "这个", "那个", "这些", "那些", "所以", "然后", "但是")
QUESTION_ENDINGS = ("呢", "吗", "嘛", "对不对", "好不好")
SCORE_KEYS = ("audience_fit", "payoff", "substance", "standalone", "hook")
REMOVAL_CODES = {
    "repetition", "live_interaction", "filler", "tangent",
    "redundant_setup", "unsupported_claim", "weak_ending",
}
PART_ROLES = {"hook", "context", "claim", "reason", "evidence", "demo", "turn", "action", "conclusion"}
VISUAL_DEPENDENCIES = {"none", "slides", "demo", "multi_person", "scene"}
CONTENT_TYPES = {"method", "story", "tutorial", "demo", "interaction", "performance", "opinion"}


def compact(text):
    return "".join(
        char.lower() for char in str(text)
        if not char.isspace() and not unicodedata.category(char).startswith("P")
    )


def require_text(container, key, minimum=8, context=""):
    value = str(container.get(key, "")).strip()
    if len(value) < minimum:
        raise ValueError(f"{context}Missing or too-short field: {key}")
    return value


def require_dict(container, key, context=""):
    value = container.get(key)
    if not isinstance(value, dict):
        raise ValueError(f"{context}{key} must be an object")
    return value


def validate_scores(scores, context, selected):
    if not isinstance(scores, dict):
        raise ValueError(f"{context}: scores must be an object")
    values = {}
    for key in SCORE_KEYS:
        value = scores.get(key)
        if not isinstance(value, int) or not 0 <= value <= 5:
            raise ValueError(f"{context}: {key} must be an integer from 0 to 5")
        values[key] = value
    total = sum(values.values())
    if selected and (
        total < 20 or values["audience_fit"] < 4 or values["payoff"] < 4 or values["standalone"] < 4
    ):
        raise ValueError(f"{context}: selected candidate does not meet the 20/25 and core>=4 thresholds")
    return total


def minimum_candidate_count(source_duration):
    """Return the duration-based review floor, independent of output clip count."""
    duration_based_count = ((int(source_duration) + 899) // 900) * 3
    return max(12, duration_based_count) if source_duration >= 1560 else 6


def validate_pool(pool, by_id, clips, source_duration):
    profile = require_dict(pool, "source_profile", "selection_pool: ")
    if not isinstance(profile.get("content_goal"), list) or not profile["content_goal"]:
        raise ValueError("selection_pool: content_goal must be a non-empty array")
    for key in ("target_audience", "value_promise", "profile_evidence"):
        require_text(profile, key, 6, "source_profile: ")
    require_text(profile, "format", 2, "source_profile: ")
    if profile.get("value_carrier") not in {"words", "reaction", "visual", "mixed"}:
        raise ValueError("source_profile: invalid value_carrier")

    minimum_id, maximum_id = min(by_id), max(by_id)
    coverage = pool.get("coverage_review")
    if not isinstance(coverage, list) or not coverage:
        raise ValueError("selection_pool: coverage_review must cover the full transcript")
    covered = minimum_id - 1
    for block in sorted(coverage, key=lambda item: int(item.get("segment_start", 0))):
        start, end = int(block.get("segment_start")), int(block.get("segment_end"))
        if start > covered + 1 or end < start or end > maximum_id:
            raise ValueError(f"selection_pool: invalid or incomplete coverage at {start}-{end}")
        covered = max(covered, end)
        found = int(block.get("candidates_found", 0))
        if found < 0:
            raise ValueError("selection_pool: candidates_found cannot be negative")
        if found == 0:
            require_text(block, "empty_reason", 8, f"coverage {start}-{end}: ")
    if covered < maximum_id:
        raise ValueError("selection_pool: coverage incomplete; transcript ending has not been reviewed")

    candidates = pool.get("candidates")
    if not isinstance(candidates, list):
        raise ValueError("selection_pool: candidates must be an array")
    minimum_count = minimum_candidate_count(source_duration)
    if len(candidates) < minimum_count:
        raise ValueError(f"selection_pool: need at least {minimum_count} candidates, got {len(candidates)}")

    selected = {}
    seen = set()
    for candidate in candidates:
        candidate_id = require_text(candidate, "id", 1, "candidate: ")
        if candidate_id in seen:
            raise ValueError(f"selection_pool: duplicate candidate {candidate_id}")
        seen.add(candidate_id)
        start_id, end_id = int(candidate.get("start_segment_id")), int(candidate.get("end_segment_id"))
        if start_id not in by_id or end_id not in by_id or start_id > end_id:
            raise ValueError(f"{candidate_id}: invalid candidate range")
        require_text(candidate, "summary", 8, f"{candidate_id}: ")
        require_text(candidate, "viewer_payoff", 8, f"{candidate_id}: ")
        decision = candidate.get("decision")
        if decision not in {"select", "reject"}:
            raise ValueError(f"{candidate_id}: decision must be select or reject")
        validate_scores(candidate.get("scores"), candidate_id, decision == "select")
        if decision == "reject":
            require_text(candidate, "reject_reason", 8, f"{candidate_id}: ")
        else:
            selected[candidate_id] = candidate
    if len(selected) != len(clips):
        raise ValueError(f"selection_pool: selected candidates {len(selected)} != clips {len(clips)}")

    for clip in clips:
        candidate_id = str(clip.get("candidate_id", ""))
        candidate = selected.get(candidate_id)
        if not candidate:
            raise ValueError(f"{clip.get('id')}: candidate_id is not a selected pool candidate")
        if str(candidate.get("selected_clip_id", "")) != str(clip.get("id")):
            raise ValueError(f"{candidate_id}: selected_clip_id does not match {clip.get('id')}")


def refine_word_boundary(segment, quote, side):
    """Resolve an exact quote to word timestamps without asking AI for seconds."""
    words = segment.get("words") or []
    compact_words = [compact(word.get("word", word.get("text", ""))) for word in words]
    if not words or any(not item for item in compact_words):
        return float(segment[side]), False
    joined = "".join(compact_words)
    needle = compact(quote)
    position = joined.find(needle) if side == "start" else joined.rfind(needle)
    if position < 0:
        return float(segment[side]), False
    char_map = [index for index, item in enumerate(compact_words) for _char in item]
    word_index = char_map[position] if side == "start" else char_map[position + len(needle) - 1]
    word = words[word_index]
    if word.get("start") is None or word.get("end") is None:
        return float(segment[side]), False
    if side == "start":
        return max(float(segment["start"]), float(word["start"]) - 0.03), True
    return min(float(segment["end"]), float(word["end"]) + 0.08), True


def validate_visual(clip, by_id):
    visual = require_dict(clip, "visual", f"{clip.get('id')}: ")
    dependency = visual.get("dependency")
    if dependency not in VISUAL_DEPENDENCIES:
        raise ValueError(f"{clip.get('id')}: invalid visual dependency")
    require_text(visual, "reason", 12, f"{clip.get('id')} visual: ")
    if visual.get("speaker_hint", "auto") not in {"auto", "largest", "left", "right", "center"}:
        raise ValueError(f"{clip.get('id')}: invalid speaker_hint")
    crop_quality = visual.get("crop_quality", "not_needed")
    if crop_quality not in {"not_needed", "pass", "fail"}:
        raise ValueError(f"{clip.get('id')}: invalid crop_quality")
    essential = visual.get("essential_segments", [])
    if not isinstance(essential, list) or any(item not in by_id for item in essential):
        raise ValueError(f"{clip.get('id')}: invalid essential_segments")
    composition = clip.get("composition", "auto")
    if composition not in {"auto", "face", "center", "full", "original"}:
        raise ValueError(f"{clip.get('id')}: invalid composition {composition}")
    if dependency != "none":
        if not essential:
            raise ValueError(f"{clip.get('id')}: visual dependency needs essential_segments")
        if composition in {"auto", "face"}:
            raise ValueError(f"{clip.get('id')}: essential visuals cannot be discarded by face composition")
    if composition == "full" and dependency == "none" and crop_quality != "fail" and not visual.get("user_requested"):
        raise ValueError(f"{clip.get('id')}: full composition needs visual dependency, crop failure evidence, or user request")
    return visual


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("transcript", type=Path)
    parser.add_argument("plan", type=Path)
    parser.add_argument("--selection-pool", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--strict-heuristics", action="store_true")
    args = parser.parse_args()

    transcript = json.loads(args.transcript.read_text(encoding="utf-8"))
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    pool = json.loads(args.selection_pool.read_text(encoding="utf-8"))
    if plan.get("version") != 2 or pool.get("version") != 2:
        raise ValueError("Edit plan and selection pool must both use version 2")
    source_segments = transcript.get("segments", [])
    by_id = {int(item["id"]): item for item in source_segments}
    if not by_id:
        raise ValueError("Transcript contains no segments")
    source_duration = max(float(item["end"]) for item in source_segments) - min(float(item["start"]) for item in source_segments)

    settings = plan.get("settings", {})
    max_duration = float(settings.get("max_duration", 120))
    min_duration = float(settings.get("min_duration", 8))
    target_max_duration = float(settings.get("target_max_duration", 90))
    min_part_duration = float(settings.get("min_part_duration", 2))
    clips = plan.get("clips")
    if not isinstance(clips, list) or not clips:
        raise ValueError("Edit plan must contain a non-empty clips array")
    validate_pool(pool, by_id, clips, source_duration)

    warnings = []
    resolved_clips = []
    occupied = []
    for clip_index, clip in enumerate(clips, 1):
        clip_id = str(clip.get("id", f"{clip_index:02d}"))
        topic = str(clip.get("topic", f"切片{clip_index}")).strip()
        if clip.get("content_type") not in CONTENT_TYPES:
            raise ValueError(f"{clip_id}: invalid or missing content_type")
        require_text(clip, "standalone_review", 12, f"{clip_id}: ")
        require_text(clip, "ending_review", 8, f"{clip_id}: ")
        viewer_value = require_dict(clip, "viewer_value", f"{clip_id}: ")
        for key in ("audience_problem", "takeaway", "evidence"):
            require_text(viewer_value, key, 10, f"{clip_id} viewer_value: ")
        visual = validate_visual(clip, by_id)
        composition = clip.get("composition", "auto")
        editing = require_dict(clip, "editing", f"{clip_id}: ")
        require_text(editing, "opening_strategy", 12, f"{clip_id} editing: ")
        require_text(editing, "continuous_vs_edited", 12, f"{clip_id} editing: ")
        require_text(editing, "pace_review", 12, f"{clip_id} editing: ")
        removed_ranges = editing.get("removed_ranges")
        if not isinstance(removed_ranges, list):
            raise ValueError(f"{clip_id}: removed_ranges must be an array")
        for removed in removed_ranges:
            start_id, end_id = int(removed.get("start_segment_id")), int(removed.get("end_segment_id"))
            if start_id not in by_id or end_id not in by_id or start_id > end_id:
                raise ValueError(f"{clip_id}: invalid removed range")
            if removed.get("code") not in REMOVAL_CODES:
                raise ValueError(f"{clip_id}: invalid removal code")
            require_text(removed, "reason", 8, f"{clip_id} removed range: ")

        parts = clip.get("parts")
        if not isinstance(parts, list) or not parts:
            raise ValueError(f"{clip_id}: parts must be a non-empty array")
        resolved_parts = []
        for part_index, part in enumerate(parts, 1):
            start_id = int(part.get("start_segment_id"))
            end_id = int(part.get("end_segment_id"))
            if start_id not in by_id or end_id not in by_id or start_id > end_id:
                raise ValueError(f"{clip_id} part {part_index}: invalid segment range")
            if part.get("role") not in PART_ROLES:
                raise ValueError(f"{clip_id} part {part_index}: invalid or missing role")
            start_segment = by_id[start_id]
            end_segment = by_id[end_id]
            quote_start = str(part.get("quote_start", "")).strip()
            quote_end = str(part.get("quote_end", "")).strip()
            if not quote_start or compact(quote_start) not in compact(start_segment["text"]):
                raise ValueError(f"{clip_id} part {part_index}: quote_start does not match segment {start_id}")
            if not quote_end or compact(quote_end) not in compact(end_segment["text"]):
                raise ValueError(f"{clip_id} part {part_index}: quote_end does not match segment {end_id}")
            start, start_refined = refine_word_boundary(start_segment, quote_start, "start")
            end, end_refined = refine_word_boundary(end_segment, quote_end, "end")
            if end <= start:
                raise ValueError(f"{clip_id} part {part_index}: refined quote boundaries are empty")
            if end - start < min_part_duration:
                raise ValueError(f"{clip_id} part {part_index}: duration is below {min_part_duration}s")
            for previous_part in resolved_parts:
                if min(end, previous_part["end"]) - max(start, previous_part["start"]) > 0.05:
                    raise ValueError(f"{clip_id} part {part_index}: source ranges overlap")
            text = " ".join(by_id[item_id]["text"] for item_id in range(start_id, end_id + 1))
            resolved_parts.append({
                "start_segment_id": start_id,
                "end_segment_id": end_id,
                "start": start,
                "end": end,
                "duration": end - start,
                "start_refined": start_refined,
                "end_refined": end_refined,
                "role": part["role"],
                "quote_start": quote_start,
                "quote_end": quote_end,
                "text": text,
            })

        duration = sum(item["duration"] for item in resolved_parts)
        if duration > max_duration + 0.05 or duration < min_duration:
            raise ValueError(f"{clip_id}: duration {duration:.2f}s is outside {min_duration:.2f}-{max_duration:.2f}s")
        if duration > target_max_duration:
            require_text(editing, "extended_duration_reason", 20, f"{clip_id} editing: ")
        if duration > 45 and len(parts) == 1 and not removed_ranges:
            require_text(editing, "continuous_reason", 20, f"{clip_id} editing: ")

        join_reviews = clip.get("join_reviews", [])
        if len(join_reviews) != len(parts) - 1:
            raise ValueError(f"{clip_id}: expected {len(parts) - 1} join_reviews, got {len(join_reviews)}")
        for join_index, review in enumerate(join_reviews):
            before = require_text(review, "before", 2, f"{clip_id}: ")
            after = require_text(review, "after", 2, f"{clip_id}: ")
            require_text(review, "reason", 8, f"{clip_id}: ")
            if review.get("verdict") != "pass":
                raise ValueError(f"{clip_id} join {join_index + 1}: verdict must be pass after revision")
            before_compact = compact(before)
            if before_compact.endswith(QUESTION_ENDINGS) and not review.get("question_answered"):
                raise ValueError(f"{clip_id} join {join_index + 1}: question must be answered and marked question_answered=true")
            after_compact = compact(after)
            if before_compact.endswith(tuple(compact(word) for word in DANGLING_ENDINGS)) or before_compact.endswith("群"):
                warnings.append(f"{clip_id} join {join_index + 1}: possible dangling ending: {before}")
            if after_compact.startswith(tuple(compact(word) for word in AMBIGUOUS_STARTS)):
                warnings.append(f"{clip_id} join {join_index + 1}: verify pronoun/connective reference: {after}")

        last_text = compact(resolved_parts[-1]["text"])
        if last_text.endswith(tuple(compact(word) for word in DANGLING_ENDINGS)) or last_text.endswith("群"):
            warnings.append(f"{clip_id}: possible incomplete final sentence")
        for other_id, other_start, other_end in occupied:
            for part in resolved_parts:
                if min(part["end"], other_end) - max(part["start"], other_start) > 0.5:
                    warnings.append(f"{clip_id}: source content overlaps clip {other_id}")
        occupied.extend((clip_id, part["start"], part["end"]) for part in resolved_parts)

        resolved_clips.append({
            "id": clip_id,
            "candidate_id": clip["candidate_id"],
            "topic": topic,
            "content_type": clip["content_type"],
            "duration": duration,
            "composition": composition,
            "viewer_value": viewer_value,
            "visual": visual,
            "editing": editing,
            "parts": resolved_parts,
            "standalone_review": clip["standalone_review"].strip(),
            "ending_review": clip["ending_review"].strip(),
            "join_reviews": join_reviews,
        })

    if warnings and args.strict_heuristics:
        raise ValueError("Semantic heuristic warnings treated as errors:\n" + "\n".join(warnings))
    output = {
        "version": 2,
        "source": plan.get("source"),
        "settings": {
            "target_duration": float(settings.get("target_duration", 45)),
            "target_max_duration": target_max_duration,
            "max_duration": max_duration,
            "min_duration": min_duration,
            "min_part_duration": min_part_duration,
            "width": int(settings.get("width", 1080)),
            "height": int(settings.get("height", 1920)),
            "normalize_loudness": bool(settings.get("normalize_loudness", True)),
        },
        "source_profile": pool["source_profile"],
        "clips": resolved_clips,
        "validation_warnings": warnings,
        "editorial_qa_status": "plan_validated_final_viewing_required",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "output": str(args.output.resolve()),
        "clips": len(resolved_clips),
        "durations": [round(item["duration"], 2) for item in resolved_clips],
        "warnings": warnings,
        "editorial_qa_status": "plan_validated_final_viewing_required",
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        print(f"Plan validation failed: {exc}", file=sys.stderr)
        raise SystemExit(2)
