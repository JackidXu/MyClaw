# 视觉设计指南（选风格与字体）

视觉分三层：身份层、节奏层、点缀层。身份层每条或每个系列只选一次；节奏层按每段语义变化；点缀层稀疏使用。

## 一、选择步骤（文案 + 画面两步法）

本技能内置 37 种视觉风格，色板全部收录在 `references/style-variants.md`。选风格分两步，缺一不可：

1. **看文案**：从 `style-variants.md` 各风格的「文案适用」列找到候选（通常 1-3 个）。核心 8 种覆盖 80% 场景，先从核心层找；不匹配再查调性层、场景层。
2. **看画面**：抽底片前/中/后各一帧，判断整体亮度和色调，从候选里筛掉「画面适配」不匹配的，剩下第一个即选定。若全部被筛掉，回到第一步换候选层。
3. **写理由**：在 `scene-plan.json` 里写一行 `{style, reason}`，说明文案为什么选它、画面为什么匹配，便于同系列沿用与排查漂移。
4. 需要边框时选择 clean / hairline / polaroid，默认 clean。
5. 把 `style-variants.md` 中该风格的 `:root` 8 行整体复制进 composition 模板 A 区；B 区派生变量保持不动。
6. 使用统一的字体栈与字号层级，再按语义安排局部动效。

每片只选一种主风格贯穿全片，不逐段换皮。批量系列默认沿用同一视觉身份（读上条的 `scene-plan.json` 的 `style` 字段）。

## 二、画面亮度速查表

抽帧后按底片整体亮度定位风格家族，再用文案候选做二次筛选：

| 底片亮度 | 推荐风格（按文案匹配后从中选） | 避开 |
|---|---|---|
| 亮（luma>150 白墙/亮室/白天） | neutral / ink / brush / inkwater / papercut / popup / dossier / ransom | editorial深底 / cream深底 / neon深底 |
| 中亮（120-150） | chalkboard / anchor / editorial / keynote / documentary | 纯黑底 laser / transit |
| 中暗（100-120） | editorial / keynote / neon / bold / loud / velocity / chrome / glitch | 浅纸底 ink / papercut |
| 暗（luma<100 夜景/暗室/演出） | cream / aurora / biolume / laser / arcade / transit / neon / stardust / lastpage / neonsign | 浅纸底全部 |

补充判据：
- 暖光人像 → 避开冷色深底（neon / terminal / thunder / hologram），选 cream / brush / editorial / anchor。
- 冷调/科技画面 → 避开暖纸底（ink / brush / papercut / popup），选 neon / terminal / hologram / spectrum。
- 高饱和产品特写 → 选 minimal 系（neutral / documentary / keynote），避免与产品色撞。

## 三、字体系统

中文标题、卡片和字幕统一使用：

```css
--sans:"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei","Inter",ui-sans-serif,system-ui,sans-serif;
--mono:"SF Mono","JetBrains Mono","Inter",ui-monospace,Menlo,Consolas,monospace;
--hand:"Caveat",cursive;
--sketch:"Virgil",sans-serif;
```

- macOS 使用苹方，Windows 使用微软雅黑，Linux 优先 Noto Sans CJK SC。
- 技能自带 Inter 400/700、Caveat 400/700、Virgil；复制到 composition 的 `fonts/`。
- 英文眉题和数字使用 Inter；Caveat/Virgil 只用于少量英文装饰。
- 风格演示页中的其他建议字体不直接替换中文主字体。
- 渲染器等待 `document.fonts.ready` 后再截图。环境细节见 `render-environment.md`。

## 四、竖屏字号参考（1080×1920）

| 层级 | 建议字号 |
|---|---|
| 钩子卡主行 | 68–84px |
| overlay 主行 | 64–80px |
| 关键词组 | 56–72px |
| 面板标题 | 40–54px |
| 面板正文/副行 | 28–40px |
| 标签/chip/meta | 20–28px |
| 字幕 | 默认 48px，长句 44px |

## 五、换肤示例（editorial）

```css
:root{
  --c-primary:#c9a36a; --c-primary-soft:#e0caa9; --c-primary-deep:#896f48;
  --c-accent:#1f6bff; --c-text:#f2ead8; --c-text-dim:#969696;
  --c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
}
```

字幕正文、底板与关键词分别使用 `--c-subtitle-text`、`--c-subtitle-bg`、`--c-subtitle-kw`，三者从 B 区派生，换肤后自动跟随；关键词在代表帧中肉眼可辨。

完整 37 套色板与每套的文案适用、画面适配说明见 `references/style-variants.md`。
