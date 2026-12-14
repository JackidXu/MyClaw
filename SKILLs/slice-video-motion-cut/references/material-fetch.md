# 素材获取与局部素材窗接入

素材用于补充证据、场景或操作语境。优先使用用户提供的真实素材；需要外部素材时，按本段切片语义实际搜索并下载，不使用无关演示片。

## 一、免费渠道

| 渠道 | 内容 | 获取方式 |
|---|---|---|
| Pexels | 视频 + 图片 | API 搜索后取下载直链 |
| Pixabay | 视频 + 图片 | API 搜索后取下载直链 |
| Coverr | 视频 | 结果页视频直链 |
| Mixkit | 视频 | 分类或结果页视频直链 |
| Unsplash | 图片 | API 或照片下载直链 |

先提炼中英双语关键词，再执行搜索并核对素材内容、许可、清晰度和时长。原片已经讲清楚或情绪表达更重要时，保留留白即可。

## 二、下载与压缩

素材放入当前任务的 `.composition/vid/`，不写入技能目录。视频去掉音轨，时长覆盖展示段，并转为密集关键帧以便渲染器逐帧 seek：

```bash
ffmpeg -y -i raw.mp4 -ss 0 -t <展示段时长+1> \
  -vf "scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2:black,fps=30" \
  -an -fps_mode cfr -g 1 -x264-params keyint=1:scenecut=0 \
  -preset medium -crf 20 .composition/vid/<主题名>.mp4
```

素材窗使用 contain，保留完整比例。竖向素材也可按窗口实际比例转码，避免拉伸。

## 三、接入 composition

```html
<div class="mat-wrap" id="p2-mat">
  <video class="material-clip" id="p2-video"
         data-scene-start="38"
         src="vid/<主题名>.mp4"
         muted loop playsinline preload="auto"></video>
  <div class="mat-chip tl" id="p2-tag">真实素材标签</div>
</div>
```

- `data-scene-start` 等于该素材段在最终切片中的起点秒。
- 保留 `class="material-clip"`，渲染器据此逐帧同步。
- 标签、来源、结论短句必须对应真实素材与原片语义。
- 素材只出现在局部窗口，不覆盖人物五官、关键演示和字幕带。

## 四、降级顺序

1. 用户提供的真实视频或图片。
2. 主题匹配的免费实拍视频。
3. 主题匹配的真实照片，加轻微 Ken Burns 动效。
4. 以上都不可用时，回到原片 + 信息图形；只有用户明确需要时才考虑生成图片并作说明。

素材不是每条切片的数量指标。没有合适素材时，用语义图形或留白完成表达。
