# 窗口版竖屏独立开场硬规范

## 必须保留 3–4 秒

窗口版的每条成片必须有独立开场。默认唯一开场为**中部大圆角人物窗＋顶部主题/提问＋少量议题信息**，不继承 V5 的横屏全屏真人或左右双栏。参考模板用于提取风格、字体、配色和排版，不得据此改成信息态开场。

- 开场持续 **3–4 秒**，参考默认 `introDuration = 3.4` 秒。
- 第 0 秒就出现开场主题/提问、真人和正常字幕，不先显示空白或黑场。
- 开场不得被省略、缩成一闪而过的转场，或被第一张信息卡提前覆盖。
- 只有用户明确要求取消、改变开场时长或改变开场人物形态时才可例外；未明确提出的，一律使用大人物窗。
- 原片极短、不足以容纳完整开场与后续内容时，先说明限制并由用户确认，不擅自裁掉原声。

## 竖屏开场内容

- 主题标题或提问关键词独立提炼，不照抄第一句口播；完整句子交给字幕。
- 开场显示中部大圆角人物及少量主题/提问信息。**禁止把右上圆形人物＋中部信息卡当作默认独立开场。**
- `intro` 是唯一从第 0 秒开始的主信息组件；不得用 `hook` 或其他信息组件替代 `intro`，也不得让 `hook` 与 `intro` 在第 0 秒同时承担开场。
- 议程、提问细化和短标签可在 `intro` 内按口播逐项展开，但不得加入普通主信息卡，也不得在开场中途切换为圆形人物。
- 开场的标题/关键词必须保持可读至开场结束，不能在入场动画后立即消失。
- 风格、字体、配色、人物窗、贴纸和几何仍从当前参考片提取，不设置固定主题。
- 不调用 `v5Fullscreen`，不创建横屏 `#fullscreen-video`。

## 时间轴硬门禁

```js
const introDuration = Math.min(4, Math.max(3, D * 0.25));
// 调用顺序固定：先建立大人物窗，再创建开场。
window.v6Presenter(tl, D, {initial:'portrait', introDuration});
window.v6Opening(tl, introDuration);
// 首个后续信息场景只能从 introDuration 开始；在此之前禁止 v6Mode 切换。
```

- 使用 `data-card-id="intro"`、`data-start="0"`、`data-duration=introDuration` 的独立开场组件。
- 必须调用 `v6Opening(tl, introDuration)`；该函数校验时长范围并安排开场显隐。
- 开场的所有内部动画只能在 `[0, introDuration]` 内发生，主标题/提问保持到 `introDuration`。
- 非开场的媒体、步骤、代码、对比、流程、工具、选择、组合和总结等主信息场景，`data-start >= introDuration`。
- 首个后续信息场景可以从 `introDuration` 开始短暂交叉过渡，但不能在开场结束前覆盖主题/提问。
- 字幕、章节轨道和原声按真实时间从第 0 秒运行，不因独立开场而延后。
- 真人双形态由 `v6Presenter(tl,D,{initial:'portrait',introDuration})` 与 `v6Mode()` 控制。默认开场必须全程保持大人物窗，任何人物形态切换不得早于 `introDuration`。
- `v6Presenter` 不接受省略 `introDuration`，也不接受默认开场的 `initial:'pip'`。`v6Mode` 会拒绝所有早于 `introDuration` 开始的切换。

## 渲染前检查

1. `introDuration` 为 3–4 秒，stage 总时长大于该值。
2. 存在 `intro` 组件，start=0、duration=introDuration，含真实主题/提问和真人。
3. `v6Opening(tl, introDuration)` 已调用，`v6Presenter` 配置为 `initial:'portrait'`，stage 也是 `portrait`；渲染器在开始逐帧输出前验收通过，不把错误留到成片后返工。
4. 所有非开场主信息场景的 start 均不早于 `introDuration`。
5. 开场标题/关键词在开场结束前持续可读，没有被透明化或隐藏。
6. 圆形人物与大人物窗不同时可见，字幕/轨道不被覆盖。
7. 随机 seek 到 0、开场中段、开场结束前后，能正确还原开场和后续状态。

## 渲染后检查

至少检查首帧、开场中段、`introDuration - 0.2s`、`introDuration + 0.2s` 四个状态。确认开场完整显示 3–4 秒、主题/提问与真人清楚可见、没有提前切入普通信息卡，再检查其余段落。
