import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

import preflight
import render_clips
from detect_faces import pick_main
from locking import plan_content_hash, verify_render_lock
from preflight import approve_plan, clip_frame_points, protect_part_boundaries, review_template, write_paper_edit
from reframe import crop_x_at_time, plan_locked_camera, render_crop_expression
from validate_plan import minimum_candidate_count, refine_word_boundary


class EnvironmentTests(unittest.TestCase):
    @patch("render_clips.importlib.util.find_spec", return_value=None)
    def test_auto_never_downgrades_for_missing_face_dependencies(self, _find_spec):
        with self.assertRaisesRegex(RuntimeError, "dependency-based fallback is disabled"):
            render_clips.video_filter(
                "auto", {"width": 1920, "height": 1080}, 1080, 1920,
                Path("unused"), Path("unused"), [],
            )

    @patch("render_clips.importlib.util.find_spec", return_value=None)
    def test_explicit_full_frame_does_not_need_face_dependencies(self, _find_spec):
        graph, _plan, _fallback, width, height = render_clips.video_filter(
            "full", {"width": 1920, "height": 1080}, 1080, 1920,
            Path("unused"), Path("unused"), [],
        )
        self.assertIn("gblur", graph)
        self.assertEqual((width, height), (1080, 1920))


class ReframeTests(unittest.TestCase):
    def test_small_motion_is_fully_locked(self):
        samples = []
        for index in range(90):
            center = 0.5 + (0.002 if index % 2 else -0.002)
            samples.append({"t": index / 3, "cx": center, "left": center - 0.02, "right": center + 0.02})
        plan = plan_locked_camera(samples, 1920, 1080)
        self.assertEqual(len(plan), 1)
        self.assertTrue(plan[0]["hold"])
        self.assertEqual(crop_x_at_time(plan, 1), crop_x_at_time(plan, 20))

    def test_real_reposition_moves_then_locks(self):
        samples = []
        for index in range(120):
            center = 0.25 if index < 30 else 0.75
            samples.append({"t": index / 3, "cx": center, "left": center - 0.02, "right": center + 0.02})
        plan = plan_locked_camera(samples, 1920, 1080)
        self.assertTrue(any(item.get("ease") for item in plan))
        self.assertTrue(plan[-1]["hold"])
        self.assertEqual(crop_x_at_time(plan, 1), crop_x_at_time(plan, 5))
        self.assertEqual(crop_x_at_time(plan, 20), crop_x_at_time(plan, 30))
        self.assertIn("if(lt(t,", render_crop_expression(plan))


class SpeakerSelectionTests(unittest.TestCase):
    def test_direction_hint_can_override_large_poster_face(self):
        poster = (100, 100, 120, 120)
        speaker = (500, 180, 40, 40)
        self.assertEqual(pick_main([poster, speaker], None, 0, "auto"), poster)
        self.assertEqual(pick_main([poster, speaker], None, 0, "right"), speaker)


class WordBoundaryTests(unittest.TestCase):
    def test_quotes_resolve_to_word_timestamps(self):
        segment = {
            "start": 10, "end": 20, "text": "各位今天我们讨论内容获客",
            "words": [
                {"word": "各位", "start": 10, "end": 11},
                {"word": "今天", "start": 11, "end": 12},
                {"word": "我们", "start": 12, "end": 13},
                {"word": "讨论", "start": 13, "end": 14},
                {"word": "内容", "start": 14, "end": 15},
                {"word": "获客", "start": 15, "end": 16},
            ],
        }
        start, start_refined = refine_word_boundary(segment, "我们讨论", "start")
        end, end_refined = refine_word_boundary(segment, "内容获客", "end")
        self.assertAlmostEqual(start, 11.97)
        self.assertAlmostEqual(end, 16.08)
        self.assertTrue(start_refined)
        self.assertTrue(end_refined)


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.transcript = {
            "version": 2,
            "segments": [
                {"id": index + 1, "start": index * 5, "end": (index + 1) * 5, "text": text, "words": []}
                for index, text in enumerate([
                    "很多老板以为做IP就是为了出名。",
                    "其实更重要的是让适合的客户理解你的价值。",
                    "中间内容一。",
                    "中间内容二。",
                    "当客户主动咨询时，他已经看过你的内容。",
                    "所以成交沟通会更顺畅。",
                    "这就是内容建立信任的价值。",
                    "也是做IP和单纯追求流量的区别。",
                ])
            ],
        }
        (self.root / "transcript.json").write_text(json.dumps(self.transcript, ensure_ascii=False), encoding="utf-8")
        scores = {"audience_fit": 5, "payoff": 5, "substance": 4, "standalone": 5, "hook": 4}
        self.pool = {
            "version": 2,
            "source_profile": {
                "content_goal": ["测试知识交付"],
                "target_audience": "需要理解内容价值的测试观众",
                "format": "mixed",
                "value_carrier": "words",
                "value_promise": "帮助测试观众获得具体判断和方法",
                "profile_evidence": "来自当前测试转写和明确测试目标",
            },
            "coverage_review": [
                {"segment_start": 1, "segment_end": 8, "candidates_found": 6, "empty_reason": ""}
            ],
            "candidates": [
                {
                    "id": "c01", "start_segment_id": 1, "end_segment_id": 6,
                    "summary": "内容建立信任并改善成交沟通", "viewer_payoff": "理解内容如何提前建立客户信任",
                    "scores": scores, "decision": "select", "reject_reason": "", "selected_clip_id": "01",
                }
            ] + [
                {
                    "id": f"c{index:02d}", "start_segment_id": 1, "end_segment_id": 2,
                    "summary": "价值较弱的备选内容", "viewer_payoff": "只有有限背景信息",
                    "scores": {"audience_fit": 2, "payoff": 2, "substance": 2, "standalone": 3, "hook": 3},
                    "decision": "reject", "reject_reason": "信息不足且没有完整观众收益", "selected_clip_id": "",
                }
                for index in range(2, 7)
            ],
        }

    def tearDown(self):
        self.temp.cleanup()

    def plan(self):
        return {
            "version": 2,
            "settings": {"max_duration": 120, "target_max_duration": 90, "min_duration": 8, "min_part_duration": 2},
            "clips": [{
                "id": "01", "candidate_id": "c01", "topic": "测试", "content_type": "method", "composition": "auto",
                "viewer_value": {
                    "audience_problem": "客户在没有建立信任时难以沟通",
                    "takeaway": "用持续内容让客户提前理解价值",
                    "evidence": "原片明确说明客户咨询前已经看过内容",
                },
                "visual": {
                    "dependency": "none", "essential_segments": [], "crop_quality": "not_needed",
                    "reason": "本条价值全部来自语言论述，无需保留额外视觉信息",
                },
                "editing": {
                    "opening_strategy": "直接从客户已经看过内容的具体情境开始",
                    "continuous_vs_edited": "连续版包含重复铺垫，重排后更直接且保留完整论证",
                    "continuous_reason": "", "extended_duration_reason": "",
                    "pace_review": "二十秒内完成情境、观点和结论推进",
                    "removed_ranges": [
                        {"start_segment_id": 3, "end_segment_id": 4, "code": "repetition", "reason": "重复背景不影响本条核心论证"}
                    ],
                },
                "parts": [
                    {"start_segment_id": 5, "end_segment_id": 6, "quote_start": "当客户主动咨询时", "quote_end": "成交沟通会更顺畅", "role": "hook"},
                    {"start_segment_id": 1, "end_segment_id": 2, "quote_start": "很多老板以为", "quote_end": "理解你的价值", "role": "conclusion"},
                ],
                "standalone_review": "这条测试内容可以独立理解，原因和结论都完整保留。",
                "ending_review": "结尾完整说明价值，没有半截句子。",
                "join_reviews": [{"before": "当客户主动咨询时，他已经看过你的内容。所以成交沟通会更顺畅。", "after": "很多老板以为做IP就是为了出名。其实更重要的是让适合的客户理解你的价值。", "verdict": "pass", "reason": "这是测试重排功能，实际项目仍需审查语义顺序。"}],
            }],
        }

    def validate(self, plan, extra=None):
        (self.root / "plan.json").write_text(json.dumps(plan, ensure_ascii=False), encoding="utf-8")
        (self.root / "pool.json").write_text(json.dumps(self.pool, ensure_ascii=False), encoding="utf-8")
        command = [
            sys.executable, str(SCRIPTS / "validate_plan.py"),
            str(self.root / "transcript.json"), str(self.root / "plan.json"),
            "--selection-pool", str(self.root / "pool.json"),
            "--output", str(self.root / "resolved.json"),
        ]
        if extra:
            command.extend(extra)
        return subprocess.run(command, capture_output=True, text=True)

    def test_reordered_parts_are_allowed(self):
        result = self.validate(self.plan())
        self.assertEqual(result.returncode, 0, result.stderr)
        resolved = json.loads((self.root / "resolved.json").read_text(encoding="utf-8"))
        self.assertEqual(resolved["clips"][0]["parts"][0]["start"], 20)
        self.assertEqual(resolved["clips"][0]["parts"][1]["start"], 0)

    def test_missing_join_review_fails(self):
        plan = self.plan()
        plan["clips"][0]["join_reviews"] = []
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)

    def test_unanswered_question_join_fails(self):
        plan = self.plan()
        plan["clips"][0]["join_reviews"][0]["before"] = "什么叫参考呢？"
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("question_answered", result.stderr)

    def test_wrong_quote_fails(self):
        plan = self.plan()
        plan["clips"][0]["parts"][0]["quote_start"] = "不存在的原话"
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)

    def test_full_frame_requires_visual_evidence(self):
        plan = self.plan()
        plan["clips"][0]["composition"] = "full"
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("full composition needs", result.stderr)

    def test_default_target_max_duration_is_90(self):
        plan = self.plan()
        del plan["settings"]["target_max_duration"]
        result = self.validate(plan)
        self.assertEqual(result.returncode, 0, result.stderr)
        resolved = json.loads((self.root / "resolved.json").read_text(encoding="utf-8"))
        self.assertEqual(resolved["settings"]["target_max_duration"], 90)

    def test_over_90_seconds_requires_extended_duration_reason(self):
        for index, segment in enumerate(self.transcript["segments"]):
            segment["start"], segment["end"] = index * 25, (index + 1) * 25
        (self.root / "transcript.json").write_text(
            json.dumps(self.transcript, ensure_ascii=False), encoding="utf-8"
        )
        plan = self.plan()
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("extended_duration_reason", result.stderr)
        plan["clips"][0]["editing"]["extended_duration_reason"] = "这段论述与案例持续推进，需要一百秒才能完整保留必要证据"
        result = self.validate(plan)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_long_continuous_clip_requires_specific_reason(self):
        for index, segment in enumerate(self.transcript["segments"]):
            segment["start"], segment["end"] = index * 10, (index + 1) * 10
        (self.root / "transcript.json").write_text(json.dumps(self.transcript, ensure_ascii=False), encoding="utf-8")
        plan = self.plan()
        clip = plan["clips"][0]
        clip["parts"] = [{"start_segment_id": 1, "end_segment_id": 8, "quote_start": "很多老板以为", "quote_end": "单纯追求流量的区别", "role": "conclusion"}]
        clip["join_reviews"] = []
        clip["editing"]["removed_ranges"] = []
        clip["editing"]["extended_duration_reason"] = ""
        result = self.validate(plan)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("continuous_reason", result.stderr)

    def test_two_hour_source_requires_duration_scaled_candidate_pool(self):
        self.transcript["segments"][-1]["end"] = 7200
        (self.root / "transcript.json").write_text(
            json.dumps(self.transcript, ensure_ascii=False), encoding="utf-8"
        )
        result = self.validate(self.plan())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("at least 24 candidates", result.stderr)

        template = self.pool["candidates"][-1]
        for index in range(7, 25):
            candidate = dict(template)
            candidate["id"] = f"c{index:02d}"
            self.pool["candidates"].append(candidate)
        self.pool["coverage_review"][0]["candidates_found"] = 24
        result = self.validate(self.plan())
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_candidate_minimum_depends_only_on_source_duration(self):
        self.assertEqual(minimum_candidate_count(600), 6)
        self.assertEqual(minimum_candidate_count(1560), 12)
        self.assertEqual(minimum_candidate_count(7200), 24)
        self.assertEqual(minimum_candidate_count(14400), 48)

    def test_every_selected_candidate_must_be_in_edit_plan(self):
        second = dict(self.pool["candidates"][0])
        second["id"] = "c07"
        second["selected_clip_id"] = "02"
        self.pool["candidates"].append(second)
        result = self.validate(self.plan())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("selected candidates 2 != clips 1", result.stderr)

    def test_selected_candidate_must_meet_score_threshold(self):
        self.pool["candidates"][0]["scores"]["payoff"] = 3
        result = self.validate(self.plan())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("thresholds", result.stderr)

    def test_coverage_cannot_skip_transcript_ending(self):
        self.pool["coverage_review"][0]["segment_end"] = 7
        result = self.validate(self.plan())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("coverage", result.stderr)

    def test_prepare_transcript(self):
        source = {"language": "zh", "segments": [{"start": 0, "end": 2, "text": "你好", "words": [{"word": "你", "start": 0, "end": 0.5}, {"word": "好", "start": 0.5, "end": 1}]}]}
        (self.root / "whisper.json").write_text(json.dumps(source, ensure_ascii=False), encoding="utf-8")
        result = subprocess.run([sys.executable, str(SCRIPTS / "prepare_transcript.py"), str(self.root / "whisper.json"), "--out-dir", str(self.root / "prepared")], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        prepared = json.loads((self.root / "prepared" / "transcript.json").read_text(encoding="utf-8"))
        self.assertEqual(prepared["segments"][0]["id"], 1)
        self.assertEqual(len(prepared["segments"][0]["words"]), 2)


class EfficientRenderTests(unittest.TestCase):
    def test_selective_render_skips_unchanged_and_merges_reports(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.mp4"
            source.write_bytes(b"test-source")
            plan = {
                "version": 2,
                "settings": {},
                "clips": [
                    {"id": "01", "topic": "已审", "duration": 1, "parts": [{"start": 0, "end": 1, "duration": 1}]},
                    {"id": "02", "topic": "其余", "duration": 1, "parts": [{"start": 1, "end": 2, "duration": 1}]},
                ],
            }
            plan["render_lock"] = {
                "status": "ready",
                "plan_sha256": plan_content_hash(plan),
                "reviewed_clip_ids": ["01", "02"],
            }
            plan_path = root / "resolved.json"
            plan_path.write_text(json.dumps(plan, ensure_ascii=False), encoding="utf-8")
            output = root / "output"
            info = {"width": 1920, "height": 1080, "fps": 30, "duration": 2}

            def fake_run(command, log_path=None):
                Path(command[-1]).write_bytes(b"rendered")

            with patch("render_clips.probe", return_value=info), \
                    patch("render_clips.video_filter", return_value=("[vcat]null[outv]", None, None, 1080, 1920)), \
                    patch("render_clips.analyze_qa", return_value={"status": "pass"}), \
                    patch("render_clips.run", side_effect=fake_run) as run_mock:
                with patch.object(sys, "argv", [
                    "render_clips.py", str(source), str(plan_path),
                    "--out-dir", str(output), "--clip-id", "01",
                ]):
                    render_clips.main()
                self.assertEqual(run_mock.call_count, 1)
                run_mock.reset_mock()
                with patch.object(sys, "argv", [
                    "render_clips.py", str(source), str(plan_path),
                    "--out-dir", str(output), "--skip-unchanged",
                ]):
                    render_clips.main()
                self.assertEqual(run_mock.call_count, 1, "Only the second clip should be rendered")

            receipts = json.loads((output / "render_receipt.json").read_text(encoding="utf-8"))
            reports = json.loads((output / "qa_report.json").read_text(encoding="utf-8"))
            self.assertEqual([item["clip_id"] for item in receipts], ["01", "02"])
            self.assertEqual([item["clip_id"] for item in reports], ["01", "02"])

    def test_render_rejects_unlocked_plan(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "source.mp4"
            source.write_bytes(b"test-source")
            plan = {"version": 2, "clips": [{"id": "01", "parts": [{"start": 0, "end": 1}]}]}
            plan_path = root / "resolved.json"
            plan_path.write_text(json.dumps(plan), encoding="utf-8")
            with patch.object(sys, "argv", ["render_clips.py", str(source), str(plan_path), "--out-dir", str(root / "out")]):
                with self.assertRaisesRegex(RuntimeError, "Rendering is locked"):
                    render_clips.main()


class PreflightTests(unittest.TestCase):
    def test_preflight_covers_opening_joins_middle_and_ending(self):
        parts = [
            {"start": 0, "end": 10, "duration": 10},
            {"start": 20, "end": 30, "duration": 10},
        ]
        points = clip_frame_points(parts)
        labels = [label for _part, label, _time in points]
        self.assertEqual(labels, [
            "opening", "part-1-middle", "join-1-before", "join-1-after", "part-2-middle", "ending",
        ])
        for part, _label, source_time in points:
            self.assertGreaterEqual(source_time, part["start"])
            self.assertLessEqual(source_time, part["end"])

    def test_paper_edit_uses_final_play_order(self):
        with tempfile.TemporaryDirectory() as temp:
            destination = Path(temp) / "paper.md"
            plan = {"clips": [{
                "id": "01", "topic": "测试", "duration": 6,
                "viewer_value": {"takeaway": "测试收益"},
                "composition": "auto", "visual": {},
                "parts": [
                    {"role": "hook", "start": 10, "end": 13, "text": "先播放结果", "quote_start": "先", "quote_end": "结果"},
                    {"role": "reason", "start": 0, "end": 3, "text": "再补充原因", "quote_start": "再", "quote_end": "原因"},
                ],
                "editing": {"opening_strategy": "以结果开始", "pace_review": "信息持续推进"},
                "ending_review": "结尾完整",
            }]}
            write_paper_edit(plan, destination)
            text = destination.read_text(encoding="utf-8")
            self.assertLess(text.index("先播放结果"), text.index("再补充原因"))
            self.assertIn("接缝 1", text)

    def test_coarse_boundaries_expand_to_natural_silence_before_rendering(self):
        part = {"start": 10.0, "end": 20.0, "duration": 10.0, "start_refined": False, "end_refined": False}
        with patch("preflight.silence_intervals", return_value=[(9.4, 9.8), (20.2, 20.5)]):
            refined, report = protect_part_boundaries("ffmpeg", Path("unused"), part)
        self.assertAlmostEqual(refined["start"], 9.76)
        self.assertAlmostEqual(refined["end"], 20.24)
        self.assertEqual(report["status"], "pass")
        self.assertLess(report["start_adjustment"], 0)
        self.assertGreater(report["end_adjustment"], 0)

    def test_audio_visual_content_review_locks_exact_candidate(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            candidate = {
                "version": 2,
                "settings": {},
                "clips": [{"id": "01", "topic": "测试", "parts": [{"start": 0, "end": 3, "duration": 3}]}],
            }
            (root / "candidate_plan.json").write_text(json.dumps(candidate), encoding="utf-8")
            review = review_template(candidate, {"01": str(root / "audio.m4a")})
            item = review["clips"][0]
            item.update({
                "status": "pass", "content_reviewed": True, "visual_reviewed": True,
                "audio_reviewed": True, "reviewed_boundaries": item["required_boundaries"],
                "evidence": "已检查纸面内容、全部代表帧以及音频首尾和接缝",
            })
            review_path = root / "review.json"
            review_path.write_text(json.dumps(review), encoding="utf-8")
            locked_path = root / "production.json"
            approve_plan(root, review_path, locked_path)
            locked = json.loads(locked_path.read_text(encoding="utf-8"))
            self.assertTrue(verify_render_lock(locked))
            locked["clips"][0]["parts"][0]["start"] = 0.2
            with self.assertRaisesRegex(RuntimeError, "changed after preflight"):
                verify_render_lock(locked)


class FinalQaTests(unittest.TestCase):
    def test_delivery_fails_until_rendered_joins_are_played(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            output_file = str(root / "clip.mp4")
            plan = {
                "version": 2,
                "clips": [{
                    "id": "01", "viewer_value": {"takeaway": "测试完整交付验收"},
                    "parts": [{"start": 0, "end": 3}, {"start": 5, "end": 8}],
                }],
            }
            technical = [{"file": output_file, "status": "pass"}]
            frames = []
            for index in range(3):
                frame = root / f"frame-{index}.jpg"
                frame.write_bytes(b"test-frame")
                frames.append(str(frame))
            editorial = {
                "clips": [{
                    "id": "01", "file": output_file,
                    "content": {"status": "pass", "joins_played": False, "evidence": "已经无包装检查完整内容、开头、推进和结尾"},
                    "visual": {"status": "pass", "frame_paths": frames, "evidence": "已经检查开头中段结尾的实际人物构图和清晰度"},
                    "technical": {"status": "pass", "evidence": "已经核对全部技术报告、时长、帧率和音轨信息"},
                }]
            }
            for name, data in (("plan.json", plan), ("technical.json", technical), ("editorial.json", editorial)):
                (root / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            command = [
                sys.executable, str(SCRIPTS / "finalize_qa.py"),
                str(root / "plan.json"), str(root / "technical.json"), str(root / "editorial.json"),
                "--output", str(root / "ready.json"),
            ]
            failed = subprocess.run(command, capture_output=True, text=True)
            self.assertNotEqual(failed.returncode, 0)
            editorial["clips"][0]["content"]["joins_played"] = True
            (root / "editorial.json").write_text(json.dumps(editorial, ensure_ascii=False), encoding="utf-8")
            passed = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(passed.returncode, 0, passed.stderr)
            self.assertEqual(json.loads((root / "ready.json").read_text())["status"], "ready")


if __name__ == "__main__":
    unittest.main()
