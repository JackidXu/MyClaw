#!/usr/bin/env python3
"""Fail closed unless content, visual and technical reviews are complete."""

import argparse
import json
import sys
from pathlib import Path


def evidence(container, key, minimum=20):
    value = str(container.get(key, "")).strip()
    if len(value) < minimum:
        raise ValueError(f"Missing or too-short {key}")
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("resolved_plan", type=Path)
    parser.add_argument("technical_qa", type=Path)
    parser.add_argument("editorial_qa", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    plan = json.loads(args.resolved_plan.read_text(encoding="utf-8"))
    technical = json.loads(args.technical_qa.read_text(encoding="utf-8"))
    editorial = json.loads(args.editorial_qa.read_text(encoding="utf-8"))
    reviews = {str(item.get("id")): item for item in editorial.get("clips", [])}
    technical_by_file = {str(item.get("file")): item for item in technical}
    receipts = []
    for clip in plan["clips"]:
        clip_id = str(clip["id"])
        review = reviews.get(clip_id)
        if not review:
            raise ValueError(f"{clip_id}: missing editorial review")
        for section in ("content", "visual", "technical"):
            if review.get(section, {}).get("status") != "pass":
                raise ValueError(f"{clip_id}: {section} QA has not passed")
            evidence(review[section], "evidence")
        content = review["content"]
        visual = review["visual"]
        if len(clip["parts"]) > 1 and not content.get("joins_played"):
            raise ValueError(f"{clip_id}: all joins must be played in the rendered video")
        frames = visual.get("frame_paths")
        if not isinstance(frames, list) or len(frames) < 3:
            raise ValueError(f"{clip_id}: at least three representative frame paths are required")
        if any(not Path(path).is_absolute() for path in frames):
            raise ValueError(f"{clip_id}: visual evidence frame paths must be absolute")
        missing = [path for path in frames if not Path(path).is_file()]
        if missing:
            raise ValueError(f"{clip_id}: visual evidence frames do not exist: {missing}")
        output_file = str(review.get("file", ""))
        if output_file not in technical_by_file:
            raise ValueError(f"{clip_id}: output file does not match technical QA report")
        if technical_by_file[output_file].get("status") not in {"pass", "warn"}:
            raise ValueError(f"{clip_id}: technical QA failed")
        receipts.append({
            "id": clip_id,
            "file": output_file,
            "viewer_takeaway": clip.get("viewer_value", {}).get("takeaway"),
            "content_qa": "pass",
            "visual_qa": "pass",
            "technical_qa": technical_by_file[output_file]["status"],
        })
    output = {
        "status": "ready",
        "scope": "content_visual_and_technical_qa_passed",
        "clips": receipts,
    }
    args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(output, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
        print(f"Delivery QA failed: {exc}", file=sys.stderr)
        raise SystemExit(2)
