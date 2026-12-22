import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import yaml from 'js-yaml';

import { SkillEvolveErrorCode, SkillEvolveStatus } from '../../shared/skills/constants';
import type { CoworkMessage, CoworkMessageMetadata } from '../coworkStore';
import { scanSkillSecurity } from '../libs/skillSecurity/skillSecurityScanner';
import type { SecurityRiskLevel } from '../libs/skillSecurity/skillSecurityTypes';
import { loadSkillFrontmatterYaml } from './skillFrontmatter';

const MAX_ITEM_CHARS = 3_000;
const MAX_TRACE_CHARS = 24_000;
const MAX_SKILL_ID_LENGTH = 48;
const MAX_SKILL_NAME_LENGTH = 60;
const MAX_SKILL_DESCRIPTION_LENGTH = 400;
const MAX_SKILL_BODY_CHARS = 20_000;
const EVOLVE_TIMEOUT_MS = 90_000;
const DEFAULT_SKILL_ID = 'evolved-skill';
const SKILL_FILE_NAME = 'SKILL.md';

export interface EvolveSkillFromTurnInput {
  sessionId: string;
  turnMessages: CoworkMessage[];
  skillsRoot: string;
  existingSkillIds: string[];
  runOneShotTextPrompt: (options: {
    sourceSessionId: string;
    prompt: string;
    timeoutMs?: number;
  }) => Promise<string>;
}

export interface EvolveSkillResult {
  status: SkillEvolveStatus;
  errorCode?: SkillEvolveErrorCode;
  skillId?: string;
  skillName?: string;
  description?: string;
  riskLevel?: SecurityRiskLevel;
  error?: string;
}

class SkillEvolveError extends Error {
  constructor(
    readonly code: SkillEvolveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SkillEvolveError';
  }
}

interface ParsedSkillDraft {
  id: string;
  name: string;
  description: string;
  body: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

/** 截断超长文本，保留头尾关键信息。 */
function truncateText(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const head = Math.floor(maxChars * 0.7);
  const tail = Math.max(0, maxChars - head - 32);
  return `${trimmed.slice(0, head)}\n...[truncated ${trimmed.length - head - tail} chars]...\n${trimmed.slice(trimmed.length - tail)}`;
}

/** 对轨迹文本做基础脱敏：隐藏常见密钥与本机绝对用户目录。 */
function redactSensitiveText(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1<REDACTED>')
    .replace(/\b(sk-[A-Za-z0-9_-]{16,})\b/g, '<REDACTED_API_KEY>')
    .replace(/\b(AKIA[0-9A-Z]{16})\b/g, '<REDACTED_ACCESS_KEY>')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g, '<REDACTED_TOKEN>')
    .replace(/\b(xox[baprs]-[A-Za-z0-9-]{16,})\b/g, '<REDACTED_TOKEN>')
    .replace(/\/Users\/[^/\s"'`]+/g, '<LOCAL_USER_DIR>')
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'`]+/g, '<LOCAL_USER_DIR>');
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** 将单轮执行轨迹格式化为适合提炼的紧凑文本。 */
function formatTurnTrace(turnMessages: CoworkMessage[]): string {
  const sections: string[] = [];

  for (const msg of turnMessages) {
    const metadata = (msg.metadata ?? {}) as CoworkMessageMetadata;
    if (msg.type === 'assistant' && metadata.isThinking) {
      continue;
    }

    if (msg.type === 'user') {
      const content = redactSensitiveText(truncateText(msg.content || '', MAX_ITEM_CHARS));
      if (content) {
        sections.push(`[USER]\n${content}`);
      }
      continue;
    }

    if (msg.type === 'assistant') {
      const content = redactSensitiveText(truncateText(msg.content || '', MAX_ITEM_CHARS));
      if (content) {
        sections.push(`[ASSISTANT]\n${content}`);
      }
      continue;
    }

    if (msg.type === 'tool_use') {
      const toolName = typeof metadata.toolName === 'string' && metadata.toolName.trim()
        ? metadata.toolName.trim()
        : 'unknown_tool';
      const inputRaw = metadata.toolInput !== undefined ? safeStringify(metadata.toolInput) : (msg.content || '');
      const inputText = redactSensitiveText(truncateText(inputRaw, MAX_ITEM_CHARS));
      sections.push(`[TOOL_CALL: ${toolName}]\n${inputText}`);
      continue;
    }

    if (msg.type === 'tool_result') {
      const toolName = typeof metadata.toolName === 'string' && metadata.toolName.trim()
        ? metadata.toolName.trim()
        : '';
      const resultRaw = metadata.toolResult !== undefined ? safeStringify(metadata.toolResult) : (msg.content || '');
      const resultText = redactSensitiveText(truncateText(resultRaw, MAX_ITEM_CHARS));
      const label = metadata.isError ? 'TOOL_ERROR' : 'TOOL_RESULT';
      const header = toolName ? `${label}: ${toolName}` : label;
      if (resultText) {
        sections.push(`[${header}]\n${resultText}`);
      }
    }
  }

  const joined = sections.join('\n\n');
  if (joined.length <= MAX_TRACE_CHARS) {
    return joined;
  }

  // 超长时优先保留首部（用户请求）和尾部（最终产物/回复）。
  const head = Math.floor(MAX_TRACE_CHARS * 0.45);
  const tail = MAX_TRACE_CHARS - head - 64;
  return `${joined.slice(0, head)}\n\n...[middle trace truncated ${joined.length - head - tail} chars]...\n\n${joined.slice(joined.length - tail)}`;
}

/** 构造要求模型输出纯 JSON 技能草稿的提示词。 */
function buildEvolvePrompt(traceText: string): string {
  return [
    '你是一个 AI Agent 技能（SKILL.md）提炼专家。',
    '请把下面这一轮任务的实际执行轨迹，提炼为一个可复用、通用、高质量的 Skill。',
    '',
    '严格要求：',
    '1. 不要调用任何工具，不要读写任何文件，直接输出一段合法的 JSON 对象，不要包含额外解释文字。',
    '2. JSON 字段必须严格为：',
    '   - "id": 英文 kebab-case 标识（仅小写字母、数字和短横线，长度 4-40，例如 "weekly-report-generator"）',
    '   - "name": 简短清晰的中文或英文技能名称（不超过 40 字）',
    '   - "description": 清晰的触发描述（说明这个技能做什么、以及用户在什么场景/表述下应该自动使用它；不要太宽泛，便于后续自动路由命中）',
    '   - "body": Markdown 正文（不含 YAML frontmatter），包含：目标说明、输入参数/前提条件、标准化执行步骤（含关键工具使用方式与顺序）、注意事项与常见避坑点、输出要求',
    '3. 必须去硬编码和脱敏：把本次任务中出现的一次性文件名、具体临时路径、个人素材名、账号或密钥抽象成参数占位说明（例如 `<input_file>`、`<output_dir>`）。',
    '4. 保留真正让本次任务做对的关键步骤、检查点与工具策略；删掉无意义的试错废话。',
    '5. 若轨迹使用中文，正文使用中文；长度精炼实用，不超过 400 行。',
    '',
    '本轮执行轨迹如下：',
    '<execution_trace>',
    traceText,
    '</execution_trace>',
  ].join('\n');
}

/** 规范化为合法英文 kebab-case 目录名。 */
export function normalizeEvolvedSkillId(rawId: string): string {
  const cleaned = rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SKILL_ID_LENGTH)
    .replace(/-+$/g, '');
  return cleaned || DEFAULT_SKILL_ID;
}

/** 去除模型可能包裹的 Markdown 代码块并解析 JSON 对象。 */
export function parseEvolvedSkillDraft(rawText: string): ParsedSkillDraft {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new SkillEvolveError(SkillEvolveErrorCode.EmptyModelResponse, 'Model returned empty skill content.');
  }

  let jsonCandidate = trimmed;
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    jsonCandidate = fencedMatch[1].trim();
  } else {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      jsonCandidate = trimmed.slice(firstBrace, lastBrace + 1);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch (error) {
    throw new SkillEvolveError(
      SkillEvolveErrorCode.InvalidJson,
      `Invalid JSON in evolved skill draft: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!isRecord(parsed)) {
    throw new SkillEvolveError(
      SkillEvolveErrorCode.InvalidFormat,
      'Evolved skill draft must be a JSON object.',
    );
  }

  const rawId = typeof parsed.id === 'string' ? parsed.id : '';
  const name = typeof parsed.name === 'string' ? parsed.name.trim().slice(0, MAX_SKILL_NAME_LENGTH) : '';
  const description = typeof parsed.description === 'string'
    ? parsed.description.replace(/\s+/g, ' ').trim().slice(0, MAX_SKILL_DESCRIPTION_LENGTH)
    : '';
  let body = typeof parsed.body === 'string' ? parsed.body.trim() : '';

  // 若模型误带了 frontmatter，剥离之以便统一重建合法 frontmatter。
  if (body.startsWith('---')) {
    const endIdx = body.indexOf('\n---', 3);
    if (endIdx !== -1) {
      body = body.slice(endIdx + 4).trim();
    }
  }
  body = body.slice(0, MAX_SKILL_BODY_CHARS).trim();

  if (!name || !description || !body) {
    throw new SkillEvolveError(
      SkillEvolveErrorCode.MissingFields,
      'Evolved skill draft is missing required name, description, or body.',
    );
  }

  return {
    id: normalizeEvolvedSkillId(rawId || name),
    name,
    description,
    body,
  };
}

/** 构造合法 SKILL.md 并使用仓库统一的 frontmatter 解析器自检。 */
function buildSkillMarkdown(draft: ParsedSkillDraft, skillId: string): string {
  const frontmatter = yaml.dump(
    {
      name: draft.name,
      description: draft.description,
      version: '1.0.0',
    },
    { lineWidth: -1, noRefs: true },
  ).trim();

  const parsedCheck = loadSkillFrontmatterYaml(frontmatter);
  if (!isRecord(parsedCheck) || typeof parsedCheck.description !== 'string' || !parsedCheck.description.trim()) {
    throw new SkillEvolveError(
      SkillEvolveErrorCode.InvalidFrontmatter,
      `Generated skill "${skillId}" failed frontmatter validation.`,
    );
  }

  return `---\n${frontmatter}\n---\n\n${draft.body}\n`;
}

/** 重名时自动递增数字后缀（-2、-3...），另存为新技能。 */
export function resolveUniqueSkillId(
  baseId: string,
  skillsRoot: string,
  existingSkillIds: string[],
): string {
  const taken = new Set(existingSkillIds.map(id => id.trim().toLowerCase()));
  const isAvailable = (candidate: string): boolean => (
    !taken.has(candidate.toLowerCase()) && !fs.existsSync(path.join(skillsRoot, candidate))
  );

  if (isAvailable(baseId)) {
    return baseId;
  }
  let suffix = 2;
  while (suffix <= 999) {
    const suffixText = `-${suffix}`;
    const trimmedBase = baseId.slice(0, Math.max(1, MAX_SKILL_ID_LENGTH - suffixText.length)).replace(/-+$/g, '');
    const candidate = `${trimmedBase}${suffixText}`;
    if (isAvailable(candidate)) {
      return candidate;
    }
    suffix += 1;
  }
  return `${baseId.slice(0, MAX_SKILL_ID_LENGTH - 9)}-${Date.now().toString(36).slice(-8)}`;
}

/** 原子移动目录；跨分区时回退为复制后删除。 */
function moveDirectory(sourceDir: string, targetDir: string): void {
  try {
    fs.renameSync(sourceDir, targetDir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'EXDEV') throw error;
    fs.cpSync(sourceDir, targetDir, { recursive: true });
    fs.rmSync(sourceDir, { recursive: true, force: true });
  }
}

/** 将单轮执行轨迹提炼为自定义 Skill 并安全写入 userData/SKILLs。 */
export async function evolveSkillFromTurn(
  input: EvolveSkillFromTurnInput,
): Promise<EvolveSkillResult> {
  const traceText = formatTurnTrace(input.turnMessages);
  if (!traceText.trim()) {
    return {
      status: SkillEvolveStatus.EmptyTurn,
    };
  }

  let tempDir: string | null = null;
  try {
    const rawOutput = await input.runOneShotTextPrompt({
      sourceSessionId: input.sessionId,
      prompt: buildEvolvePrompt(traceText),
      timeoutMs: EVOLVE_TIMEOUT_MS,
    });

    const draft = parseEvolvedSkillDraft(rawOutput);
    fs.mkdirSync(input.skillsRoot, { recursive: true });
    const finalId = resolveUniqueSkillId(draft.id, input.skillsRoot, input.existingSkillIds);
    const markdown = buildSkillMarkdown(draft, finalId);

    tempDir = path.join(os.tmpdir(), `heyclaw-evolve-${randomUUID()}`);
    fs.mkdirSync(tempDir, { recursive: true });
    fs.writeFileSync(path.join(tempDir, SKILL_FILE_NAME), markdown, 'utf8');

    const report = await scanSkillSecurity(tempDir);
    if (report.riskLevel === 'high' || report.riskLevel === 'critical') {
      console.warn(
        `[SkillEvolve] Blocked evolved skill "${finalId}" due to security risk: ${report.riskLevel} (score=${report.riskScore})`,
      );
      return {
        status: SkillEvolveStatus.BlockedBySecurity,
        riskLevel: report.riskLevel,
      };
    }

    if (report.riskLevel !== 'safe') {
      console.warn(
        `[SkillEvolve] Evolved skill "${finalId}" passed with non-safe risk level: ${report.riskLevel} (score=${report.riskScore})`,
      );
    }

    const targetDir = path.join(input.skillsRoot, finalId);
    moveDirectory(tempDir, targetDir);
    tempDir = null;

    console.log(`[SkillEvolve] Created evolved skill "${finalId}" (${draft.name}) at ${targetDir}`);
    return {
      status: SkillEvolveStatus.Success,
      skillId: finalId,
      skillName: draft.name,
      description: draft.description,
      riskLevel: report.riskLevel,
    };
  } catch (error) {
    console.error('[SkillEvolve] Failed to evolve skill from turn:', error);
    return {
      status: SkillEvolveStatus.Failed,
      errorCode: error instanceof SkillEvolveError ? error.code : undefined,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (tempDir) {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch (cleanupError) {
        console.warn('[SkillEvolve] Failed to clean temp dir:', tempDir, cleanupError);
      }
    }
  }
}
