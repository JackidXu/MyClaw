# V6 参考驱动视觉与布局指南

## 一次建立身份，多段改变信息结构

每个项目先完整分析参考视频并填写主题，再为语义段选择版式。不要从 V2 的 Style/Frame 库抽一套替换，也不要把 V6 的示例测量值当通用色板。视觉来源是当前参考视频，布局是 V6 的竖屏杂志式信息体系。

## 提取与映射

1. 在全片联系表中选取开场、圆形真人信息态、大人物窗、双对象比较、媒体/工具、选择、总结与字幕/轨道状态，不只分析片头。
2. 提取角色：舞台底色、可选纹理/渐变、表面、正文、次级文字、主强调、对照强调、功能色、细线、阴影、字幕底/字、轨道线/进度/当前位置。
3. 判断字体角色：主标题、正文、栏目/斜体签名、英文/数字/代码。无法从视频确定字体名称时，用视觉相近的本地合法字体并标注近似匹配。
4. 测量几何：页边距、顶栏高度、圆形真人中心/直径、主标题基线、大人物窗位置/尺寸/圆角、信息舞台、字幕带、轨道位置与分段刻度。
5. 记录贴纸体系：底色、字色、旋转范围、边框、虚线、阴影、箭头/下划线/星号的形态；只有参考片存在时才使用。
6. 填入完整 `:root`，不得留空或用固定色值回退。局部媒体自身颜色属于内容，不扩散为新主题。

## 必备变量

```css
:root {
  /* 颜色、材质与字体全部来自当前参考片 */
  --c-bg:; --c-surface:; --c-surface-soft:;
  --c-text:; --c-text-dim:; --c-primary:; --c-accent:;
  --c-line:; --c-shadow:; --c-glow:; --c-code:; --c-code-text:;
  --c-info:; --c-progress:; --c-success:; --c-warning:; --c-danger:;
  --c-info-soft:; --c-progress-soft:; --c-success-soft:; --c-warning-soft:; --c-danger-soft:;
  --c-subtitle-bg:; --c-subtitle-text:; --c-on-accent:;
  --c-track:; --c-track-progress:; --c-track-label:;
  --sticker-rotation:; --stage-texture:;
  --font-title:; --font-body:; --font-mono:; --font-signature:;
  /* 1080×1920 基准几何；单位 px，从参考比例换算 */
  --page-gutter:; --top-y:; --title-y:;
  --person-x:; --person-y:; --person-w:; --person-h:; --person-radius:; --person-object-x:; --person-object-y:;
  --portrait-x:; --portrait-y:; --portrait-w:; --portrait-h:; --portrait-radius:; --portrait-object-x:; --portrait-object-y:;
  --portrait-title-y:; --portrait-title-h:;
  --info-x:; --info-y:; --info-w:; --info-h:;
  --title-size:; --title-leading:; --meta-size:; --body-size:; --display-size:;
  --subtitle-size:; --subtitle-leading:; --panel-radius:;
  --subtitle-x:; --subtitle-y:; --subtitle-w:; --subtitle-h:;
  --track-x:; --track-y:; --track-w:; --track-h:;
}
```

`--stage-texture` 可为 `none` 或从参考片生成的合法本地纹理/渐变值，不能填色值冒名顶替。人物裁切两个窗分别定义水平/垂直焦点，避免大窗与小圆窗共享焦点后裁脸。

## 竖屏布局原则

- 以 1080×1920 输出，其他竖屏比例等比适配。非竖屏输入需要用户同意重构图，不可拉伸。
- 标题、章节、信息主舞台共享左缘和网格。信息密集时真人缩小为右上圆形锚点，标题不得进入该区域。
- 大人物窗与信息舞台使用同一个中部区域，不同时抢占。真人态的标题/总结使用 `--portrait-title-y/h`，位于人物窗上方，不与人物或字幕重叠。真人态可搭配少量贴纸或对照短句，不把它包成 V2 的居中浮卡。
- 字幕在独立带内，轨道位于更底部。字幕、轨道和主内容间保留参考片的间距，任何媒体/标签不得压住字幕。
- 采用多层排版不等于堆满大卡。允许文字、图形、贴纸与素材直接落在舞台，留白是版式的一部分。
- 纹理、圆角、阴影、边框、旋转、线宽与字距都服从参考片，不默认恢复 V2 的四角 HUD 或全屏暗化。

## 动效与字体

- A+B+C+D 的丰度不变，但辅助运动服务内容：问题→证据、输入→输出、当前步骤→完成、选择条件→建议、两角色→组合。
- 标题不必变封面巨字，也不必占据开场整屏。参考片第 0 秒已有栏目、真人与字幕，不能创建空白开场。
- 每片只建立一套字体角色。标题、正文、签名/栏目与代码有明确分工；不能逐面板随机换字体。
- 若字体获准随技能分发，放入 `assets/fonts/` 并用 `@font-face`；否则使用本地合法字体，不依赖联网字体。
