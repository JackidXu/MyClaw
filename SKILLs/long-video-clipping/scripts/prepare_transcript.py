#!/usr/bin/env python3
"""Normalize Whisper JSON into stable segment IDs for AI selection.

Uses only the Python standard library. Input must come from Heyclaw's built-in
Whisper (or another Whisper-compatible JSON producer); this script never runs
or downloads an ASR model.
"""

import argparse
import json
from pathlib import Path


def clock(seconds):
    milliseconds = max(0, round(float(seconds) * 1000))
    hours, milliseconds = divmod(milliseconds, 3600000)
    minutes, milliseconds = divmod(milliseconds, 60000)
    secs, milliseconds = divmod(milliseconds, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{milliseconds:03d}"


def normalize(data):
    raw_segments = data.get("segments")
    if not isinstance(raw_segments, list) or not raw_segments:
        raise ValueError("Whisper JSON must contain a non-empty 'segments' array")

    segments = []
    for raw in raw_segments:
        text = str(raw.get("text", "")).strip()
        if not text:
            continue
        start = float(raw.get("start", 0))
        end = float(raw.get("end", start))
        if end <= start:
            continue
        words = []
        for item in raw.get("words", []) or []:
            if item.get("start") is None or item.get("end") is None:
                continue
            word = str(item.get("word", item.get("text", "")))
            word_start = float(item["start"])
            word_end = float(item["end"])
            if word and word_end > word_start:
                words.append({"text": word, "start": word_start, "end": word_end})
        segments.append({
            "id": len(segments) + 1,
            "start": start,
            "end": end,
            "text": text,
            "words": words,
        })
    if not segments:
        raise ValueError("No timed text segments remain after normalization")
    return {
        "version": 1,
        "engine": "heyclaw-whisper",
        "language": data.get("language", "unknown"),
        "duration": max(item["end"] for item in segments),
        "segments": segments,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("whisper_json", type=Path)
    parser.add_argument("--out-dir", type=Path, required=True)
    args = parser.parse_args()

    data = json.loads(args.whisper_json.read_text(encoding="utf-8"))
    transcript = normalize(data)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    json_path = args.out_dir / "transcript.json"
    text_path = args.out_dir / "transcript.txt"
    json_path.write_text(json.dumps(transcript, ensure_ascii=False, indent=2), encoding="utf-8")
    lines = [
        f"[{item['id']}] {clock(item['start'])} --> {clock(item['end'])} {item['text']}"
        for item in transcript["segments"]
    ]
    text_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({
        "segments": len(transcript["segments"]),
        "duration": transcript["duration"],
        "word_timestamps": sum(bool(item["words"]) for item in transcript["segments"]),
        "transcript_json": str(json_path.resolve()),
        "transcript_text": str(text_path.resolve()),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
