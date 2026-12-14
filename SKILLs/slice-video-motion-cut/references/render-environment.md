# 渲染环境与字体

## 系统依赖

| 依赖 | 用途 |
|---|---|
| node ≥16 | 运行 render.js |
| Chrome / Edge / Chromium | Puppeteer 逐帧截图 |
| FFmpeg / FFprobe | 视频检查与合成 |
| 宿主 ASR | 最终切片句级转录 |

render.js 自动探测常见浏览器与 FFmpeg 路径。可用 `PUPPETEER_EXECUTABLE_PATH` 指定浏览器，用 `NODE_PATH` 指定 Puppeteer 依赖路径。

FFmpeg 探测顺序（`resolveFfmpegBin`）：

1. 环境变量 `HEYCLAW_FFMPEG`，兼容 `FFMPEG_BIN` / `FFMPEG`；
2. 从 composition 目录向上最多 6 层，查找上游 `environment.json` 的 `ffmpeg` 字段；
3. 系统 PATH 中的 `ffmpeg`；
4. HeyClaw 内置 `ffmpeg-tool/assets`。

第 1、2 条用于衔接 `long-video-clipping`：上游 `setup_env.py` 会写 `environment.json` 和 `environment.sh`（含 `HEYCLAW_FFMPEG`），下游直接复用，不必另装。宿主每次命令不继承上一条命令的环境变量，需要走环境变量时在同一条命令内 inline 传入：

```bash
HEYCLAW_FFMPEG="$HEYCLAW_FFMPEG" node "$SKILL_DIR/render.js" "$WORK_DIR/.composition" -o "$WORK_DIR/output.mp4" --fps 30
```

## 字体策略

技能 `assets/fonts/` 自带英文与装饰字体；中文通过宿主系统字体回退链渲染：

```css
--sans:"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei","Inter",ui-sans-serif,system-ui,sans-serif;
```

| 字体 | 文件 | 用途 |
|---|---|---|
| 苹方 / Noto Sans CJK / 微软雅黑 | 系统字体 | 中文标题、面板、介绍卡、字幕 |
| Inter | Inter-400/700-latin.woff2 | 英文标签、数字、代码片段 |
| Caveat | Caveat-400/700-latin.woff2 | 少量英文手写装饰 |
| Virgil | Virgil.woff2 | 英文草图或白板标注 |

准备 composition 时复制字体：

```bash
mkdir -p "$WORK_DIR/.composition/fonts"
cp "$SKILL_DIR/assets/fonts/"*.woff2 "$WORK_DIR/.composition/fonts/"
```

模板使用相对路径 `fonts/<字体文件>` 声明 `@font-face`。render.js 在截图前执行：

```javascript
await page.evaluate(async () => {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
});
```

这样自带字体完成加载后才进入逐帧截图；系统中文由浏览器直接调用。

## 中文系统要求

- macOS：自带 PingFang SC。
- Windows：自带 Microsoft YaHei。
- Debian/Ubuntu：确认安装 `fonts-noto-cjk` 或等效中文字体。
- Linux 容器：渲染前实际检查中文字形，出现方框字时先补齐字体。

## 常用命令

```bash
node "$SKILL_DIR/render.js" "$WORK_DIR/.composition" -o "$WORK_DIR/output.mp4" --fps 30
```

macOS 指定系统 Chrome：

```bash
PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
node "$SKILL_DIR/render.js" "$WORK_DIR/.composition" -o "$WORK_DIR/output.mp4" --fps 30
```

## 常见问题

| 现象 | 处理 |
|---|---|
| 中文方框字 | 补装中文字体并确认回退链 |
| 英文字体未生效 | 检查字体副本和 @font-face 相对路径，保留 fonts.ready 等待 |
| 浏览器找不到 | 设置 PUPPETEER_EXECUTABLE_PATH |
| FFmpeg 找不到 | 安装 FFmpeg 或放入宿主约定的工具目录 |
| 字幕被其他层覆盖 | 把字幕 rail 移到 DOM 最后的可视元素，并恢复最顶层 z-index |
| 动画一次性出现 | 按 ANIM MISS 日志修正选择器 |
| 素材卡顿 | 转密集关键帧并保留 data-scene-start |
| 音轨变短 | 保留渲染器直接映射原音轨的合成路径，不做紧凑化 |
