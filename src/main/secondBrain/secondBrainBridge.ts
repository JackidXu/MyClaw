import { AUTH_STORE_KEYS } from '../../shared/auth/constants';
import { getMainHttpClientStore, mainHttpClient } from '../libs/mainHttpClient';
import { mainVipService } from '../vip/mainVipService';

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

/** 获取应用级工具列表 */
export function getSecondBrainToolDefinitions(): FmpToolDefinition[] {
  return latestToolDefinitions;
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

/**
 * 统一工具执行入口：将 OpenClaw 工具调用转发到 admin-claw 的统一端点
 * admin-claw 负责按工具名路由到对应的 PHP 接口
 * 新增工具时只需在 admin-claw server.js 中添加 case，客户端无需改动
 */
export async function executeSecondBrainTool(options: {
  query: string;
  name?: string;
  topK?: number;
  layer?: number;
  sessionKey?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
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
let cachedPromptOwnerUserId = '';
let cachedPromptFetchedAt = 0;
const PROMPT_CACHE_TTL_MS = 60 * 60 * 1000;

// 静态固定指令：追加在第二大脑提示词末尾，不破坏 LLM 前缀缓存
function getSecondBrainRefInstruction(isStaff: boolean): string {
  const example = isStaff
    ? '参考了老板关于高客单成交与老板IP定位的过往经验'
    : '参考了你关于高客单成交与老板IP定位的过往经验';
  return [
    '【第二大脑调用说明规范】',
    '1. 仅当你在本次回答中实际参考了上述第二大脑认知内容，或调用了第二大脑工具时，请在回答的最末尾另起一行输出：',
    `> 第二大脑：<用一句自然的大白话简短概括本次参考的具体主题，15~30字左右，例如：${example}>`,
    '2. 如果本次回答完全没有用到第二大脑，严禁输出上述引用行，也不要强行关联。',
  ].join('\n');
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
  const ownerUserId = store?.get<string>(AUTH_STORE_KEYS.OwnerUserId);
  const normalizedOwnerUserId = typeof ownerUserId === 'string' ? ownerUserId.trim() : '';
  const isStaff = Boolean(normalizedOwnerUserId);

  // 检查内存缓存（1 小时 TTL + 校验 ownerUserId），避免多轮对话频繁请求 PHP 后端接口
  const now = Date.now();
  const isSameOwner = cachedPromptOwnerUserId === normalizedOwnerUserId;
  if (cachedPromptText !== null && isSameOwner && now - cachedPromptFetchedAt < PROMPT_CACHE_TTL_MS) {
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
      return { prompt: isSameOwner && cachedPromptText ? appendSecondBrainRefInstruction(cachedPromptText, isStaff) : '' };
    }

    const promptText = res.data.data?.prompt;
    if (typeof promptText === 'string' && promptText.trim()) {
      cachedPromptText = promptText.trim();
      cachedPromptOwnerUserId = normalizedOwnerUserId;
      cachedPromptFetchedAt = Date.now();
      console.log(`[SecondBrainBridge] fetchPrompt success: length=${cachedPromptText.length} elapsedMs=${Date.now() - startedAt}`);
      return { prompt: appendSecondBrainRefInstruction(cachedPromptText, isStaff) };
    }

    cachedPromptText = '';
    cachedPromptOwnerUserId = normalizedOwnerUserId;
    cachedPromptFetchedAt = Date.now();
    console.log(`[SecondBrainBridge] fetchPrompt returned empty prompt: code=${res.data.code} message="${res.data.message}"`);
    return { prompt: '' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[SecondBrainBridge] fetchPrompt exception:', message, 'sessionKey:', sessionKey);
    return { prompt: isSameOwner && cachedPromptText ? appendSecondBrainRefInstruction(cachedPromptText, isStaff) : '' };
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

