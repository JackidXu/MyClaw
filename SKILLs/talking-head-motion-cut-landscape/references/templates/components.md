# 口播动效剪辑横屏版 · 横屏组件与装配规范

## 目录职责

- `composition-template.html`：画布、主题变量、完整 CSS 零件、组件 HTML 示例、字幕与装配入口。
- `animation-runtime.js`：组件 A+B+C+D 动画和真人双栏/全屏控制。复制到 `public/vendor/animation-runtime.js`，不得省略。
- `render.js`：逐帧同步 `bg-video`、`fullscreen-video` 和素材视频，原声直接映射到输出。
- `theme-extraction.md`：将参考视频分析转成 CSS 变量。

## 装配顺序

1. 复制模板到 `public/index.html`，复制 GSAP 和 runtime 到 `public/vendor/`。
2. 根据参考片填满主题变量，禁止保留空值、添加固定色值回退。
3. 将 stage 与原片两个 video 的 `data-duration` 改为原片时长；画幅为 1920×1080。
4. 删除所有不用的 `*-demo` 组件。选择需要的组件后，将 `data-card-id` 改为项目唯一语义 id，将 `data-start`/`data-duration` 改为实际时间段。
5. 所有内部 id 同步改为唯一语义 id；Q(id) 查询不能跨面板冲突。保留 `card-host > card > root` 高度链。
6. 用 `window.landscapeMotion` 中的组件 API 编排；调用时使用真实时间，不保留 0/4 秒示例。
7. 字幕单独生成，删除示例 `r1/r2` 和示例文本。标题与字幕时间来自 transcript。
8. 注册唯一 `window.__timelines['talking-head-motion-cut-landscape']`。

## 组件 API

```js
const s = 12.4;
const d = 6.2;
window.landscapeMotion.steps(tl, 'research-steps', s, d);
window.landscapeMotion.code(tl, 'command-demo', 21.0, 7.4);
window.landscapeMotion.transform(tl, 'before-after', 30.0, 6.0);
window.landscapeMotion.focus(tl, 'core-idea', 38.0, 4.2);
window.landscapeMotion.compare(tl, 'option-comparison', 44.0, 8.0);
window.landscapeMotion.interface(tl, 'product-workspace', 54.0, 9.0);
```

模板自带的 `flow()` 与 `media()` 保留 V2 的进场、子级联、辅助元素和持续运动。其他复杂语义可从 `motion-blueprints.md`、`motion-rules.md` 选择或创造，不被上述组件限制。

组件 API 是编排起点，不是完成标准。先阅读 `../motion-direction.md`，为每段写出主状态/构图变化：步骤随口播切换当前/完成/禁用，流程改变节点与连线，通知改变发送/送达状态。不要把每段放进相同大卡，也不要把漂浮当持续动效。

除主色外填充 `--c-info/progress/success/warning/danger` 与对应 `--c-*-soft`，分别表达当前信息、进行中、成功、提醒和限制。颜色由参考风格推导，按语义使用，不为丰富随机分配。

## 真人与全屏

模板包含同源的两个真人层：

- `#bg-video` 在右侧 `.video-wrapper` 内，以 `object-fit:cover` 和 `--person-object-x` 保持比例裁切。
- `#fullscreen-video` 在全屏层，保持横屏原始比例；不能拉伸右侧窗充当全屏。
- `window.landscapePresenter(tl, D)` 总是调用；runtime 让 renderer 检测真人动画并进入全 DOM 渲染。
- `window.landscapeFullscreen(start, transition, 'fullscreen')` 交叉淡化到全屏；`'split'` 返回双栏。建议 transition 为 0.3–0.6 秒。
- 模式切换自动通过 `data-presenter-mode` 隐藏信息舞台、调整字幕位置；全屏标题/总结卡需要自行添加并绑定对应时间。
- 两个真人层同步 seek 同一个绝对时间，不使用 `play()` 作为渲染时序，避免离线渲染音画漂移。

```js
window.landscapePresenter(tl, D);
window.landscapeFullscreen(0, 0.4, 'fullscreen');
window.landscapeFullscreen(4.2, 0.5, 'split');
window.landscapeFullscreen(88.0, 0.5, 'fullscreen');
```

不要把示例时间直接用于新项目；全屏切换必须匹配口播语义。

## 时间与 seek 安全

- 只用一条 paused GSAP timeline 控制全部视觉状态。
- `data-start` 是场景绝对时间，`data-duration` 是持续时间；结束时不依赖 DOM 事件。
- `tl.set` 管理 visibility，tween 只使用 opacity、transform、clipPath、SVG 描边等可恢复属性。
- 循环使用有限或 timeline 内置 `repeat:-1`，禁止 `setInterval`、真实时间计时器和无法 seek 的 `play()`。
- SVG 描边使用 `pathLength="1"`、`stroke-dasharray:1`、`stroke-dashoffset`，不依赖付费 DrawSVG 插件。
- 字幕的 CSS 位置来自 `--subtitle-*`，全屏使用 `--subtitle-fullscreen-*`；无需 tween `display` 或字幕 left/top。

## 代码/界面真实性与元素可识别性

- 代码、命令、状态、界面字段必须和口播一致。抽象解释可使用图形，但不要编造并不存在的功能结果。
- 复杂界面优先用户真实录屏/截图；HTML 重构图必须内容准确，不能为了动画制造假 UI。
- **禁止灰线占位**：`mini-line`、skeleton bar、灰色块只能出现在开发过程，绝不出现在成片。屏幕内每个字段都必须是真实可读的业务内容。
- **设备端画法**：手机/小程序 = 竖长圆角机身 + 状态栏 + 列表内容 + 底部主按钮；电脑/网页 = 横宽窗口 + 顶部栏 + 侧导航 + 主工作区。并排设备端的外形比例必须明显不同，各自屏幕内容体现该端分工。
- **工具节点画法**：SVG/CSS 象形图标（专属形状 + 识别色）+ 工具名 + 职责。多个工具并排时图标形状与颜色必须可区分，参考样板视频的工具链节点。
- **关键词 chip**：并列的不同概念用不同概念色（--concept-*）区分，可用 `+`/`→` 表达关系；参考样板视频的彩色关键词组。
- 外部图片与视频先下载到本地；文件不存在必须在渲染前报告。
- 任何业务文字都不是可复用风格变量，示例必须全部替换。
