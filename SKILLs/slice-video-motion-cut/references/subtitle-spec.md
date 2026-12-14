# 逐句字幕轨规范（subtitle-spec）

字幕采用整句常驻、每句默认 1–2 个关键词静态高亮的方式。字幕负责准确还原切片原话，动效负责提炼结构，两者不重复堆字。保留整句淡入淡出、单行防断词与 DOM 最顶层方法，配色跟随当前动效风格。

## 一、字幕来源与分段

1. 对最终切片 MP4 重新转录，每句记录 `{id,text,start,end}`。
2. 一条字幕对应一个完整句子或自然语义短语；多人对话在说话人变化或完整问答边界处分段。
3. 保留实际说出的内容，不改写为更通顺但不同的句子，不省略列举项，不合并不同说话人的原话。
4. 超过一行的长句先在逗号、句号或自然停顿处拆成两条；拆点必须保证每条约 18–20 个汉字以内且意思完整。

## 二、时间线与语音节奏

- 字幕在对应语音开始 0.2–0.5 秒后淡入，让人声先起。
- 字幕保持到该句语音结束，再在 0.25–0.3 秒内淡出。
- 前句完成淡出后，后句再淡入；相邻字幕不重叠。
- 时间码直接取最终成片 ASR 的句级 `start/end`，不按字数估算时长，不沿用长视频源文件时间码。

```javascript
const s = start + 0.25;
tl.set('#sub-01', { visibility: 'visible' }, s);
tl.fromTo('#sub-01', { opacity: 0, y: 10 },
  { opacity: 1, y: 0, duration: 0.3, ease: 'power1.out' }, s);
tl.to('#sub-01', { opacity: 0, y: -6, duration: 0.25, ease: 'power1.in' }, end - 0.25);
tl.set('#sub-01', { visibility: 'hidden' }, end);
```

极短句缩短淡入时长，保证正文仍有清晰驻留时间。

## 三、跟随动效风格的配色

字幕与所选 Style 共用色彩体系。模板的 B 区派生以下变量，切换 A 区风格后自动一起换色：

```css
--c-subtitle-text: var(--c-text);
--c-subtitle-kw: var(--c-primary);
--c-subtitle-bg: color-mix(in srgb, var(--c-bg-card) 92%, transparent);
```

```css
.subtitle {
  position: absolute; inset: 18px 0;
  display: flex; align-items: center; justify-content: center;
  text-align: center; white-space: nowrap;
  font: 700 48px/1.4 var(--sans);
  color: var(--c-subtitle-text);
  background: var(--c-subtitle-bg);
  border: 1px solid var(--c-line);
  border-radius: 22px;
  backdrop-filter: blur(8px);
  letter-spacing: .02em; padding: 0 4%;
  opacity: 0; visibility: hidden;
}
.subtitle.long { font-size: 44px; }
.subtitle.xlong { font-size: 40px; }
.subtitle .kw { color: var(--c-subtitle-kw); font-weight: 800; }
```

- 正文使用当前风格的 `--c-text`，关键词使用 `--c-primary`，底板使用 `--c-bg-card`，不再把正文硬编码为 `#fff`。
- 浅色风格形成浅底深字，深色风格形成深底浅字；半透明底板保证文字在复杂视频背景上可读。
- 不保留固定白字、固定深色阴影或上一风格的关键词色。自定义品牌色时同步检查这三个派生变量。
- 字幕带位于脸下安全区，底板只服务于可读性，不增加第二套配色。

## 四、每句落实关键词静态高亮

每句先选择 1 个关键词，用 `.kw` 包裹；信息密度较高时再加第 2 个。整句显示期间颜色保持不变。

```html
<div class="subtitle" id="sub-01">技术好 <span class="kw">并不等于</span> 患者觉得你好</div>
```

优先选择核心概念、转折、数据与情绪词。只有“对不对”“对吧”“好”等纯语气或极短承接句可以不高亮；其他句子不能省略。

**CSS 只定义高亮样式，HTML 中实际写入 `.kw` 才会出现高亮。**生成后逐句检查：所有非语气 `.subtitle` 内都有 1–2 个非空 `.kw`，整条视频不得出现“样式已定义但所有字幕都没有关键词”的情况。

## 五、字号、防断词与位置

- 默认 48px；约 18–20 字用 44px；只在极长且无法继续拆句时用 40px。
- 容器宽约 84%，字幕保持单行，避免词语被折行拆开。
- 字幕位置由 FACE 推导：`top=clamp(下巴+5%H,72%H,78%H)`；信箱构图时落在下方安全区。
- 代表帧中同时检查正文、关键词和底板的对比度；关键词必须与正文肉眼可区分，不能被背景色吞没。

## 六、DOM 与层级

字幕 rail 必须是 DOM 中最后的可视元素，并同时使用最顶层 z-index：

```html
<div class="card-host clip" id="subtitle-track" data-card-id="subtitles"
     data-track-index="10" style="visibility:hidden;opacity:0;">
  <!-- 全部 .subtitle -->
</div>
<script src="vendor/gsap.min.js"></script>
```

```css
.card-host[data-track-index="10"] { z-index: 50; }
```

DOM 顺序与 z-index 双重保障字幕始终可读。字幕内部各句按时间线显隐，rail 本身在全片保持可用。

## 七、校对与验收

1. 逐句并排比对字幕与最终成片 transcript。
2. 对含专有名词、数字、否定词和接缝处的句子回听原声，按实际语音修正。
3. 检查句首句尾没有残词，问句与答句归属正确。
4. 检查所有字幕一行放下，每句实际具有 1–2 个关键词高亮；纯语气句除外。
5. 检查正文色、底板色和关键词色均来自当前 Style，换肤后无硬编码旧色。
6. 检查时间线：人声先起、字幕跟上、句尾退出、相邻段不重叠。
7. 抽取至少一张含关键词的字幕代表帧，确认高亮真实出现在成片中，而不只是 CSS 或设计稿里。

## 八、字幕与动效的分工

- 字幕：完整原话 + 风格化配色 + 每句少量静态关键词高亮。
- 动效：提炼后的重点、流程、对比、关系、数据组件与素材证据。
- 同一句原话只交给字幕；动效使用更短的提炼文字或视觉关系，避免双份阅读负担。
