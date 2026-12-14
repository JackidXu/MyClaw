"""Bind final rendering to the exact plan that passed lightweight preflight."""

import copy
import hashlib
import json


def plan_content_hash(plan):
    content = copy.deepcopy(plan)
    content.pop("render_lock", None)
    encoded = json.dumps(content, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def verify_render_lock(plan):
    lock = plan.get("render_lock")
    if not isinstance(lock, dict) or lock.get("status") != "ready":
        raise RuntimeError(
            "Rendering is locked. Run preflight.py, review all paper/audio/visual evidence, "
            "then approve it with --review and --locked-output"
        )
    expected = plan_content_hash(plan)
    if lock.get("plan_sha256") != expected:
        raise RuntimeError("The plan changed after preflight approval; rerun lightweight preflight instead of rendering")
    reviewed = {str(item) for item in lock.get("reviewed_clip_ids", [])}
    required = {str(clip["id"]) for clip in plan.get("clips", [])}
    if reviewed != required:
        raise RuntimeError("Preflight approval does not cover exactly the clips scheduled for rendering")
    return True
