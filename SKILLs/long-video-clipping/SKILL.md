---
name: 长视频切片
version: 1.2.0
agent_created: true
description: 长视频切片（long-video-clipping）——把2–4小时直播、课程、访谈或演示原片，通过Heyclaw内置Whisper、AI全片价值选段、内容精剪和FFmpeg合成，输出可供后续包装的高质量内容底片。候选池最低数量按原片时长确定，所有通过硬门槛、评分和弱重复审查的候选全量输出，不设默认条数或固定上限。支持环境自动准备、候选池评分与淘汰、冗余删除、多段重排、词级边界、接缝审查、按视觉依赖构图和三类QA；只用原片画面与原声，不生成字幕、标题、封面或发布文案。交付后停在确认环节，用户确认底片才交棒给切片视频动效剪辑（slice-video-motion-cut）。Use for long-video/livestream clipping, editorial restructuring, vertical reframing and MP4 export without a desktop editor.
---

# 长视频切片（long-video-clipping）— 内容底片选段、精剪与合成

## 目标与边界

输入长视频，输出多条能让陌生观众独立理解、具有明确观众收益、节奏紧凑且画面可用的 MP4 内容底片。默认单条 20–90 秒，以内容推进决定时长；90–120 秒只留给确需完整论证、故事或演示的内容，不能把上限当目标。

本阶段只负责内容根基：全片选段、冗余删减、原意内的结构重排、接缝、原声和构图。**不得**依赖后续标题、字幕、人物介绍、动效、贴纸、封面或发布文案补充语境、制造卖点或挽救节奏。后续包装只能增强合格底片。

允许删除重复、无信息口头禅、现场管理、无关互动和支线，允许用原片已有的结论、冲突或结果作开场。不得切断语义、拼出原片没有的因果或承诺，也不机械去除所有气口。禁止 AI 配音、外部 BGM、外部画面和自动敏感词静音。

不依赖桌面剪辑软件，不下载 Whisper 或 LLM。Heyclaw 提供 Whisper 和 AI；本 Skill 提供环境准备、通用方法、计划校验、构图与渲染脚本。

## 路径规则（必须执行）

- `SKILL_DIR`：本 `SKILL.md` 所在目录的绝对路径，每次先解析并设置。
- `SOURCE_VIDEO`：用户提供的视频绝对路径。
- `WORK_DIR`：默认 `$PWD/长视频切片/<原文件名去扩展名>/`，保存任务文件和成片。
- `ENV_DIR`：默认 `$PWD/长视频切片/.venv/`，作为当前工作区共享隔离环境。
- 如果 `$PWD` 恰好等于 `SKILL_DIR`，改用其父目录下的 `长视频切片产出/`，禁止把环境或产物写进技能分发目录。
- 输入输出一律使用绝对路径，不向用户额外询问输出路径。

```bash
export SKILL_DIR="/absolute/path/to/long-video-clipping"
export SOURCE_VIDEO="/absolute/path/to/live.mp4"
export WORK_DIR="$PWD/长视频切片/live"
mkdir -p "$WORK_DIR"
```

## 标准工作流

### 1. 自动准备完整环境

```bash
export ENV_DIR="$PWD/长视频切片/.venv"
python3 "$SKILL_DIR/scripts/setup_env.py" \
  --env-dir "$ENV_DIR" --out-dir "$WORK_DIR"
source "$WORK_DIR/environment.sh"
```

只有输出 `"status": "ready"` 才能继续。脚本自动安装 NumPy/OpenCV、验证 YuNet，复用或下载 FFmpeg/FFprobe，并生成统一 `LONG_VIDEO_PYTHON` 和程序路径。不得全局安装依赖，不得把环境放进 `SKILL_DIR`。

安装或验证失败就停止。缺依赖或检测异常不得降级；只有人脸覆盖不足等内容安全原因才允许退回完整画面。Heyclaw Whisper 或 AI 不可用时同样停止，不上传外部服务。

### 2. 检查原片并阅读全部方法

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/inspect_video.py" "$SOURCE_VIDEO" --out-dir "$WORK_DIR"
```

查看 `source-contact-sheet.jpg`，并完整阅读：

- `references/selection-rules.md`：任务画像、候选池、硬门槛、评分与独立理解。
- `references/editing-rhythm.md`：单段/精剪比较、删除、结构、节奏和底片验收。
- `references/composition-rules.md`：视觉依赖、人物构图、清晰度和视觉 QA。
- `references/edit-plan-format.md`：v2 候选池和剪辑计划字段。
- `references/final-qa.md`：内容、视觉、技术三类最终验收与交付门槛。
- `references/efficient-workflow.md`：轻量声学/纸面/画面预检、计划锁定和每条一次正式编码；必须按此顺序执行。

这些方法适配口播、访谈、授课、圆桌、连麦、演示和混合内容。不得把某个案例的受众、课件结论或构图写成全场固定规则。

### 3. 用 Heyclaw 内置 Whisper 转写

首次调用 Whisper 就开启词级时间戳。输出 Whisper 兼容 JSON，包含 `segments[].start/end/text` 和 `words[].start/end/word`。句内精剪必须有词级时间戳；没有时只能先使用完整句段，再由预检脚本检测实际静音点保护首尾。不得猜秒数，也不得为几个边界重新转写整条长视频。

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/prepare_transcript.py" \
  "$WORK_DIR/whisper.json" --out-dir "$WORK_DIR"
```

原始结果保存为 `$WORK_DIR/whisper.json`，得到稳定句编号的 `transcript.json/txt`。已有合格转写时直接复用。

### 4. 全片建立候选池并竞争入选

先按 `selection-rules.md` 建立本场 `source_profile`，从用户目标或原片证据确定内容目标、目标观众、直播形式和价值载体，不固定行业或场景。

按 10–15 分钟覆盖全片，视觉/互动候选同时看画面。先写 `$WORK_DIR/selection_pool.json`，再写成片计划：

- 候选池最低数量只按原片时长确定：26 分钟以上至少 `max(12, ceil(原片分钟数÷15)×3)` 个，更短原片至少 6 个；两小时至少 24 个，四小时至少 48 个。该数量是审查下限而非候选或成片上限，不再用目标条数反推候选数量。
- 每个候选填写观众收益、五项评分和保留/淘汰理由。
- 入选至少 20/25，且受众匹配、观众回报、独立理解均不低于 4。
- 排除只有自我宣传、数字噱头、直播上下文、空泛口号和弱重复的候选。
- 不设默认条数或固定上限。所有通过硬门槛、达到评分线且经弱重复审查仍具有独立观众收益的候选，必须全部标记为 `select` 并写入 `edit_plan.json`；合格几条就制作几条，不得为控制条数截断、压低评分或改标 `reject`。只有用户当次明确限制交付条数时才按其要求执行，但仍须完成全片候选审查并记录未交付原因。

### 5. 写内容精剪与构图计划

按 `editing-rhythm.md` 和 `edit-plan-format.md` 写 `$WORK_DIR/edit_plan.json`：

- 每条只保留一个核心观众收益，并写明 `viewer_value`。
- 比较连续版与精剪版，不预设连续或多段谁更好；记录所有删除区间和原因。
- 开头由原片原话进入价值，不依赖后续标题；每 10–20 秒有新信息或叙事推进。
- 超过 90 秒填写 `extended_duration_reason`；单段超过 45 秒且无删减时填写 `continuous_reason`。
- 多段或重排逐接缝连读并填写 `join_reviews`，不得制造新因果。
- 按 `visual.dependency` 决定构图。`auto/face` 用于无关键视觉依赖的人物内容；`full` 只在课件、演示、多人或场景确实承载信息，或实际裁切预览失败时使用。
- 课件有字不等于必须展示，人物小也不等于特写必然模糊；必须给出当场证据。

### 6. 一次完成全条目校验与轻量预检

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/validate_plan.py" \
  "$WORK_DIR/transcript.json" "$WORK_DIR/edit_plan.json" \
  --selection-pool "$WORK_DIR/selection_pool.json" \
  --output "$WORK_DIR/resolved_plan.json" --strict-heuristics

"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/preflight.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/resolved_plan.json" --out-dir "$WORK_DIR/预检"
```

校验覆盖范围、候选数量与评分、观众收益、删除记录、时长、构图、引文和接缝，所有启发式警告也必须处理。预检对所有片段统一执行首尾静音点检测，生成 `candidate_plan.json`、`boundary_report.json`、最终语序纸面文本、每条轻量 `audio-proof.m4a` 和全部代表帧。**不得生成代表性高清试片。**

完整阅读纸面成片、查看全部代表帧，并播放所有音频底片的首尾与接缝。残句、吞字、未答问题、错指代、错误主讲人、视觉依赖和构图都在此阶段解决；修改后重新校验与轻量预检。秒数只能由词级引文或实际声学边界生成，禁止 AI 通过正式成片反复试 0.2 秒补偿。

### 7. 审查锁定后，每条只进行一次正式编码

按 `预检/preflight_review.template.json` 完成所有条目的内容、视觉、音频和逐边界审查，保存为 `preflight_review.json`，再锁定唯一制作计划：

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/preflight.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/resolved_plan.json" --out-dir "$WORK_DIR/预检" \
  --review "$WORK_DIR/预检/preflight_review.json" \
  --locked-output "$WORK_DIR/production_plan.json"

"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/render_clips.py" \
  "$SOURCE_VIDEO" "$WORK_DIR/production_plan.json" \
  --out-dir "$WORK_DIR/成片" --skip-unchanged
```

没有有效 `render_lock`、审查未覆盖全部边界或计划指纹发生变化时，渲染器必须拒绝执行。正式渲染直接从原片完成选段、拼接、构图、响度和 H.264 编码，不生成拼接中间片；每条正常只编码一次。进程中断后用同一命令恢复，未变化成片自动跳过；`--clip-id` 只用于技术恢复或已重新预检的计划变更，不用于高清试片。

默认 1080×1920、保持原片帧率、H.264/AAC 和原声响度标准化，无字幕、标题或动效。输出 MP4、`render_receipt.json`、`qa_report.json` 和必要日志。

### 8. 三类 QA 全部通过才交付

正式渲染后只做与已批准预检的一致性核验，不再进行第一轮内容探索或边界试剪：

1. **内容 QA**：确认正式成片的观众收益、独立理解、开头、推进、接缝和结尾与已批准的纸面文本及音频底片一致。
2. **视觉 QA**：检查人物清晰度与占比、裁切安全、固定优先运镜，以及课件/演示/多人关系是否按当场证据保留。所有 `full` 都必须有独立理由。
3. **技术 QA**：检查时长、分辨率、帧率、音轨、黑帧、异常静音和回执警告。

默认不重跑整批 ASR。`qa_status=pass` 只代表技术项，不能替代内容与视觉通过。确有编码或计划不一致时，记录原因并回到轻量预检，不得恢复“渲染→试听→微调→重渲”的日常流程。按 `references/final-qa.md` 填写 `editorial_qa.json`，附上每条至少三张实际成片代表帧，再执行：

```bash
"$LONG_VIDEO_PYTHON" "$SKILL_DIR/scripts/finalize_qa.py" \
  "$WORK_DIR/production_plan.json" "$WORK_DIR/成片/qa_report.json" \
  "$WORK_DIR/成片/editorial_qa.json" \
  --output "$WORK_DIR/成片/DELIVERY_READY.json"
```

只有生成 `"status": "ready"` 的 `DELIVERY_READY.json` 才能交付。

### 9. 交付即停，等待用户确认底片

交付后停止，不自行进入字幕、标题或动效环节。用任务清单展示全部成片，按 `{序号}-{clip_id}-{topic}.mp4` 顺序逐条列出时长、观众收益、是否精剪、构图和警告，并明确问用户：哪几条可用、哪几条要改。

用户指名要改某条时，回到第 5 步修改该条的 `edit_plan` 与删除记录，重新执行第 6 步校验与轻量预检、第 7 步审查锁定，再按 `--clip-id` 重渲该条；不得跳过预检直接重渲，也不得为对齐零点几秒反复做高清试片。

用户明确确认底片后，才把字幕、标题与动效交给独立剪辑 Skill `slice-video-motion-cut`：

- 下游输入用 `$WORK_DIR/成片/` 与 `DELIVERY_READY.json`，逐条包装，不重新精剪。
- 下游工作目录落在本任务根目录下 `动效剪辑/<切片名>/`，不新建平级根目录，同一原片的多条底片共享该根目录。
- 本任务已生成的 `environment.json` / `environment.sh` 直接交给下游复用，`HEYCLAW_FFMPEG` 无需重新探测或安装。宿主每次命令不继承上一个命令的环境变量，需要时在同一条命令内 inline 传入。

## 异常处理

- 转写缺时间戳或质量差：修复/重跑，不猜时间；句内切割缺词级时间点时退回完整句段或补齐转写。
- 人脸依赖不可用或检测异常：停止并检查 `environment.json`，不得因缺依赖退回 `full`。
- 人脸覆盖不足：依赖完整时可因内容安全退回 `full` 并记录原因，最终仍需视觉复核。
- 原片无音轨：停止，不自动生成配音。
- 单条超过 120 秒：重新精剪；只有用户明确放宽时才修改硬上限。
- 多段可重排但源时间不能重叠，不得借拼接制造原片未表达的结论。
