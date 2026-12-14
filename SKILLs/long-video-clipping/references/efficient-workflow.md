# 轻量预检与一次正式渲染流程

## 一、原则：正式 MP4 不是调参工具

高清长原片的解码和编码有实际成本，不能承诺消除。必须消除的是：用正式高清成片检查首尾、每改 0.2 秒就重渲一条、同一问题反复编码、为局部问题整批重做，以及每条先编码中间片再编码成片。

标准顺序固定为：

**计划校验 → 全条目轻量声学/纸面/画面预检 → 一次审查并锁定 → 每条一次正式编码 → 交付一致性核验**

禁止“代表性高清试片”。代表性试片仍然是在用正式渲染发现本可提前发现的问题。

## 二、首次转写就提供可靠边界证据

1. 调用 Heyclaw Whisper 时优先开启词级时间戳，避免只得到粗句段。
2. 已有转写没有词级时间点时，不为几个切点重新转写整条长视频。`preflight.py` 会只解码保留段的音频，检测首尾附近的自然静音点，并做小幅保护性扩展。
3. 自动保护不能替代试听。找不到自然静音点、保护后会重叠或听感仍可疑时，修改语句范围或补做局部词级转写，仍在预检阶段完成。
4. 秒数只能由校验脚本根据词级时间生成，或由预检脚本根据实际声学静音点保护；AI 不手写 0.2 秒补偿值。

## 三、一次性预检所有条目

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/preflight.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/resolved_plan.json" --out-dir "$WORK_DIR/预检"
```

预检不输出高清试片，只生成：

- `candidate_plan.json`：完成声学边界保护后的候选制作计划；
- `paper_edit.md`：全部条目的最终播放顺序文本；
- `boundary_report.json`：每个片段首尾的词级/静音点证据和自动调整记录；
- 每条 `audio-proof.m4a`：与最终切点、顺序完全一致的轻量音频底片；
- 每条开头、中段、结尾和接缝两侧原片帧；
- `preflight_review.template.json`：逐条、逐边界的审查清单。

在此阶段一次完成：

1. 通读全部纸面成片，解决语义、价值、重复、指代、未答问题和结尾。
2. 播放每条音频底片，重点检查所有首尾和接缝是否吞字、截词、突然接入或漏掉回答。多段必须覆盖全部接缝。
3. 查看全部代表帧，确认视觉依赖、主讲人位置、海报干扰和构图策略。
4. 任何内容问题只修改 `selection_pool.json` 或 `edit_plan.json`，重新校验和轻量预检。不得启动正式渲染来试听或试构图。
5. 音频底片正确但内容需要调整时，仍回到计划；不要保留旧预览冒充新计划已审查。

## 四、全部通过后锁定唯一制作计划

将模板复制为 `preflight_review.json`，逐项填写真实审查结果。每条必须满足：

- `status=pass`；
- `content_reviewed/visual_reviewed/audio_reviewed=true`；
- `reviewed_boundaries` 覆盖该条所有片段的 start/end；
- `evidence` 写明实际看过的纸面、画面和音频证据。

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/preflight.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/resolved_plan.json" --out-dir "$WORK_DIR/预检" \
  --review "$WORK_DIR/预检/preflight_review.json" \
  --locked-output "$WORK_DIR/production_plan.json"
```

锁定包含计划内容指纹和已审查条目。之后任何边界、顺序、构图或设置变化都会使指纹失效，必须重新做轻量预检。`render_clips.py` 对无锁或锁不一致的计划直接报错，不允许绕过。

## 五、每条只进行一次正式视频编码

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/render_clips.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/production_plan.json" \
  --out-dir "$WORK_DIR/成片" --skip-unchanged
```

渲染器直接从原片完成选段、重排、构图、响度和最终编码，不生成 `source-parts.mp4` 中间片。人脸检测也直接读取所选原片段，不先渲染拼接视频。每条正常只需一次最终 H.264 编码。

进程中断或文件缺失时，用同一命令恢复；指纹未变化的完整成片会跳过。`--clip-id` 只用于技术损坏恢复或明确的计划变更，不用于逐条高清试片。

## 六、正式渲染后只做一致性核验

最终 QA 不再承担第一轮选段、边界和构图探索，只确认正式成片与已批准的音频/画面/计划一致：时长、尺寸、帧率、音轨、黑帧、主讲人、必要视觉信息和接缝没有因编码而异常。

默认不重跑整批 ASR，不重复完整内容评审。已经批准的纸面文本与音频底片是内容基准，正式成片只做交付一致性核验。若确有不一致，记录为流程缺陷并回到轻量预检；不得把“渲染→听一下→改 0.2 秒→再渲染”恢复为日常工作法。
