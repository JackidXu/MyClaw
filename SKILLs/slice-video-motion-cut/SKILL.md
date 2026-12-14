---
name: 切片视频动效剪辑
description: 切片视频动效剪辑（slice-video-motion-cut）——接收长视频切片（long-video-clipping）已经完成选段、精剪、构图和 QA 的 MP4 底片，在用户确认底片后才开始包装：保留原片内容、构图、时长与原声，重新转录成片时间码，按语义加入开场钩子、人物介绍、顶部文字、关键词悬浮组、局部信息面板、素材窗和逐句关键词高亮字幕，再用自带 render.js 输出动效成片。支持单条或批量切片、37 种视觉风格（文案+画面两步匹配）、FACE 脸框避让、100+ GSAP 动效模式、中文字体回退链与自带英文字体。Use for packaging finished livestream, interview, course or talking-head clips with motion graphics and sentence subtitles without changing the editorial cut.
version: 1.4.0
agent_created: true
---

# 切片视频动效剪辑（slice-video-motion-cut）— 切片底片 → 动效成片

## 目标与边界

接收已经剪辑完成的短视频底片，输出保留原内容与原声的动效包装版。默认衔接 `long-video-clipping` 的 `$WORK_DIR/成片/`；也接受用户直接提供的其他成品 MP4。

把本技能定位为下游包装环节：

- 保留上游选段、删减、重排、接缝、时长、构图和响度处理，不重新精剪，不运行紧凑化。
- 保留整条原声，不生成 AI 配音，不添加外部 BGM，不覆盖原片音轨。
- 从切片实际表达中提炼画面文字，不补造身份、案例、数据、因果、承诺或卖点。
- 让真人或原始演示画面持续作为视觉锚点，用局部动效层帮助观众理解重点。
- 单条与批量任务使用同一质量线；批量时逐条转录、逐条排时间轴、逐条验收。

## 输入、输出与路径

- 输入：一条或多条成品 MP4；已有的人物姓名、公司职位、头衔资料（缺失时先询问），以及可选品牌色、用户素材和视觉风格要求。
- 上游衔接：若输入目录存在 `DELIVERY_READY.json`，先确认 `status=ready`，按阶段 0 的上游门禁判断是否已获用户确认，再读取对应成片；若用户直接给 MP4，则检查可解码、时长、画幅和音轨后进入包装。
- 输出：每条一个 `output.mp4`，尺寸与输入底片一致，帧率按输入或用户要求设置。
- 依赖：宿主 ASR、node、Chrome/Edge/Chromium、FFmpeg；技能自带 `render.js`、GSAP 和英文字体。

每次先解析绝对路径，不向用户额外询问输出目录。

**沿用上游任务根目录**：当输入底片来自 `long-video-clipping`（输入所在目录或上级存在 `DELIVERY_READY.json`、`environment.json`，或路径形如 `长视频切片/<原片名>/成片/`），`WORK_DIR` 取上游任务根目录下的 `动效剪辑/<切片名>/`，即 `长视频切片/<原片名>/动效剪辑/<切片名>/`，不另建 `切片视频动效剪辑/` 平级根目录。`<原片名>` 与上游 `WORK_DIR` 保持一致，按上游实际绝对路径拼接。同一原片的多条底片共享 `动效剪辑/` 根目录，每条一个子目录。只有用户直接给出独立 MP4、没有上游任务根目录时，才用默认路径。

```bash
export SKILL_DIR="/absolute/path/to/slice-video-motion-cut"
export INPUT_VIDEO="/absolute/path/to/clip.mp4"
export WORK_DIR="$PWD/长视频切片/<原片名>/动效剪辑/<切片名>"
mkdir -p "$WORK_DIR/.composition/vendor" "$WORK_DIR/.composition/fonts" "$WORK_DIR/.composition/vid"
cp "$INPUT_VIDEO" "$WORK_DIR/.composition/input-video.mp4"
cp "$SKILL_DIR/vendor/gsap.min.js" "$WORK_DIR/.composition/vendor/gsap.min.js"
cp "$SKILL_DIR/assets/fonts/"*.woff2 "$WORK_DIR/.composition/fonts/"
```

无上游时 `WORK_DIR` 用 `$PWD/切片视频动效剪辑/<原文件名去扩展名>`。若 `$PWD` 恰好等于 `SKILL_DIR`，改用技能父目录下的 `切片视频动效剪辑产出/`。产物、转录、字体副本和 composition 均写入工作区，不写进技能分发目录。批量任务为每条成片建立独立子目录。

## 默认包装骨架

| # | 效果 | 默认形态 | 时机 |
|---|---|---|---|
| ① | 开场钩子卡 | 风格色玻璃圆角卡，上排情境、下排反差重点 | 0–4.6s；短片可按语义缩短 |
| ② | 人物介绍卡 | 左下玻璃小卡 + accent 竖条；姓名、公司职位、已确认头衔 | 钩子卡退出后进入；只保留一个短展示窗口 |
| ③ | 顶部透明 overlay | 眉题、主行、副行、签名线与进度线，无卡片底 | 适合步骤、观点、分层信息 |
| ④ | 局部信息面板 | 头顶或脸下安全区内的流程、清单、对比、UI 或素材窗 | 选信息结构最强的语义段，次数由内容决定 |
| ⑤ | 关键词悬浮组 | 关键词大字 + 结论短语 + 短下划线，无描边盒 | 适合短列举和短结论 |
| ⑥ | 逐句字幕 rail | 当前风格正文色、底色与关键词强调色；单行显示、每句默认 1–2 个关键词静态高亮 | 跟随每句真实语音起止，DOM 最后且最顶层 |

人物介绍卡只呈现真实人物：先确认他是谁、所在公司与职位、可公开头衔或专业身份，再写入姓名、公司职位与头衔。信息不全时先向用户询问，不用内容标签、主题词或虚构身份替代。素材窗只在素材能增加证据或理解时使用。

## 参考文档

- `references/composition-template.html`：默认六类效果、FACE 布局、局部信息面板、素材窗和逐句字幕的完整实现。
- `references/scene-design.md` / `motion-thinking.md`：成片语义分段与动效选型方法。
- `references/motion-patterns.md` / `motion-blueprints.md` / `motion-rules.md` / `motion-transitions.md`：GSAP 动效模式库。
- `references/visual-quality-baseline.md`：切片包装的质量底线。
- `references/layout-rules.md`：FACE、安全区、bbox 与字幕带防碰撞。
- `references/subtitle-spec.md`：逐句字幕、关键词高亮、防断词、时间线与校对。
- `references/design-guide.md` / `references/style-variants.md`：选风格两步法（文案+画面）、37 套色板与换肤方法；`references/styles/` 是 10 个可视化样张（subset）。
- `references/render-environment.md`：中文字体回退、自带字体、浏览器和 FFmpeg 环境。
- `references/material-fetch.md`：语义素材获取与局部素材窗接入。
- `references/frames/`：clean/hairline/polaroid 可选边框。
- `references/checklist.md`：渲染前与交付前检查。
- `references/extended-canvas.md`：用户指定扩展画布场景时按需加载的实现参考。

## 工作流

### 阶段 0 · 检查底片与环境

1. 用 `ffprobe` 记录每条输入的时长、宽、高、帧率、旋转信息和音轨。
2. 检查输入是否为最终底片；存在上游交付回执时核对 `DELIVERY_READY.json` 的 `status=ready`。
3. **上游门禁**：输入来自 `long-video-clipping` 的 `成片/` 时，只有用户已经明确确认底片、并在当前对话里要求开始包装，才进入后续阶段。用户尚未确认、或只说“先切了看看”时，列出待包装清单（序号、时长、观众收益）并停下，不自行开工，也不替用户默认全部都要包装。
4. 确认人物介绍所需信息：他是谁、所在公司与职位、可公开头衔或专业身份。任一项不清楚就先向用户确认；上游阶段已经提供过的资料直接沿用，不重复追问；以用户提供的资料为准，不根据长相、声音或画面文字猜测。
5. 确认宿主 ASR、node、浏览器和 FFmpeg 可用。渲染器自动嗅探系统浏览器与 FFmpeg；上游任务根目录存在 `environment.json` 时优先复用它记录的 ffmpeg，不重装。
6. 按路径规则建立工作目录并复制输入、GSAP 和字体。

### 阶段 1 · 从最终成片重新转录与分段

1. 对每条最终 MP4 调用宿主 ASR，得到 `transcript.json`：每句 `{id,text,start,end}`。时间码必须对应当前切片，不复用长视频源文件的绝对时间码。
2. 句级时间码即可满足字幕；保留词级结果可用于检查边界，但字幕不依赖逐字时间戳。
3. 从成片前/中/后各抽一帧，量头顶与下巴的归一化 y，记为 `FACE={top,bottom}`，取三帧外包。多人或演示画面同时记录必须保留的人物关系、课件和演示区域。
4. 按语义把句子归组为段落。每分钟 4–6 段是参考密度，短片按实际论证单元缩减；段落边界落在自然停顿处。
5. 给每段选择顶部 overlay、关键词悬浮组、局部信息面板或留白。让约 20% 时长保留原片 + 字幕的呼吸空间。

### 阶段 2 · 动效选型

逐段执行四步法：

1. 理解信息类型与层级：对比、列举、流程、累积、对话、数值、状态、概念或组合。
2. 找最能说明关系的视觉元素：inline SVG、CSS 图形、流程线、数据组件、界面 mockup 或素材窗。
3. 用构图表达概念：对比用对位，流程用连线，层级用堆叠，强调用大字与签名线。
4. 从模式库选入场与持续动效；冲击信息用 `back.out`/`elastic`，铺垫信息用 `sine.inOut`/`power2`。

把每个要点的入场时刻绑定到讲到该要点的 transcript 时间码。区域越大，承载的有效信息越多；不靠无关装饰凑数量。

### 阶段 3 · 字幕与动效分工

- 字幕承载完整、准确的原话；动效只承载提炼后的重点与结构。
- 每句字幕整句常驻，按语音开始 0.2–0.5 秒后淡入，在句尾淡出；相邻字幕不重叠。
- 字幕正文、底板和关键词使用当前风格的 `--c-subtitle-text`、`--c-subtitle-bg`、`--c-subtitle-kw`，不固定为白色，也不在换肤后保留上一风格的字色。
- 每句先选择 1 个核心概念、转折、数据或情绪词做静态高亮，必要时再加第 2 个；只有“对不对”等纯语气或极短承接句可以不高亮。
- 在 HTML 中实际写入 `<span class="kw">关键词</span>`；只定义 `.kw` CSS 而不包裹关键词不算完成。整条非语气字幕不得出现零高亮。
- 动效画面与字幕逐字查重；同一原句由字幕表达，动效换角度提炼，不重复铺满文字。

完整规范见 `references/subtitle-spec.md`。

### 阶段 4 · 选风格并写 HTML composition

1. 按「文案 + 画面两步法」选风格：先从 `references/style-variants.md` 各风格的「文案适用」列找候选，再抽底片前/中/后各一帧按「画面适配」筛掉不匹配的，选定后在 `scene-plan.json` 写一行 `{style, reason}`。把该风格的 `:root` 8 行整体复制进模板 A 区；B 区派生变量保持不动。**在 `#stage` 上设 `data-style="<风格名>"`**，模板自动套用该风格的字形/高亮/装饰写法（斜体、等宽、手写、马克笔、撞色块等），不只换色。批量系列默认沿用上一条的 `style` 字段。
2. 整文件复制 `references/composition-template.html` 到 `$WORK_DIR/.composition/index.html`，再替换文案、时间码、FACE、画幅与风格变量。保留模板 body 和脚本中的布局、字幕与动画机制。人物介绍卡填入已确认的姓名、公司职位与头衔，不替换成内容标签。
3. 使用中文字体回退链与自带英文字体：

```css
--sans:"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei","Inter",ui-sans-serif,system-ui,sans-serif;
```

中文标题、卡片与字幕使用黑体系；Inter 用于英文标签和数字，Caveat/Virgil 只用于少量英文装饰。字体文件从 `assets/fonts/` 复制到 composition 的 `fonts/`。渲染器在截图前等待 `document.fonts.ready`。
4. 保留 `#stage[data-composition-id]` 与 `window.__timelines` 注册键一致；保留 `#video-wrap` 锚定 tween。
5. 使用 `.card-host > .card > .root` 结构；card-host 直接包 root，root 高度 100%。
6. 显隐使用 `tl.set(visibility)`，进出只 tween opacity/transform；内部选择器使用纯 `#id` + `Q(id)` helper，确保 id 逐字一致。
7. 每段按内容安排 4–8 个有效元素分层错峰；每节拍使用 A 主元素 + B 子元素级联 + C 辅助元素，入场后再加克制的 D 持续微动。
8. 素材视频保留 `class="material-clip"` 和 `data-scene-start`，源文件放在 `.composition/vid/`。
9. 字幕 rail 放在 DOM 最后，保留 `data-track-index="10"` 与最顶层 CSS；每句一个 `.subtitle`，关键词只包 `.kw`。
10. 横屏源产竖屏时使用 `data-fit-mode="contain"`，让原画面完整居中，上下区域承载包装；不二次裁切已经合格的底片。

### 阶段 5 · 渲染前静态自查

1. 核对默认六类效果及实际选用段落；人物介绍卡的姓名、公司职位与头衔已由用户确认，局部面板不侵脸框、关键演示区或字幕带。
2. 核对所有 `data-start/data-duration` 与内部动画时间点均来自最终成片 transcript。
3. 逐句对照原话校订字幕；每句一行，非语气句实际包含 1–2 个 `.kw`，无逐字 span、无逐字时间驱动；检查 `.subtitle` 使用风格变量而非固定白色。
4. 检查字幕 rail 是 DOM 最后的可视元素，track-index 与 z-index 均为最顶层。
5. 检查字体文件、GSAP、素材路径和 composition 注册键；检查所有动画选择器都有真实目标。
6. 按 `references/checklist.md` 完成内容、布局、字体、节奏和技术检查。

### 阶段 6 · 渲染与交付验收

```bash
node "$SKILL_DIR/render.js" "$WORK_DIR/.composition" -o "$WORK_DIR/output.mp4" --fps 30
```

1. 直接保留完整控制台输出。出现 `[ANIM MISS]` 时按日志修选择器，门禁通过后再渲染。
2. 用 `ffprobe` 核对输出时长、尺寸、帧率和音轨，确认与输入底片一致；不运行 `--tighten`。
3. 用 FFmpeg `signalstats` 检查中段亮度，排除全黑合成。
4. 提取一张代表帧，核对人物/演示完整、字幕可读、关键词高亮正确、文字无裁边与重叠。批量任务每条各看一张代表帧。
5. 只交付最终 MP4；HTML、转录、字体副本、抽检图和日志作为内部中间件。除全黑、音轨截断、动画目标失效等技术故障外，不循环全量重渲染。

## 关键正面规范

| 场景 | 做法 |
|---|---|
| 上游已经精剪 | 只做包装，保留原剪辑决策与时间轴 |
| 上游底片未确认 | 先列清单等用户确认，不自行开始包装 |
| 上游环境已就绪 | 复用 `environment.json` / `HEYCLAW_FFMPEG`，不重装 FFmpeg |
| 产物落点 | 写进上游任务根目录的 `动效剪辑/`，不另建平级根目录 |
| 精剪后时间码改变 | 对最终 MP4 重新 ASR，逐句生成新时间码 |
| 人物身份不完整 | 先询问姓名、公司职位和可公开头衔，确认后只写真实人物介绍 |
| 多人或演示内容 | 同时保护发言人、课件、演示和关系区域 |
| 信息结构复杂 | 使用局部流程、对比、UI 或素材面板，跟随讲述逐项出现 |
| 单纯强调词语 | 交给字幕的静态关键词高亮 |
| 字幕较长 | 先在自然语义边界拆句，再按 48/44px 调整 |
| 字体跨平台 | 中文系统回退链 + 自带英文字体 + 渲染前等待字体就绪 |
| 素材接入 | 主题匹配、局部窗口 contain、保留逐帧同步契约 |
| 批量切片 | 独立转录与验收；共享风格，不共享时间码 |
| 音频合成 | 直接映射原片音轨，不抽音频后另做紧凑化 |
| 模板使用 | 整文件复制后替换，不抽 CSS 从零重写骨架 |
