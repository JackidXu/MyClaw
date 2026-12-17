import type { LocalizedText } from '../../types/skill';

/**
 * Localized display names for the skills bundled with the app
 * (the ones listed in SKILLs/skills.config.json).
 *
 * The skill store currently ships English-only ids as names, so these give
 * Chinese users a readable title today. Once the server sends `displayName`
 * for a skill, that value wins over this map — see
 * `skillService.getLocalizedSkillName()`.
 *
 * When adding a bundled skill, add its display name here too; a missing entry
 * only means the prettified English name is shown.
 */
export const BUNDLED_SKILL_DISPLAY_NAMES: Record<string, LocalizedText> = {
  'content-ip-manager': { zh: '操盘手', en: 'IP Manager' },
  'content-marketing-strategy-map': { zh: '营销战略图', en: 'Marketing Strategy Map' },
  'content-ip-rampup': { zh: 'IP起盘定位', en: 'IP Rampup' },
  'content-moments-planner': { zh: '朋友圈发售', en: 'Moments Planner' },
  'content-topic-engine': { zh: '选题库生成', en: 'Topic Engine' },
  'content-script-writer': { zh: '逐字稿写作', en: 'Script Writer' },
  'qu-ai-wei': { zh: '文案去AI味', en: 'De-AI Writing' },
  'content-illustrator': { zh: '视觉插画师', en: 'Content Illustrator' },
  'content-quality-guard': { zh: '质量审查员', en: 'Quality Guard' },
  'content-production-planner': { zh: '排期规划师', en: 'Production Planner' },
  'content-material-library': { zh: '素材百宝箱', en: 'Material Library' },
  'content-material-matcher': { zh: '素材智能匹配', en: 'Material Matcher' },
  'content-video-cutter': { zh: '视频智能粗剪', en: 'Video Cutter' },
  'content-wechat-publisher': { zh: '微信群发助手', en: 'WeChat Publisher' },
  'content-performance-review': { zh: '复盘分析师', en: 'Performance Review' },
  'content-video-director': { zh: '视频制作调度台', en: 'Video Director' },
  'content-script-adapter': { zh: '脚本结构化适配', en: 'Script Adapter' },
  'content-template-pack': { zh: '模板包制作', en: 'Template Pack' },
  'jianying-editor': { zh: '剪映工程组装', en: 'Jianying Editor' },
  'paid-traffic-operator': { zh: '投流操盘手', en: 'Paid Traffic Operator' },
  'short-form-video': { zh: '短视频生成', en: 'Short Video' },
  'aihot-skill': { zh: '全网热点捕捉', en: 'AI Hot Topics' },
  'hot-topic-select': { zh: '精选爆款选题', en: 'Hot Topic Select' },
  'topic-generator': { zh: '话题生成器', en: 'Topic Generator' },
  'hook-and-headline-writing': { zh: '吸睛钩子标题', en: 'Hook & Headline' },
  'short-video-hook': { zh: '短视频黄金前3秒', en: 'Short Video Hook' },
  'huashu-proofreading': { zh: '话术校对审校', en: 'Proofreading' },
  'shouzhang-pintie-card': { zh: '手帐拼贴卡片', en: 'Collage Card' },
  'black-xhs-cover': { zh: '小红书黑底封面', en: 'Black XHS Cover' },
  'marketing-psychology': { zh: '消费心理学洞察', en: 'Marketing Psychology' },
  'content-strategy': { zh: '全案内容战略', en: 'Content Strategy' },
  'social-content-calendar': { zh: '社媒内容日历', en: 'Content Calendar' },
  'topic-reviewer': { zh: '选题可行性评审', en: 'Topic Reviewer' },
  'huashu-topic-gen': { zh: '获客话术选题', en: 'Lead Gen Topics' },
  'selling-point-translator': { zh: '产品卖点转译', en: 'Selling Point Translator' },
  'geo-optimizer': { zh: '本地同城优化', en: 'GEO Optimizer' },
  'rag-skill': { zh: '智能知识库检索', en: 'RAG Knowledge' },
  'huashu-data-pro': { zh: '话术数据分析', en: 'Huashu Data Pro' },
  'ip-strategy-report-v7': { zh: 'IP战略报告V7', en: 'IP Strategy Report' },
  'OPC-one-opc': { zh: '超级个案OPC', en: 'Super Case OPC' },
  'OPC-one-illustration': { zh: 'OPC配图生成', en: 'OPC Illustration' },
  'OPC-one-hook': { zh: 'OPC开篇钩子', en: 'OPC Hook' },
  'OPC-one-motion': { zh: 'OPC动态卡片', en: 'OPC Motion' },
  'OPC-one-wiki': { zh: 'OPC百科词条', en: 'OPC Wiki' },
  'OPC-one-de-ai': { zh: 'OPC去AI味', en: 'OPC De-AI' },
  'OPC-one-xhs-check': { zh: 'OPC小红书合规审查', en: 'OPC XHS Check' },
  'remotion-video-toolkit': { zh: 'Remotion 视频套件', en: 'Remotion Toolkit' },
  'xhs-console': { zh: '小红书运营总控', en: 'XHS Console' },
  'xhs-positioning': { zh: '小红书定位', en: 'XHS Positioning' },
  'xhs-topic': { zh: '小红书选题', en: 'XHS Topic' },
  'xhs-writer': { zh: '小红书笔记正文', en: 'XHS Writer' },
  'xhs-title': { zh: '小红书爆款标题', en: 'XHS Title' },
  'xhs-cover': { zh: '小红书封面制作', en: 'XHS Cover' },
  'xhs-html': { zh: '小红书图文排版', en: 'XHS HTML' },
  'xhs-image': { zh: '小红书AI信息图', en: 'XHS Image' },
  'xhs-account-audit': { zh: '小红书账号体检', en: 'XHS Account Audit' },
  'xhs-note-analytics': { zh: '小红书笔记复盘', en: 'XHS Note Analytics' },
  'xhs-branded': { zh: '小红书品牌内容', en: 'XHS Branded' },
  'docx': { zh: 'Word 文档处理', en: 'Word Documents' },
  'web-search': { zh: '联网搜索', en: 'Web Search' },
  'xlsx': { zh: '表格处理', en: 'Excel Spreadsheets' },
  'pptx': { zh: 'PPT 制作', en: 'PowerPoint Slides' },
  'pdf': { zh: 'PDF 处理', en: 'PDF Toolkit' },
  'playwright': { zh: 'Playwright 自动化', en: 'Playwright' },
  'local-tools': { zh: '本地工具', en: 'Local Tools' },
  'seedance': { zh: 'Seedance 视频生成', en: 'Seedance' },
  'seedream': { zh: 'Seedream 图像生成', en: 'Seedream' },
  'skill-creator': { zh: '技能创建', en: 'Skill Creator' },
  'skill-vetter': { zh: '技能安全审查', en: 'Skill Vetter' },
  'article-writer': { zh: '长文写作', en: 'Article Writer' },
  'ffmpeg-tool': { zh: 'FFmpeg 多媒体处理', en: 'FFmpeg Tool' },
  'whisper-tool': { zh: 'Whisper 语音识别', en: 'Whisper Tool' },
  'yixiaoer': { zh: '蚁小二多平台分发', en: 'YiXiaoEr Distribution' },
  'motion-video': { zh: '动效视频制作', en: 'Motion Video' },
  'video-maker': { zh: '视频制作', en: 'Video Maker' },
  'image-design': { zh: '图片设计', en: 'Image Design' },
  'script-to-motion-video': { zh: '文案生成动效视频', en: 'Script to Motion Video' },
  'talking-head-cover': { zh: '口播视频封面图', en: 'Talking Head Cover' },
  'moments-seeding': { zh: '朋友圈种草', en: 'Moments Seeding' },
  'sales-strategist': { zh: '销售幕后军师', en: 'Sales Strategist' },
  'real-footage-presenter-cut': { zh: '真实素材口播剪辑', en: 'Real Footage Presenter Cut' },
  'viral-image-replicator': { zh: '爆款图复刻', en: 'Viral Image Replicator' },
  'long-video-clipping': { zh: '长视频切片', en: 'Long Video Clipping' },
  'slice-video-motion-cut': { zh: '切片视频动效剪辑', en: 'Slice Video Motion Cut' },
  'chaohui-core': { zh: '超会 AI 共享底座', en: 'Chaohui Core' },
  'chaohui-onboarding': { zh: '超会 AI 接入向导', en: 'Chaohui Onboarding' },
  'chaohui-douyin-content-coach': { zh: '抖音内容改善顾问', en: 'Douyin Content Coach' },
  'chaohui-avatar-video-generator': { zh: '数字人口播视频生成', en: 'Avatar Video Generator' },
  'talking-head-motion-cut-floating-card': { zh: '口播动效剪辑浮卡版', en: 'Talking Head Motion Cut Floating Card' },
  'talking-head-motion-cut-split': { zh: '口播动效剪辑分屏版', en: 'Talking Head Motion Cut Split' },
  'talking-head-motion-cut-landscape': { zh: '口播动效剪辑横屏版', en: 'Talking Head Motion Cut Landscape' },
  'talking-head-motion-cut-window': { zh: '口播动效剪辑窗口版', en: 'Talking Head Motion Cut Window' },
};

/**
 * Offline names for formerly bundled skills retained in user data after upgrades.
 * This compatibility map does not determine which skills are currently built in.
 */
export const LEGACY_BUNDLED_SKILL_DISPLAY_NAMES: Record<string, LocalizedText> = {
  'canvas-design': { zh: '画布设计', en: 'Canvas Design' },
  'create-plan': { zh: '计划生成', en: 'Create Plan' },
  'develop-web-game': { zh: '网页游戏开发', en: 'Web Game Development' },
  'technology-news-search': { zh: '科技新闻检索', en: 'Tech News Search' },
};
