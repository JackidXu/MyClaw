#!/usr/bin/env python3
"""Locked-camera-first 9:16 crop planning.

Hold perfectly still in the safe region, move only for a real reposition,
then lock again.
"""

import math


SAMPLE_FPS = 3
LOST_HOLD_SEC = 1.25
MIN_COVERAGE = 0.4
FACE_ENVELOPE_MARGIN = 0.025
CENTER_SNAP_DISTANCE = 0.035


def median(values):
    values = sorted(values)
    return values[len(values) // 2]


def clamp(value, low, high):
    return min(max(value, low), high)


def fill_gaps(samples):
    output = []
    last_valid = None
    last_valid_t = None
    for sample in samples:
        if sample.get("cx") is not None:
            last_valid = sample
            last_valid_t = sample["t"]
            output.append(sample)
        elif last_valid is not None and sample["t"] - last_valid_t <= LOST_HOLD_SEC:
            output.append({**sample, **{key: last_valid.get(key) for key in ("cx", "left", "right")}})
        else:
            output.append(sample)
    first_valid = next((item for item in output if item.get("cx") is not None), None)
    if first_valid:
        for item in output:
            if item["t"] >= first_valid["t"]:
                break
            if first_valid["t"] - item["t"] <= LOST_HOLD_SEC:
                item.update({key: first_valid.get(key) for key in ("cx", "left", "right")})
    return output


def plan_locked_camera(samples, src_width, src_height):
    crop_width = math.floor((src_height * 9 / 16) / 2) * 2
    if crop_width >= src_width or not samples:
        return None
    coverage = sum(item.get("cx") is not None for item in samples) / len(samples)
    if coverage < MIN_COVERAGE:
        return None
    crop_fraction = crop_width / src_width

    def clamp_left(left):
        return round(clamp(left, 0, 1 - crop_fraction) * src_width)

    def clamp_center(center):
        return clamp_left(center - crop_fraction / 2)

    visible = [item for item in samples if item.get("cx") is not None]
    envelope_left = min(item["left"] for item in visible)
    envelope_right = max(item["right"] for item in visible)
    if envelope_right - envelope_left + FACE_ENVELOPE_MARGIN * 2 <= crop_fraction:
        center = (envelope_left + envelope_right) / 2
        if abs(center - 0.5) <= CENTER_SNAP_DISTANCE:
            center = 0.5
        return [{"t": samples[0]["t"], "x": clamp_center(center), "hold": True}]

    stable = []
    for index, sample in enumerate(samples):
        window = samples[max(0, index - 2):min(len(samples), index + 3)]
        valid = [item for item in window if item.get("cx") is not None]
        if sample.get("cx") is None or not valid:
            stable.append({"t": sample["t"], "cx": None, "left": None, "right": None})
        else:
            stable.append({
                "t": sample["t"],
                "cx": median([item["cx"] for item in valid]),
                "left": median([item["left"] for item in valid]),
                "right": median([item["right"] for item in valid]),
            })

    initial = [item for item in samples[:7] if item.get("cx") is not None]
    if not initial:
        return None
    current_x = clamp_center(median([item["cx"] for item in initial]))
    target_x = current_x
    keyframes = [{"t": samples[0]["t"], "x": current_x, "hold": True}]
    safe_margin = min(0.035, crop_fraction * 0.14)
    destination_margin = min(0.055, crop_fraction * 0.2)
    min_move_px = 12
    move_seconds = 1.6
    move_end = float("-inf")

    for index, sample in enumerate(stable):
        if sample.get("cx") is None:
            continue
        moving = sample["t"] < move_end
        if not moving:
            current_x = target_x
        basis_x = target_x if moving else current_x
        margin = destination_margin if moving else safe_margin
        crop_left = basis_x / src_width
        crop_right = crop_left + crop_fraction
        target_left = crop_left
        if sample["left"] < crop_left + margin:
            target_left = sample["left"] - margin
        if sample["right"] > crop_right - margin:
            target_left = sample["right"] + margin - crop_fraction
        if not moving and target_left == crop_left:
            previous = stable[max(0, index - 3)]
            if previous.get("cx") is not None and abs(sample["cx"] - previous["cx"]) >= 0.025:
                target_left = sample["cx"] - crop_fraction / 2
        next_target = clamp_left(target_left)
        actually_clipped = sample["left"] < crop_left or sample["right"] > crop_right
        if abs(next_target - basis_x) < min_move_px and not actually_clipped:
            continue
        end = min(samples[-1]["t"], sample["t"] + move_seconds)
        if end <= sample["t"]:
            continue
        if moving:
            target_x = next_target
            move_end = end
            keyframes[-1].update({"t": end, "x": target_x, "hold": True})
        else:
            keyframes.append({"t": sample["t"], "x": current_x, "ease": True})
            target_x = next_target
            move_end = end
            keyframes.append({"t": end, "x": target_x, "hold": True})
    keyframes[-1]["hold"] = True
    return compile_keyframes(keyframes)


def compile_keyframes(keyframes, maximum=32):
    if len(keyframes) <= maximum:
        selected = keyframes
    else:
        mandatory = {0, len(keyframes) - 1}
        for index, item in enumerate(keyframes):
            if item.get("hold"):
                mandatory.add(index)
                if index + 1 < len(keyframes):
                    mandatory.add(index + 1)
        if len(mandatory) >= maximum:
            selected = [keyframes[index] for index in sorted(mandatory)]
        else:
            selected_indexes = set(mandatory)
            for index in range(maximum * 3):
                selected_indexes.add(round(index * (len(keyframes) - 1) / max(1, maximum * 3 - 1)))
                if len(selected_indexes) >= maximum:
                    break
            selected = [keyframes[index] for index in sorted(selected_indexes)[:maximum]]
    output = []
    for item in selected:
        if not output or item["t"] > output[-1]["t"] + 0.0001:
            output.append(item)
    return output


def crop_x_at_time(keyframes, timestamp):
    if not keyframes:
        return 0
    if timestamp <= keyframes[0]["t"]:
        return keyframes[0]["x"]
    for first, second in zip(keyframes, keyframes[1:]):
        if timestamp >= second["t"]:
            continue
        if first.get("hold") or second["t"] <= first["t"]:
            return first["x"]
        progress = clamp((timestamp - first["t"]) / (second["t"] - first["t"]), 0, 1)
        if first.get("ease"):
            progress = progress * progress * (3 - 2 * progress)
        return first["x"] + (second["x"] - first["x"]) * progress
    return keyframes[-1]["x"]


def evaluate_coverage(samples, keyframes, src_width, crop_width):
    output = []
    for sample in samples:
        if sample.get("left") is None:
            continue
        left = sample["left"] * src_width
        right = sample["right"] * src_width
        if right <= left:
            continue
        crop_left = crop_x_at_time(keyframes, sample["t"])
        visible = max(0, min(right, crop_left + crop_width) - max(left, crop_left))
        output.append({"t": sample["t"], "visible_fraction": round(visible / (right - left), 4)})
    return output


def render_crop_expression(keyframes):
    if not keyframes:
        return "0"
    if len(keyframes) == 1:
        return str(keyframes[0]["x"])
    expression = str(keyframes[-1]["x"])
    for first, second in reversed(list(zip(keyframes, keyframes[1:]))):
        delta = f"{second['t'] - first['t']:.4f}"
        linear = f"(t-{first['t']:.3f})/{delta}"
        progress = f"({linear}*{linear}*(3-2*{linear}))" if first.get("ease") else linear
        segment = str(first["x"]) if first.get("hold") else f"{first['x']}+{second['x'] - first['x']}*{progress}"
        expression = f"if(lt(t,{second['t']:.3f}),{segment},{expression})"
    return f"if(lt(t,{keyframes[0]['t']:.3f}),{keyframes[0]['x']},{expression})"
