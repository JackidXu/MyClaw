# 风格变体库（37 种 · 切片视频动效剪辑专用色板）

本文件是本技能的**唯一色板来源**。37 种风格全部已换算为本技能的 8 变量 `:root 重映射` 格式（`--c-primary / --c-primary-soft / --c-primary-deep / --c-accent / --c-text / --c-text-dim / --c-bg-deep / --c-bg-card`），可直接整块复制进 `composition-template.html` 的 A 区替换，B 区派生变量保持不动。

> 与 `references/styles/*.html` 的关系：那 10 个 HTML 是**可视化样张**（subset），本文件是**完整色板库**。两者变量同名同构，样张用于看效果，本文件用于查色值。当所需风格在 `styles/` 下没有样张时，从本文件取色板，套用任一样张的结构即可。

---

## 选风格两步法（文案 + 画面）

**第一步 · 看文案**：按下表「文案适用」列找到候选（通常 1-3 个）。

**第二步 · 看画面**：抽底片前/中/后各一帧，判断整体亮度和色调，从候选里筛掉「画面适配」不匹配的，剩下第一个即选定。若全被筛掉，说明文案判断偏了，回到第一步换候选层（核心→调性→场景）。

- 亮底片（band luma > 150：白墙/亮室/白天室外）→ 优先选浅底风格（neutral / ink / brush / inkwater / papercut / popup / dossier / ransom），深底风格会糊。

- 暗底片（band luma < 100：夜景/暗室/演出）→ 优先选深底风格（editorial / cream / neon / bold / aurora / biolume / laser / arcade / transit 等），浅底风格会刺眼。

- 中调底片（100-150）→ 两类均可，按文案调性定。

- 暖光人像 → 避开冷色深底（neon / terminal / thunder / hologram），选 cream / brush / editorial / anchor。

- 冷调/科技画面 → 避开暖纸底（ink / brush / papercut / popup），选 neon / terminal / hologram / spectrum。

- 每片只选一种主风格贯穿全片，不逐段换皮。

---


## 第一层 · 核心风格（8 种 · 覆盖 80% 文案）

### editorial
- 观感：深蓝底·金+蓝·杂志感
- 文案适用：痛点诊断/专业讲解/信任建立/编辑专栏
- 画面适配：暗调室内·暖光人像·中暗底片均宜；过曝白墙会显闷
```css
--c-primary:#c9a36a; --c-primary-soft:#e0caa9; --c-primary-deep:#896f48;
--c-accent:#1f6bff; --c-text:#f2ead8; --c-text-dim:#969696;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### cream
- 观感：深蓝底·暖金·奶油暖光
- 文案适用：温和叙事/情感故事/健康教育/生活日常
- 画面适配：band luma<150 的暗暖场景最佳；亮室白天会糊
```css
--c-primary:#e3c06a; --c-primary-soft:#efdaa9; --c-primary-deep:#9a8348;
--c-accent:#b8862f; --c-text:#fff5df; --c-text-dim:#9d9c9a;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### documentary
- 观感：深蓝底·骨白单色·纪实克制
- 文案适用：真实案例/患者见证/纪实/严肃访谈
- 画面适配：任意亮度均可；gravitas 靠静止不靠配色
```css
--c-primary:#f5efe6; --c-primary-soft:#f9f6f0; --c-primary-deep:#a7a39c;
--c-accent:#6b6353; --c-text:#f5efe6; --c-text-dim:#97989e;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### keynote
- 观感：深蓝底·冰蓝·发布会自信
- 文案适用：演讲汇报/产品发布/founder 更新
- 画面适配：深色或中性背景最佳；高饱和产品特写也可
```css
--c-primary:#8ab4ff; --c-primary-soft:#bbd4ff; --c-primary-deep:#5e7aad;
--c-accent:#1d4ed8; --c-text:#ffffff; --c-text-dim:#9da2ac;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### bold
- 观感：近黑底·粉+紫·醒目冲击
- 文案适用：钩子/强观点/反差对比/hype
- 画面适配：暗场景或可压暗的中调；纯亮底片会冲突
```css
--c-primary:#ff3d81; --c-primary-soft:#ff8eb6; --c-primary-deep:#ad2958;
--c-accent:#7c5cff; --c-text:#fff8ff; --c-text-dim:#97929b;
--c-bg-deep:#080611; --c-bg-card:rgba(25,23,34,0.9);
```
### neutral
- 观感：浅灰底·双蓝·中性通用
- 文案适用：产品介绍/教程/流程说明/通用兜底
- 画面适配：亮室/白墙/浅色产品最配；暗底片需提亮
```css
--c-primary:#1d4ed8; --c-primary-soft:#7c98e8; --c-primary-deep:#143593;
--c-accent:#0284c7; --c-text:#111318; --c-text-dim:#707175;
--c-bg-deep:#f3f4f6; --c-bg-card:rgba(244,245,247,0.95);
```
### neon
- 观感：深蓝底·青+品红·霓虹科技
- 文案适用：科技/数字化/未来感/夜生活
- 画面适配：暗场景/夜景/科技产品；白天室外会失色
```css
--c-primary:#22e6ff; --c-primary-soft:#7ff0ff; --c-primary-deep:#179cad;
--c-accent:#ff3df0; --c-text:#d9f7ff; --c-text-dim:#879dac;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### ink
- 观感：米纸底·墨红+深棕·印在画面上
- 文案适用：文化/品牌/情感叙事/明亮场景
- 画面适配：band luma>150 的亮场景最佳；暗底片会糊成一片
```css
--c-primary:#9a3b2e; --c-primary-soft:#c48d86; --c-primary-deep:#69281f;
--c-accent:#2b241b; --c-text:#1a1815; --c-text-dim:#76736e;
--c-bg-deep:#f5f0e8; --c-bg-card:rgba(246,242,235,0.95);
```

## 第二层 · 调性风格（12 种 · 特定情绪时选）

### chrome
- 观感：深蓝底·钢银·Y2K液态金属
- 文案适用：时尚科技/音乐/Y2K复兴/产品炫技
- 画面适配：中暗调/金属质感场景；暖光人像不配
```css
--c-primary:#9fb6cc; --c-primary-soft:#c7d5e1; --c-primary-deep:#6c7c8b;
--c-accent:#d4dde8; --c-text:#e8edf2; --c-text-dim:#9097a5;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### glitch
- 观感：深蓝底·品红+青·信号崩坏
- 文案适用：数字/AI/黑客/反乌托邦
- 画面适配：暗场景/屏幕内容/科技崩坏感；亮室不配
```css
--c-primary:#ff3df0; --c-primary-soft:#ff8ef6; --c-primary-deep:#ad29a3;
--c-accent:#22e6ff; --c-text:#eaffff; --c-text-dim:#91a2ac;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### loud
- 观感：深蓝底·黄+粉·醒目爆破
- 文案适用：社交短视频/运动/音乐/励志
- 画面适配：中暗场景；纯亮底片会冲突
```css
--c-primary:#ffd600; --c-primary-soft:#ffe76b; --c-primary-deep:#ad9200;
--c-accent:#ff3d81; --c-text:#ffffff; --c-text-dim:#9da2ac;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### velocity
- 观感：深蓝底·黄+橙·速度线
- 文案适用：运动/汽车/健身/kinetic
- 画面适配：中暗场景；纯亮底片会冲突
```css
--c-primary:#ffd600; --c-primary-soft:#ffe76b; --c-primary-deep:#ad9200;
--c-accent:#ff5c39; --c-text:#ffffff; --c-text-dim:#9da2ac;
--c-bg-deep:#16213a; --c-bg-card:rgba(38,49,72,0.9);
```
### aurora
- 观感：极夜底·玫瑰+青绿·丝带光
- 文案适用：梦幻/浪漫/旅行/婚礼/诗意
- 画面适配：夜景/天空/旅行画面；亮室白天会失色
```css
--c-primary:#ff9ec4; --c-primary-soft:#ffc7dd; --c-primary-deep:#ad6b85;
--c-accent:#7fe0d4; --c-text:#f2eff7; --c-text-dim:#8f909e;
--c-bg-deep:#070C24; --c-bg-card:rgba(24,29,51,0.9);
```
### biolume
- 观感：深海底·青+紫·生物发光
- 文案适用：海洋/自然/科学奇观/冥想
- 画面适配：暗场景/水下/夜景；亮底片需压暗
```css
--c-primary:#6df2e0; --c-primary-soft:#aaf7ed; --c-primary-deep:#4aa598;
--c-accent:#9d7bff; --c-text:#e9fffa; --c-text-dim:#8a99a0;
--c-bg-deep:#070C24; --c-bg-card:rgba(24,29,51,0.9);
```
### brush
- 观感：和纸底·朱印+墨·水墨笔触
- 文案适用：工艺/设计/哲学/茶道/冥想
- 画面适配：中亮场景/纸质感画面；暗底片不配
```css
--c-primary:#c03422; --c-primary-soft:#da897f; --c-primary-deep:#832317;
--c-accent:#2a1c12; --c-text:#19120b; --c-text-dim:#756f65;
--c-bg-deep:#f5efe2; --c-bg-card:rgba(246,241,229,0.95);
```
### inkwater
- 观感：米纸底·单色墨·墨入静水
- 文案适用：沉思/文学/天文/记忆/慢叙事
- 画面适配：亮场景/留白画面；暗底片会糊
```css
--c-primary:#14110e; --c-primary-soft:#777573; --c-primary-deep:#0e0c0a;
--c-accent:#6b5a3e; --c-text:#14110e; --c-text-dim:#77726c;
--c-bg-deep:#fff9ee; --c-bg-card:rgba(255,250,240,0.95);
```
### vhs
- 观感：近黑底·红+青·录像带回放
- 文案适用：复古/怀旧/家庭录像/90s科技
- 画面适配：中暗场景/复古质感；纯净亮室不配
```css
--c-primary:#ff2e2e; --c-primary-soft:#ff8686; --c-primary-deep:#ad1f1f;
--c-accent:#3fe8e8; --c-text:#f2f2ee; --c-text-dim:#929291;
--c-bg-deep:#0d0d10; --c-bg-card:rgba(30,30,33,0.9);
```
### stomp
- 观感：近黑底·橙·排版接管
- 文案适用：钩子/宣言/广告/hype 开场
- 画面适配：可压暗的中调；纯亮底片需压暗
```css
--c-primary:#ff5c39; --c-primary-soft:#ffa08c; --c-primary-deep:#ad3f27;
--c-accent:#b98a52; --c-text:#f5f1e8; --c-text-dim:#94918b;
--c-bg-deep:#0d0c0a; --c-bg-card:rgba(30,29,27,0.9);
```
### spectrum
- 观感：深绿底·荧光绿+琥珀·示波器
- 文案适用：科学/信号/音频/天文/极客
- 画面适配：暗场景/仪器画面；亮室不配
```css
--c-primary:#4dff88; --c-primary-soft:#98ffba; --c-primary-deep:#34ad5c;
--c-accent:#ffb347; --c-text:#d6ffe4; --c-text-dim:#809c8b;
--c-bg-deep:#0a1410; --c-bg-card:rgba(27,36,33,0.9);
```
### stardust
- 观感：极夜底·暖白+金·星尘凝聚
- 文案适用：内省/诗意/记忆/科学奇观
- 画面适配：夜景/星空/沉思画面；亮底片会失色
```css
--c-primary:#f7f0dd; --c-primary-soft:#faf6eb; --c-primary-deep:#a8a396;
--c-accent:#c9a36a; --c-text:#f7f0dd; --c-text-dim:#92908f;
--c-bg-deep:#070C24; --c-bg-card:rgba(24,29,51,0.9);
```

## 第三层 · 场景风格（17 种 · 特定行业/形式时选）

### anchor
- 观感：深褐底·沙金·新闻播报克制
- 文案适用：讲解/教程/产品走查/新闻资讯
- 画面适配：中暗场景/播报画面；不确定时可选
```css
--c-primary:#d9b98c; --c-primary-soft:#e9d6bc; --c-primary-deep:#947e5f;
--c-accent:#efcb9a; --c-text:#f2efe9; --c-text-dim:#95938d;
--c-bg-deep:#15140f; --c-bg-card:rgba(37,36,32,0.9);
```
### arcade
- 观感：近黑底·青+品红·街机柜
- 文案适用：游戏/复古科技/活泼hype/成就解锁
- 画面适配：暗场景/像素/游戏画面；亮室不配
```css
--c-primary:#00e5ff; --c-primary-soft:#6bf0ff; --c-primary-deep:#009cad;
--c-accent:#ff2e88; --c-text:#ffffff; --c-text-dim:#989898;
--c-bg-deep:#0a0a0a; --c-bg-card:rgba(27,27,27,0.9);
```
### chalkboard
- 观感：深绿黑板·黄粉笔·夜课
- 文案适用：教学/讲解/知识科普/纪录片旁白
- 画面适配：任意亮度；黑板自带对比
```css
--c-primary:#f3d96b; --c-primary-soft:#f8e9a9; --c-primary-deep:#a59449;
--c-accent:#fbf9ef; --c-text:#f3f6ee; --c-text-dim:#99a49b;
--c-bg-deep:#1d3328; --c-bg-card:rgba(45,65,55,0.9);
```
### dossier
- 观感：牛皮纸底·砖红+褐墨·档案调查
- 文案适用：调查/曝光/真实犯罪/档案叙事
- 画面适配：任意亮度；牛皮纸条自带光源
```css
--c-primary:#b3271e; --c-primary-soft:#d3827c; --c-primary-deep:#7a1b14;
--c-accent:#8a6f3f; --c-text:#2b2722; --c-text-dim:#746954;
--c-bg-deep:#d8c49a; --c-bg-card:rgba(221,203,166,0.95);
```
### graffiti
- 观感：深褐底·黄+品红·街头涂鸦
- 文案适用：街头文化/hip-hop/球鞋/滑板
- 画面适配：中暗场景/街头画面；纯净亮室不配
```css
--c-primary:#ffd23f; --c-primary-soft:#ffe590; --c-primary-deep:#ad8f2b;
--c-accent:#ff2e88; --c-text:#f7f2e7; --c-text-dim:#9e9389;
--c-bg-deep:#241008; --c-bg-card:rgba(51,33,25,0.9);
```
### hologram
- 观感：深青底·青+品红·全息投影
- 文案适用：科技/sci-fi/AI/产品揭示/未来UI
- 画面适配：暗场景/科技画面；亮室不配
```css
--c-primary:#7ae8ff; --c-primary-soft:#b2f2ff; --c-primary-deep:#539ead;
--c-accent:#ff5fd6; --c-text:#c7f1ff; --c-text-dim:#7895a1;
--c-bg-deep:#0a1620; --c-bg-card:rgba(27,38,48,0.9);
```
### laser
- 观感：纯黑底·荧光绿+品红·激光秀
- 文案适用：音乐/夜店/节日/drop/科技 keynote
- 画面适配：暗场景/演出画面；任何亮底片都不配
```css
--c-primary:#58ff9d; --c-primary-soft:#9effc6; --c-primary-deep:#3cad6b;
--c-accent:#ff4df0; --c-text:#eefff5; --c-text-dim:#8c9690;
--c-bg-deep:#050505; --c-bg-card:rgba(22,22,22,0.9);
```
### lastpage
- 观感：极夜底·暖白+金·末页预言
- 文案适用：愿景论文/预言式创始人演讲/预告
- 画面适配：中暗场景/留白画面；亮底片不配
```css
--c-primary:#f0e9d8; --c-primary-soft:#f6f2e8; --c-primary-deep:#a39e93;
--c-accent:#c9a36a; --c-text:#f0e9d8; --c-text-dim:#8e8c8c;
--c-bg-deep:#070C24; --c-bg-card:rgba(24,29,51,0.9);
```
### neonsign
- 观感：暮夜底·玫瑰霓虹·招牌区
- 文案适用：生活方式/夜景/暮色/音乐/时尚
- 画面适配：暮色/夜景/暖暗场景；白天不配
```css
--c-primary:#ff3fae; --c-primary-soft:#ff90d0; --c-primary-deep:#ad2b76;
--c-accent:#ff9ed2; --c-text:#ffe9d6; --c-text-dim:#9f8d85;
--c-bg-deep:#1a0f14; --c-bg-card:rgba(42,32,36,0.9);
```
### ordnance
- 观感：近黑底·军琥珀·军用标记
- 文案适用：punchy 公告/hype/产品发布/运动
- 画面适配：可压暗的中调；纯亮底片需压暗
```css
--c-primary:#ffb347; --c-primary-soft:#ffd394; --c-primary-deep:#ad7a30;
--c-accent:#b9b07a; --c-text:#ede6d8; --c-text-dim:#8e8a81;
--c-bg-deep:#0a0a0a; --c-bg-card:rgba(27,27,27,0.9);
```
### papercut
- 观感：牛皮纸底·红+褐·剪纸定格
- 文案适用：手工/DIY/亲子/独立产品/幕后
- 画面适配：亮场景/手工质感画面；暗底片不配
```css
--c-primary:#ff4f3f; --c-primary-soft:#ff9990; --c-primary-deep:#ad362b;
--c-accent:#503d20; --c-text:#2b241b; --c-text-dim:#817a6c;
--c-bg-deep:#f8f0dd; --c-bg-card:rgba(249,242,225,0.95);
```
### popup
- 观感：米页底·蓝·立体书
- 文案适用：亲子/故事/教育/贺卡/温暖品牌
- 画面适配：亮场景/温暖画面；暗底片不配
```css
--c-primary:#6cb6e3; --c-primary-soft:#aad5ef; --c-primary-deep:#497c9a;
--c-accent:#4f93c4; --c-text:#33271a; --c-text-dim:#857b6a;
--c-bg-deep:#f7eed8; --c-bg-card:rgba(248,240,221,0.95);
```
### ransom
- 观感：米纸底·黄+砖红·勒索拼贴
- 文案适用：真实犯罪/悬疑/惊悚/punk DIY
- 画面适配：任意亮度；拼贴 chip 自带对比
```css
--c-primary:#ffd23f; --c-primary-soft:#ffe590; --c-primary-deep:#ad8f2b;
--c-accent:#b3271e; --c-text:#17130d; --c-text-dim:#747067;
--c-bg-deep:#f5f1e4; --c-bg-card:rgba(246,243,231,0.95);
```
### scoreboard
- 观感：近黑底·琥珀+灰·翻牌计分
- 文案适用：体育/交通/比分/倒计时/公告
- 画面适配：暗场景/赛事画面；亮室不配
```css
--c-primary:#ffb347; --c-primary-soft:#ffd394; --c-primary-deep:#ad7a30;
--c-accent:#b9bec7; --c-text:#f5eedd; --c-text-dim:#928e84;
--c-bg-deep:#0a0a0a; --c-bg-card:rgba(27,27,27,0.9);
```
### terminal
- 观感：深终端底·青+品红·控制台
- 文案适用：技术/数据/AI/工程/调查
- 画面适配：冷调/暗场景最佳；暖光人像不配
```css
--c-primary:#66e0ff; --c-primary-soft:#a6edff; --c-primary-deep:#4598ad;
--c-accent:#ff5fd6; --c-text:#bfeefe; --c-text-dim:#70909d;
--c-bg-deep:#020e16; --c-bg-card:rgba(20,31,38,0.9);
```
### thunder
- 观感：风暴底·冰蓝+白·雷击
- 文案适用：戏剧揭示/风暴天气/史诗hype/预告
- 画面适配：暗场景/风暴画面；亮底片需压暗
```css
--c-primary:#9fd0ff; --c-primary-soft:#c7e4ff; --c-primary-deep:#6c8dad;
--c-accent:#ffffff; --c-text:#eef4fb; --c-text-dim:#8e9296;
--c-bg-deep:#0a0a0a; --c-bg-card:rgba(27,27,27,0.9);
```
### transit
- 观感：近黑底·琥珀LED+绿·发车牌
- 文案适用：交通/旅行/公告/时刻表/倒计时
- 画面适配：暗场景/交通画面；亮室不配
```css
--c-primary:#ffb000; --c-primary-soft:#ffd16b; --c-primary-deep:#ad7800;
--c-accent:#36e57a; --c-text:#ffb000; --c-text-dim:#986a04;
--c-bg-deep:#0a0a0a; --c-bg-card:rgba(27,27,27,0.9);
```

---

## 画面亮度速查表

| 底片亮度 | 推荐风格（按文案匹配后从中选） | 避开 |
|---|---|---|

| 亮（luma>150 白墙/亮室/白天） | neutral / ink / brush / inkwater / papercut / popup / dossier / ransom | editorial深底 / cream深底 / neon深底 |

| 中亮（120-150） | chalkboard / anchor / editorial / keynote / documentary | 纯黑底 laser / transit |

| 中暗（100-120） | editorial / keynote / neon / bold / loud / velocity / chrome / glitch | 浅纸底 ink / papercut |

| 暗（luma<100 夜景/暗室/演出） | cream / aurora / biolume / laser / arcade / transit / neon / stardust / lastpage / neonsign | 浅纸底全部 |


## 应用方式

1. 选定风格后，把上面该风格的 `:root` 8 行**整块复制**进 `composition-template.html` 的 A 区（替换原有 8 行）。

2. B 区派生变量（`--c-glass / --c-line / --c-bg-full-end / --c-subtitle-*`）保持不动，会自动跟随换色。

3. 字幕正文、底板、关键词分别使用 B 区派生的 `--c-subtitle-text / --c-subtitle-bg / --c-subtitle-kw`，不固定白色。

4. 交付前在 `scene-plan.json` 里写一行 `{style:"<name>", reason:"<文案为什么选它+画面为什么匹配>"}`，便于同系列沿用与排查漂移。

