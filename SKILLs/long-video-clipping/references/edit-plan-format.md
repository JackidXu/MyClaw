# 候选池与剪辑计划格式（v2）

先阅读 `selection-rules.md`、`editing-rhythm.md` 和 `composition-rules.md`。`topic` 只用于区分文件，不是后期标题，也不承担补充上下文的责任。

## 一、先写 `$WORK_DIR/selection_pool.json`

以下示例只展示字段。实际候选数量、覆盖范围和评分必须按当前原片完成，不能照抄示例。

```json
{
  "version": 2,
  "source_profile": {
    "content_goal": ["本场首要传播目标"],
    "target_audience": "由用户要求或原片证据确定的目标观众",
    "format": "mixed",
    "value_carrier": "mixed",
    "value_promise": "这一组切片整体向观众提供的收益",
    "profile_evidence": "判断受众、目标和价值载体的具体依据"
  },
  "coverage_review": [
    {"segment_start": 1, "segment_end": 200, "candidates_found": 4, "empty_reason": ""}
  ],
  "candidates": [
    {
      "id": "c01",
      "start_segment_id": 120,
      "end_segment_id": 150,
      "summary": "候选内容概要",
      "viewer_payoff": "观众看完能获得的具体收益",
      "scores": {"audience_fit": 5, "payoff": 5, "substance": 4, "standalone": 5, "hook": 4},
      "decision": "select",
      "reject_reason": "",
      "selected_clip_id": "01"
    },
    {
      "id": "c02",
      "start_segment_id": 210,
      "end_segment_id": 240,
      "summary": "另一候选概要",
      "viewer_payoff": "该候选实际能提供的收益",
      "scores": {"audience_fit": 3, "payoff": 2, "substance": 3, "standalone": 4, "hook": 5},
      "decision": "reject",
      "reject_reason": "只有结果数字，缺少观众可带走的过程或意义",
      "selected_clip_id": ""
    }
  ]
}
```

`coverage_review` 按句编号覆盖全片，允许相邻块重叠，不允许留下未审区间。无候选块在 `empty_reason` 说明原因。所有候选都写评分；`select` 必须达到门槛，`reject` 必须写具体淘汰理由。所有 `select` 候选必须全部出现在 `clips`，`clips` 也只能来自这些候选，不得只写前 N 条。达到评分线却标记 `reject` 的候选，必须在 `reject_reason` 写明硬门槛或弱重复等实质原因，不能用默认条数、目标条数或制作成本作为理由。

## 二、再写 `$WORK_DIR/edit_plan.json`

```json
{
  "version": 2,
  "source": "/absolute/path/to/live.mp4",
  "settings": {
    "target_duration": 45,
    "target_max_duration": 90,
    "max_duration": 120,
    "min_duration": 8,
    "min_part_duration": 2,
    "width": 1080,
    "height": 1920,
    "normalize_loudness": true
  },
  "clips": [
    {
      "id": "01",
      "candidate_id": "c01",
      "topic": "仅用于文件名",
      "content_type": "method",
      "composition": "auto",
      "viewer_value": {
        "audience_problem": "目标观众在这条里面对的具体问题",
        "takeaway": "观众看完能带走的唯一核心收益",
        "evidence": "原片中支撑收益的具体原因、案例、演示或故事结果"
      },
      "visual": {
        "dependency": "none",
        "speaker_hint": "auto",
        "essential_segments": [],
        "crop_quality": "not_needed",
        "reason": "画面只提供人物表达，没有必须同时阅读或观看的证据"
      },
      "editing": {
        "opening_strategy": "使用原片哪句具体内容开场，为什么无需标题也能进入重点",
        "continuous_vs_edited": "连续版约90秒，精剪约45秒；删除重复和现场互动后论证仍完整",
        "continuous_reason": "",
        "extended_duration_reason": "",
        "pace_review": "每10–20秒有新信息或叙事推进，结尾完成结论",
        "removed_ranges": [
          {
            "start_segment_id": 128,
            "end_segment_id": 130,
            "code": "repetition",
            "reason": "重复同一结论，删除后不影响依据和语气"
          }
        ]
      },
      "parts": [
        {
          "start_segment_id": 120,
          "end_segment_id": 127,
          "quote_start": "第一句中实际存在的原话",
          "quote_end": "最后一句中实际存在的原话",
          "role": "hook"
        },
        {
          "start_segment_id": 131,
          "end_segment_id": 138,
          "quote_start": "后一部分开头原话",
          "quote_end": "后一部分结尾原话",
          "role": "conclusion"
        }
      ],
      "standalone_review": "隐去文件名后，陌生观众仍能独立理解本条收益",
      "ending_review": "结尾完成结论，不停在提问、列举或转场",
      "join_reviews": [
        {
          "before": "前段最后2–3句原文",
          "after": "后段开头2–3句原文",
          "verdict": "pass",
          "reason": "前段完成问题与依据，后段直接给出对应结论，主语和因果一致"
        }
      ]
    }
  ]
}
```

## 三、字段约束

- `content_type`：`method/story/tutorial/demo/interaction/performance/opinion`，按对应内容单元检查完整性，不只看句尾。
- `visual.dependency`：`none/slides/demo/multi_person/scene`。
- `visual.speaker_hint`：`auto/largest/left/right/center`。最大人脸不一定是讲师；海报、屏幕头像或多人干扰时根据实际抽帧选择提示，最终检查跟的是正确人物。
- `visual.crop_quality`：`not_needed/pass/fail`。选择 `full` 必须有视觉依赖、实际裁切失败证据或明确用户要求；不能仅写“人物小、可能模糊”。
- `editing.removed_ranges[].code`：`repetition/live_interaction/filler/tangent/redundant_setup/unsupported_claim/weak_ending`。
- `parts[].role`：`hook/context/claim/reason/evidence/demo/turn/action/conclusion`。
- 单条默认 20–90 秒；超过 90 秒必须写 `extended_duration_reason`。单段超过 45 秒且没有删除区间时必须写 `continuous_reason`。
- 每个保留片段默认至少 2 秒。确需更短的反应或演示镜头，必须避免切断原话，不能为制造节奏保留碎词。
- `quote_start/quote_end` 逐字复制对应句段原话。存在词级时间戳时，脚本会把引文解析为句内精确边界；AI 不手写秒数。缺词级时间戳时只能使用完整句段，并由 `preflight.py` 根据实际静音点保护首尾，不得猜句内时间。
- `parts` 顺序就是成片顺序，可以跨时间点和重排，但不得产生原片没有的因果或承诺。每个接缝必须有对应 `join_reviews`。
- 接缝前段以“呢、吗、嘛、对不对、好不好”等疑问收尾时，只有后段确实回答才能写 `question_answered: true`；没有回答就调整边界，不能留下未答问题。

校验命令：

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/validate_plan.py" \
  "$WORK_DIR/transcript.json" "$WORK_DIR/edit_plan.json" \
  --selection-pool "$WORK_DIR/selection_pool.json" \
  --output "$WORK_DIR/resolved_plan.json"
```

校验失败就修改候选或计划，不跳过检查。`resolved_plan.json` 还不能直接渲染；必须经轻量预检和审查锁定为 `production_plan.json`。正式成片只核对与已批准预检一致，并完成内容、视觉和技术三类交付验收。
