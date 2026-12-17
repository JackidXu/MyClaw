# 窗口版竖屏组件与装配规范

## 目录职责

- `composition-template.html`：1080×1920 画布、主题变量、双形态真人、顶栏、字幕、章节轨道与组件结构。
- `animation-runtime.js`：V5 原有组件动画 + 窗口版组件 API、真人双形态和进度推进。
- `render.js`：逐帧同步 `bg-video`、`portrait-video` 和素材视频，原声直接映射。
- `theme-extraction.md`：将全片分析转换成 CSS 变量。

## 装配顺序

1. 复制模板到 `public/index.html`，复制 GSAP/runtime 到 `public/vendor/`。
2. 填满主题变量，禁止保留空值、添加固定色值回退。
3. 将 stage 和两个真人 video 的 `data-duration` 改为原片时长；画布为 1080×1920。
4. 配置 `introDuration`（默认 3.4、范围 3–4 秒），先调用 `v6Presenter(tl,D,{initial:'portrait',introDuration})`，再保留 `intro` 开场组件并调用 `v6Opening(tl,introDuration)`。默认开场只能是大人物窗，不得改成圆形人物＋信息卡。`hook` 和其他主信息场景从 `introDuration` 之后开始，不得从第 0 秒替代 `intro`。
5. 删除未用 `*-demo` 组件。将保留组件的 id、时间、标签、内容和素材改为项目真实值。
6. 所有内部 id 唯一，Q(id) 查询不能跨面板冲突。保留 `card-host > card > root` 高度链。
7. 使用 `window.v6Motion` 编排组件，调用时使用真实时间，不保留示例时间。
8. 字幕单独生成，删除示例文本和 rails。章节轨道依据语义边界配置，进度用 `v6Progress(tl,D)`。
9. 默认调用 `window.v6Presenter(tl,D,{initial:'portrait',introDuration})`；只有用户明确改变开场形态时才可例外。开场结束后，真人态与信息态再按内容安排。
10. 注册唯一 `window.__timelines['talking-head-motion-cut-window']`。

## 组件 API

```js
const s=8.2, d=5.6;
window.v6Motion.hook(tl,'question-demo',s,d);
window.v6Motion.compare(tl,'comparison-demo',s,d);
window.v6Motion.badges(tl,'badges-demo',s,d);
window.v6Motion.gallery(tl,'gallery-demo',s,d);
window.v6Motion.warning(tl,'warning-demo',s,d);
window.v6Motion.tools(tl,'tools-demo',s,d);
window.v6Motion.flow(tl,'flow-demo',s,d);
window.v6Motion.choice(tl,'choice-demo',s,d);
window.v6Motion.combine(tl,'combine-demo',s,d);
window.v6Motion.summary(tl,'summary-demo',s,d);
window.v6Motion.steps(tl,'steps-demo',s,d);
window.v6Motion.code(tl,'code-demo',s,d);
window.v6Motion.interface(tl,'interface-demo',s,d);
```

API 是编排起点，不是完成标准。组件数量、行列、节点、文案、状态切换均由内容决定。可通过 `motion-blueprints.md` 和 `motion-rules.md` 扩展，不受示例限制。

每个组件在进场后还需按口播推进主状态，例如比较对象交换焦点、步骤当前→完成、输入沿路径到输出、风险由提示变确认、组合双方汇合。不能让持续漂浮代替状态变化。

## 真人双形态

```js
window.v6Presenter(tl,D,{initial:'portrait',introDuration});
window.v6Mode(introDuration,.35,'pip'); // 开场结束后：右上圆形真人 + 信息舞台
window.v6Mode(12.8,.4,'portrait'); // 中部大人物窗
```

- `#portrait-video` 服务大人物窗；`#bg-video` 服务右上圆形真人。两者同源、同步、等比 cover，各有独立裁切焦点。
- `data-presenter-mode="portrait"` 时隐藏信息态舞台与圆形真人；`"pip"` 时隐藏大人物窗。字幕与轨道不随模式消失。
- 默认开场期间必须保持大人物窗；首次人物形态切换最早从 `introDuration` 开始，不能在独立开场中途切走，也不能提前开始、到开场后才完成。
- `v6Presenter` 总是对 `#video-wrap` 创建 tween，确保 render.js 进入全 DOM 模式。模式切换通过 opacity/scale 和 dataset 完成，不使用 `play()`。
- 模板不包含 V5 的 `#fullscreen-video` 和横屏全屏真人。用户明确要求全屏竖屏真人时可扩展第三个同源层，不能拉伸右上圆窗。

## 字幕与章节轨道

```js
window.v6Progress(tl,D); // 指示器从左到右，实际样式来自变量
```

轨道按章节数组放置短标签和分隔点，CSS 网格宽度可以按内容分配。当前位置按原片绝对时间推进，不随单张卡片重启。字幕 track-index=10，轨道层级更低且处于字幕带下方。

## 时间与 seek 安全

- 一条 paused GSAP timeline 控制全部视觉状态；`data-start` 和 `data-duration` 是场景绝对时间。
- `tl.set` 管理 visibility，tween 只用 opacity、transform、clipPath、SVG 描边等可恢复属性。
- 循环是 timeline 的一部分；禁止 `setInterval`、真实时间计时器和依赖实时播放的动画。
- SVG 描边用 `pathLength="1"`、`stroke-dasharray:1`、`stroke-dashoffset`，不依赖付费插件。
- 素材视频使用 `data-scene-start` 做场景相对 seek，必须有真实本地 src。

## 真实性与可识别性

- 业务文字、代码、界面状态、工具标识必须与口播一致，不编造结果。
- 禁止灰线/灰块占位；复杂对象优先用户真实素材。没有素材时 L3 精细 SVG 要画出关键结构并注明示意风格。
- 工具节点有专属形状、名称和职责；并列对象有区分度。对比对象不是同一张卡换名。
- 贴纸、星号、虚线和箭头只强调关系，不掩盖信息。装饰级微动小于主状态变化。
- 外部素材先下载到本地并记录来源，缺文件必须在渲染前报告。
