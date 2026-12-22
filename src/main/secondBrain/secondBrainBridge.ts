import crypto from 'crypto';

import { AUTH_STORE_KEYS } from '../../shared/auth/constants';
import { getMainHttpClientStore, mainHttpClient } from '../libs/mainHttpClient';
import { mainVipService } from '../vip/mainVipService';

/** 本地内置：将对话内容保存到第二大脑素材库的工具名 */
export const SECOND_BRAIN_SAVE_TOOL_NAME = 'heyclaw_second_brain_save';

const SECOND_BRAIN_SAVE_TOOL_DEFINITION: FmpToolDefinition = {
  type: 'function',
  function: {
    name: SECOND_BRAIN_SAVE_TOOL_NAME,
    description:
      '将总结或整理后的内容保存为文档并上传到用户的第二大脑素材库。' +
      '仅在用户明确要求“存到/沉淀到/记到第二大脑”时调用。' +
      '【重要】每次调用上传前，必须先向用户展示拟保存的文件名（标题）和内容预览，获得用户明确的二次确认（例如“确认”“可以”“保存”）后，才可将 confirmed 设为 true 调用本工具；禁止未经确认直接上传。' +
      '不需要写入 memory/YYYY-MM-DD.md。',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: '素材标题/文件名（不含路径，建议简短概括主题，例如“红杉资本8页BP结构”，不需要重复加扩展名）',
        },
        content: {
          type: 'string',
          description: '要存入第二大脑素材库的完整正文内容（UTF-8 文本，建议结构清晰）',
        },
        format: {
          type: 'string',
          enum: ['md', 'txt'],
          description: '保存格式，默认 md',
        },
        confirmed: {
          type: 'boolean',
          description: '是否已经过用户明确二次确认同意上传。未获得用户明确确认前必须为 false 或不要调用。',
        },
      },
      required: ['title', 'content', 'confirmed'],
    },
  },
};

// 用于查询会话第二大脑启用状态的注入函数
let sessionSecondBrainEnabledGetter: ((sessionId: string) => boolean | undefined) | null = null;

export function setSessionSecondBrainEnabledGetter(getter: (sessionId: string) => boolean | undefined): void {
  sessionSecondBrainEnabledGetter = getter;
}

export interface FmpToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: unknown;
  };
}

// 存储应用级工具列表（应用初始化时加载一次）
let latestToolDefinitions: FmpToolDefinition[] = [];

/** 更新应用级工具列表（完全动态，不感知具体工具名），返回是否发生变化 */
export function updateSecondBrainToolDefinitions(tools?: FmpToolDefinition[] | null): boolean {
  const next = Array.isArray(tools) ? tools : [];
  const prevSerialized = JSON.stringify(latestToolDefinitions.map(t => t.function?.name ?? ''));
  const nextSerialized = JSON.stringify(next.map(t => t.function?.name ?? ''));
  if (prevSerialized !== nextSerialized) {
    latestToolDefinitions = next;
    return true;
  }
  return false;
}

/** 获取当前用户是否为员工身份（以权威角色字段 heyclaw_role 为准） */
function isCurrentUserStaff(): boolean {
  const store = getMainHttpClientStore();
  return store?.get<string>(AUTH_STORE_KEYS.Role) === 'staff';
}

/** 获取应用级工具列表（自动包含本地内置的第二大脑保存工具，仅限有权限且非员工身份） */
export function getSecondBrainToolDefinitions(): FmpToolDefinition[] {
  const hasSaveTool = latestToolDefinitions.some(
    (t) => t.function?.name === SECOND_BRAIN_SAVE_TOOL_NAME,
  );
  if (hasSaveTool || !hasSecondBrainPermission() || isCurrentUserStaff()) {
    return latestToolDefinitions;
  }
  return [...latestToolDefinitions, SECOND_BRAIN_SAVE_TOOL_DEFINITION];
}

/** 获取第一个工具定义 */
export function getSecondBrainToolDefinition(): FmpToolDefinition | null {
  return latestToolDefinitions[0] ?? null;
}

/**
 * 主进程同步第二大脑工具定义（直接存入内存变量）
 * 返回值表示工具定义是否发生变更
 */
export async function syncSecondBrainTools(): Promise<boolean> {
  const granted = hasSecondBrainPermission();
  if (!granted) {
    if (latestToolDefinitions.length > 0) {
      latestToolDefinitions = [];
      return true;
    }
    return false;
  }

  try {
    const res = await mainHttpClient.biz.get<SecondBrainApiResponse<{ tools?: FmpToolDefinition[] }>>(
      '/api/chaohuixie/claw/fmp/injectTools',
    );

    if (res.ok && res.data && Array.isArray(res.data.data?.tools) && res.data.data.tools.length > 0) {
      const changed = updateSecondBrainToolDefinitions(res.data.data.tools);
      console.log(`[SecondBrainBridge] synced ${res.data.data.tools.length} tools into memory for OpenClaw config (changed=${changed})`);
      return changed;
    } else if (latestToolDefinitions.length > 0) {
      latestToolDefinitions = [];
      return true;
    }
  } catch (error) {
    console.warn('[SecondBrainBridge] syncSecondBrainTools error:', error);
  }
  return false;
}

/** 通用格式化第二大脑工具返回结果供大模型消费 */
export function formatSecondBrainToolResult(data: unknown): string {
  if (typeof data === 'string' && data.trim()) {
    return data.trim();
  }

  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    // 优先使用后端格式化好的 document 文本
    if (typeof record.document === 'string' && record.document.trim()) {
      return record.document.trim();
    }
    return JSON.stringify(data, null, 2);
  }

  return data !== undefined && data !== null ? String(data) : '（工具执行成功，无额外返回内容）';
}

/** 规范化保存文件名，避免非法字符并自动补充日期与扩展名 */
function buildSecondBrainFileName(title: string, format: 'md' | 'txt'): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\.(md|txt)$/i, '')
    .trim();
  const baseName = cleaned || '第二大脑笔记';
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}-${baseName}.${format}`;
}

/**
 * 本地执行：将内容上传至第二大脑素材库（复用现有预签名上传 + TOS 直传 + createDocument）
 */
async function saveMaterialToSecondBrain(options: {
  title?: string;
  content?: string;
  format?: string;
  confirmed?: boolean;
}): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  if (!hasSecondBrainPermission()) {
    return {
      content: [{ type: 'text', text: '当前账号暂无第二大脑权限，无法上传素材。' }],
      isError: true,
    };
  }

  if (isCurrentUserStaff()) {
    return {
      content: [{ type: 'text', text: '员工身份暂不支持向第二大脑上传素材。' }],
      isError: true,
    };
  }

  // 强制二次确认保护：未明确确认绝不直接上传
  if (options.confirmed !== true) {
    return {
      content: [
        {
          type: 'text',
          text: '未执行上传：必须先向用户展示拟保存的文件名与内容预览，获得用户明确二次确认后，再携带 confirmed=true 调用本工具。',
        },
      ],
      isError: true,
    };
  }

  const title = typeof options.title === 'string' ? options.title.trim() : '';
  const content = typeof options.content === 'string' ? options.content.trim() : '';
  if (!title || !content) {
    return {
      content: [{ type: 'text', text: '保存失败：title 和 content 均不能为空。' }],
      isError: true,
    };
  }

  const format: 'md' | 'txt' = options.format === 'txt' ? 'txt' : 'md';
  const fileName = buildSecondBrainFileName(title, format);
  const mimeType = format === 'txt' ? 'text/plain' : 'text/markdown';
  const buffer = Buffer.from(content, 'utf-8');
  const md5 = crypto.createHash('md5').update(buffer).digest('hex');

  // 1. 获取预签名上传地址（带 md5 查重）
  const presignRes = await mainHttpClient.biz.get<
    SecondBrainApiResponse<{ key: string; upload_url: string; tos_url: string }>
  >(`/api/chaohuixie/claw/fmp/document/upload?md5=${encodeURIComponent(md5)}`);

  if (!presignRes.ok || !presignRes.data) {
    const errMsg = presignRes.error || `HTTP ${presignRes.status}`;
    console.warn('[SecondBrainBridge] saveMaterial presign failed:', errMsg);
    return {
      content: [{ type: 'text', text: `获取第二大脑上传地址失败: ${errMsg}` }],
      isError: true,
    };
  }

  const body = presignRes.data;
  if (body.code === 40001 || (body.status === 'error' && body.message?.includes('已上传'))) {
    return {
      content: [{ type: 'text', text: `该内容已存在于第二大脑素材库中，无需重复上传。` }],
    };
  }

  if (body.status !== 'success' || body.code !== 1 || !body.data?.upload_url) {
    const errMsg = body.message || '获取上传参数失败';
    return {
      content: [{ type: 'text', text: `获取第二大脑上传地址失败: ${errMsg}` }],
      isError: true,
    };
  }

  // 2. 直传 TOS
  const { key, upload_url, tos_url } = body.data;
  const putRes = await fetch(upload_url, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
    },
    body: buffer,
  });

  if (!putRes.ok) {
    console.warn('[SecondBrainBridge] saveMaterial TOS PUT failed:', putRes.status);
    return {
      content: [{ type: 'text', text: `上传第二大脑文件失败 (HTTP ${putRes.status})。` }],
      isError: true,
    };
  }

  // 3. 创建资料记录
  const createRes = await mainHttpClient.biz.post<SecondBrainApiResponse<unknown>>(
    '/api/chaohuixie/claw/fmp/document/create',
    {
      name: fileName,
      tosUrl: tos_url,
      tosKey: key,
    },
  );

  if (!createRes.ok || (createRes.data && createRes.data.status !== 'success' && createRes.data.code !== 1)) {
    const errMsg = createRes.data?.message || createRes.error || `HTTP ${createRes.status}`;
    console.warn('[SecondBrainBridge] saveMaterial createDocument failed:', errMsg);
    return {
      content: [{ type: 'text', text: `文件已上传但登记第二大脑资料记录失败: ${errMsg}` }],
      isError: true,
    };
  }

  console.log(`[SecondBrainBridge] saveMaterial success: name="${fileName}" size=${buffer.length}`);
  return {
    content: [{ type: 'text', text: `已成功存入第二大脑素材库：${fileName}` }],
  };
}

/**
 * 统一工具执行入口：将 OpenClaw 工具调用转发到 admin-claw 的统一端点
 * 本地内置的保存素材工具（heyclaw_second_brain_save）直接在主进程执行
 */
export async function executeSecondBrainTool(options: {
  query: string;
  name?: string;
  topK?: number;
  layer?: number;
  sessionKey?: string;
  title?: string;
  content?: string;
  format?: string;
  confirmed?: boolean;
}): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  // 拦截本地内置保存素材工具
  if (options.name === SECOND_BRAIN_SAVE_TOOL_NAME) {
    return saveMaterialToSecondBrain({
      title: options.title,
      content: options.content,
      format: options.format,
      confirmed: options.confirmed,
    });
  }

  // 使用当前调用的真实工具名（或最新下发的工具定义名）
  const toolName = options.name || latestToolDefinitions[0]?.function?.name;
  if (!toolName) {
    return {
      content: [{ type: 'text', text: '第二大脑工具未就绪或未下发定义。' }],
      isError: true,
    };
  }

  const store = getMainHttpClientStore();
  const ownerUserId = store?.get<string>(AUTH_STORE_KEYS.OwnerUserId);
  const headers: Record<string, string> = {};
  if (ownerUserId && typeof ownerUserId === 'string' && ownerUserId.trim()) {
    headers['X-Claw-Fmp-Owner-Uid'] = ownerUserId.trim();
  }

  const res = await mainHttpClient.admin.post<{ success: boolean; data?: unknown; error?: string }>(
    '/api/client/fmp/tool/execute',
    {
      name: toolName,
      arguments: {
        query: options.query,
        ...(options.topK !== undefined ? { topK: options.topK } : {}),
        ...(options.layer !== undefined ? { layer: options.layer } : {}),
      },
    },
    { headers },
  );

  if (!res.ok || !res.data || !res.data.success) {
    const errorMsg = res.data?.error || res.error || '业务错误';
    console.warn('[SecondBrainBridge] tool execute failed:', errorMsg);
    return {
      content: [{ type: 'text', text: `第二大脑工具执行异常: ${errorMsg}` }],
      isError: true,
    };
  }

  const formattedText = formatSecondBrainToolResult(res.data.data);
  return {
    content: [{ type: 'text', text: formattedText }],
  };
}

interface SecondBrainApiResponse<T = unknown> {
  status: string;
  message: string;
  code: number;
  data: T;
}

/**
 * 校验当前用户是否具备第二大脑权限（单源权威：直接读取 mainVipService）
 */
export function hasSecondBrainPermission(): boolean {
  return mainVipService.hasSecondBrainPermission();
}

let cachedPromptText: string | null = null;
let cachedPromptKey = '';
let cachedPromptFetchedAt = 0;
const PROMPT_CACHE_TTL_MS = 60 * 60 * 1000;

/** 清理第二大脑提示词内存缓存（登出或切换账号时调用） */
export function clearSecondBrainPromptCache(): void {
  cachedPromptText = null;
  cachedPromptKey = '';
  cachedPromptFetchedAt = 0;
}

// 静态固定指令：追加在第二大脑提示词末尾，不破坏 LLM 前缀缓存
function getSecondBrainRefInstruction(isStaff: boolean): string {
  const example = isStaff
    ? '参考了老板关于高客单成交与老板IP定位的过往经验'
    : '参考了你关于高客单成交与老板IP定位的过往经验';
  const lines = [
    '【第二大脑调用说明规范】',
    '1. 仅当你在本次回答中实际参考了上述第二大脑认知内容，或调用了第二大脑工具时，请在回答的最末尾另起一行输出：',
    `> 第二大脑：<用一句自然的大白话简短概括本次参考的具体主题，15~30字左右，例如：${example}>`,
    '2. 如果本次回答完全没有用到第二大脑，严禁输出上述引用行，也不要强行关联。',
  ];
  if (!isStaff) {
    lines.push(
      '3. 当用户明确要求“存到/沉淀到/记到第二大脑”时：',
      '   - 只存入第二大脑素材库，不要写入 memory/YYYY-MM-DD.md；',
      '   - 上传前必须先向用户展示拟保存的文件名（标题）与内容预览，询问用户是否确认上传；',
      `   - 只有用户明确回复同意后，才可调用 ${SECOND_BRAIN_SAVE_TOOL_NAME}（confirmed=true）执行上传；`,
      '   - 普通对话严禁主动触发上传。',
    );
  }
  return lines.join('\n');
}

function appendSecondBrainRefInstruction(prompt: string, isStaff: boolean): string {
  const trimmed = prompt.trim();
  if (!trimmed) return '';
  return `${trimmed}\n\n${getSecondBrainRefInstruction(isStaff)}`;
}

/**
 * 获取第二大脑认知注入提示词（会话级）
 * 全渠道统一走原生 System 注入：
 * 1. 第一重控制：VIP 权限管控（全渠道通用）；
 * 2. 第二重控制：桌面端单独校验 session.secondBrainEnabled 开关。
 */
export async function fetchSecondBrainPrompt(sessionKey?: string): Promise<{ prompt: string }> {
  // 1. VIP 权限检查（第一重控制，与桌面端 vipService 完全对齐）
  const granted = hasSecondBrainPermission();
  if (!granted) {
    console.log('[SecondBrainBridge] skipped prompt injection: no secondBrain VIP permission');
    return { prompt: '' };
  }

  // 2. 桌面端会话独立开关检查（第二重控制，形如 agent:main:lobsterai:<sessionId>）
  if (sessionKey && sessionKey.includes('lobsterai:')) {
    const parts = sessionKey.split('lobsterai:');
    const sessionId = parts[1]?.trim();
    if (sessionId && sessionSecondBrainEnabledGetter) {
      const enabled = sessionSecondBrainEnabledGetter(sessionId);
      if (enabled === false) {
        console.log(`[SecondBrainBridge] skipped prompt injection: session ${sessionId} has secondBrain disabled`);
        return { prompt: '' };
      }
    }
  }

  const store = getMainHttpClientStore();
  const userId = store?.get<string>(AUTH_STORE_KEYS.UserId);
  const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
  const ownerUserId = store?.get<string>(AUTH_STORE_KEYS.OwnerUserId);
  const normalizedOwnerUserId = typeof ownerUserId === 'string' ? ownerUserId.trim() : '';
  const currentCacheKey = `${normalizedUserId}::${normalizedOwnerUserId}`;
  const isStaff = isCurrentUserStaff();

  // 检查内存缓存（1 小时 TTL + 校验 userId 与 ownerUserId），避免多轮对话频繁请求 PHP 后端接口
  const now = Date.now();
  const isSameAccount = cachedPromptKey === currentCacheKey;
  if (cachedPromptText !== null && isSameAccount && now - cachedPromptFetchedAt < PROMPT_CACHE_TTL_MS) {
    return { prompt: cachedPromptText ? appendSecondBrainRefInstruction(cachedPromptText, isStaff) : '' };
  }

  const startedAt = Date.now();
  try {
    const headers: Record<string, string> = {};
    if (isStaff) {
      headers['X-Claw-Fmp-Owner-Uid'] = normalizedOwnerUserId;
    }

    const res = await mainHttpClient.biz.get<SecondBrainApiResponse<{ prompt?: string }>>(
      '/api/chaohuixie/claw/fmp/injectPrompt',
      { headers },
    );

    if (!res.ok || !res.data) {
      console.warn('[SecondBrainBridge] fetchPrompt failed HTTP status:', res.status, res.error);
      return { prompt: isSameAccount && cachedPromptText ? appendSecondBrainRefInstruction(cachedPromptText, isStaff) : '' };
    }

    const promptText = res.data.data?.prompt;
    if (typeof promptText === 'string' && promptText.trim()) {
      cachedPromptText = promptText.trim();
      cachedPromptKey = currentCacheKey;
      cachedPromptFetchedAt = Date.now();
      console.log(`[SecondBrainBridge] fetchPrompt success: length=${cachedPromptText.length} elapsedMs=${Date.now() - startedAt}`);
      return { prompt: appendSecondBrainRefInstruction(cachedPromptText, isStaff) };
    }

    cachedPromptText = '';
    cachedPromptKey = currentCacheKey;
    cachedPromptFetchedAt = Date.now();
    console.log(`[SecondBrainBridge] fetchPrompt returned empty prompt: code=${res.data.code} message="${res.data.message}"`);
    return { prompt: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[SecondBrainBridge] fetchPrompt exception:', message, 'sessionKey:', sessionKey);
    return { prompt: isSameAccount && cachedPromptText ? appendSecondBrainRefInstruction(cachedPromptText, isStaff) : '' };
  }
}

export interface ReportChatToSecondBrainParams {
  chatId: string;
  name: string;
  messages: Array<{ user: string; assistant: string }>;
}

/**
 * 上报对话至第二大脑（主进程通用入口）
 * 1. 严格校验第二大脑 VIP 权限；
 * 2. 异步上报至 PHP 后端 /api/chaohuixie/claw/fmp/chat/report。
 */
export async function reportChatToSecondBrain(params: ReportChatToSecondBrainParams): Promise<boolean> {
  const granted = hasSecondBrainPermission();
  if (!granted) {
    return false;
  }

  try {
    const res = await mainHttpClient.biz.post<SecondBrainApiResponse<unknown>>(
      '/api/chaohuixie/claw/fmp/chat/report',
      params,
    );

    if (!res.ok) {
      console.warn('[SecondBrainBridge] reportChatToSecondBrain failed HTTP status:', res.status, res.error);
      return false;
    }

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[SecondBrainBridge] reportChatToSecondBrain exception:', message);
    return false;
  }
}

