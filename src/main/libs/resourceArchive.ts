import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import JSZip from 'jszip';

import { ImportConflictStrategy, ResourceArchiveKind } from '../../shared/skills/constants';
import type { SkillManager } from '../skills/skillManager';
import type { SkillSecurityReport } from './skillSecurity/skillSecurityTypes';

export const ARCHIVE_FORMAT_VERSION = 1;

export interface ExportedExpertPayload {
  name: string;
  description: string;
  identity: string;
  systemPrompt: string;
  avatar?: string;
  department?: string;
  level?: string;
  model?: string;
  skillIds: string[];
  subagentAllowAgentIds?: string[];
}

export interface ExpertArchiveManifest {
  kind: typeof ResourceArchiveKind.Expert;
  version: number;
  exportedAt: string;
  expert: ExportedExpertPayload;
  bundledSkills: Array<{
    id: string;
    name: string;
  }>;
}

export interface SkillArchiveManifest {
  kind: typeof ResourceArchiveKind.Skill;
  version: number;
  exportedAt: string;
  skill: {
    id: string;
    name: string;
    description?: string;
  };
}

/** 递归将目录添加到 JSZip 的指定前缀下 */
function appendDirToZip(zip: JSZip, sourceDir: string, zipPrefix: string): void {
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(sourceDir, entry.name);
    const entryPath = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      appendDirToZip(zip, fullPath, entryPath);
    } else if (entry.isFile()) {
      zip.file(entryPath, fs.readFileSync(fullPath));
    }
  }
}

/** 将单个自定义技能目录打包为 ZIP Buffer */
export async function packSkillArchive(params: {
  skillDir: string;
  skillId: string;
  skillName: string;
  skillDescription?: string;
}): Promise<Buffer> {
  const zip = new JSZip();
  const manifest: SkillArchiveManifest = {
    kind: ResourceArchiveKind.Skill,
    version: ARCHIVE_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    skill: {
      id: params.skillId,
      name: params.skillName,
      description: params.skillDescription,
    },
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  appendDirToZip(zip, params.skillDir, params.skillId);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** 将自定义专家及其关联的自定义技能打包为 ZIP Buffer */
export async function packExpertArchive(params: {
  expert: ExportedExpertPayload;
  bundledSkills: Array<{ id: string; name: string; dir: string }>;
}): Promise<Buffer> {
  const zip = new JSZip();
  const manifest: ExpertArchiveManifest = {
    kind: ResourceArchiveKind.Expert,
    version: ARCHIVE_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    expert: params.expert,
    bundledSkills: params.bundledSkills.map((s) => ({ id: s.id, name: s.name })),
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  for (const skill of params.bundledSkills) {
    if (fs.existsSync(skill.dir)) {
      appendDirToZip(zip, skill.dir, `skills/${skill.id}`);
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** 读取并解析技能 ZIP 包（若为 HeyClaw 导出包返回 manifest 与目录前缀，否则返回 null） */
export async function tryReadSkillArchive(filePath: string): Promise<{
  zip: JSZip;
  manifest: SkillArchiveManifest;
  zipPrefix: string;
} | null> {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) return null;
  let parsed: Partial<SkillArchiveManifest>;
  try {
    parsed = JSON.parse(await manifestEntry.async('string')) as Partial<SkillArchiveManifest>;
  } catch {
    return null;
  }
  if (parsed.kind !== ResourceArchiveKind.Skill || !parsed.skill?.id) {
    return null;
  }
  const idPrefix = `${parsed.skill.id}/`;
  const hasIdPrefix = Object.keys(zip.files).some((name) => name.startsWith(idPrefix));
  const zipPrefix = hasIdPrefix ? parsed.skill.id : 'skill';
  return { zip, manifest: parsed as SkillArchiveManifest, zipPrefix };
}

/** 读取并解析技能 ZIP 包 */
export async function readSkillArchive(filePath: string): Promise<{
  zip: JSZip;
  manifest: SkillArchiveManifest;
  zipPrefix: string;
}> {
  const parsed = await tryReadSkillArchive(filePath);
  if (!parsed) {
    throw new Error('不是有效的自定义技能导出包');
  }
  return parsed;
}

/** 读取并解析专家 ZIP 包 */
export async function readExpertArchive(filePath: string): Promise<{
  zip: JSZip;
  manifest: ExpertArchiveManifest;
}> {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const manifestEntry = zip.file('manifest.json');
  if (!manifestEntry) {
    throw new Error('压缩包中缺少 manifest.json');
  }
  const parsed = JSON.parse(await manifestEntry.async('string')) as Partial<ExpertArchiveManifest>;
  if (parsed.kind !== ResourceArchiveKind.Expert || !parsed.expert?.name) {
    throw new Error('不是有效的自定义专家导出包');
  }
  return { zip, manifest: parsed as ExpertArchiveManifest };
}

/**
 * 将自定义导出包中的单个技能前缀重新打包为标准有道技能 ZIP 临时文件（顶层目录为 folderName），
 * 以便直接交给 SkillManager.downloadSkill / upgradeSkill 走官方解压、安全扫描与挂起确认流。
 */
export async function writeSkillPrefixToTempZip(
  zip: JSZip,
  prefix: string,
  folderName: string,
): Promise<{ tempZipPath: string; fileCount: number }> {
  const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
  const tempZip = new JSZip();
  let fileCount = 0;

  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.startsWith(normalizedPrefix)) continue;
    const relativePath = entry.name.slice(normalizedPrefix.length);
    if (!relativePath || relativePath.includes('..')) continue;
    // 统一用 POSIX 分隔符并做绝对路径防穿越校验
    const normalizedRel = path.posix.normalize(relativePath.replace(/\\/g, '/'));
    if (normalizedRel.startsWith('..') || path.posix.isAbsolute(normalizedRel)) {
      throw new Error(`检测到非法路径: ${entry.name}`);
    }
    const content = await entry.async('nodebuffer');
    tempZip.file(`${folderName}/${normalizedRel}`, content);
    fileCount += 1;
  }

  const buffer = await tempZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heyclaw-import-adapt-'));
  const tempZipPath = path.join(tempDir, `${folderName}.zip`);
  fs.writeFileSync(tempZipPath, buffer);
  return { tempZipPath, fileCount };
}

/** 生成不冲突的技能目录 ID（例如 my-skill-copy, my-skill-copy-2） */
export function resolveCopySkillId(baseId: string, exists: (id: string) => boolean): string {
  const safeBase = baseId.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-') || 'custom-skill';
  let candidate = `${safeBase}-copy`;
  let index = 2;
  while (exists(candidate)) {
    candidate = `${safeBase}-copy-${index}`;
    index += 1;
  }
  return candidate;
}

/** 生成不冲突的名称（例如 测试 -> 测试 (副本)） */
export function resolveCopyName(baseName: string, exists: (name: string) => boolean): string {
  let candidate = `${baseName} (副本)`;
  let index = 2;
  while (exists(candidate)) {
    candidate = `${baseName} (副本 ${index})`;
    index += 1;
  }
  return candidate;
}

export interface AdaptSkillImportOptions {
  skillManager: SkillManager;
  zip: JSZip;
  zipPrefix: string;
  skillId: string;
  /** 可选：用于单技能导入时兼容“仅同名、不同 ID”的冲突定位与覆盖 */
  skillName?: string;
  existingSkills: Array<{ id: string; name?: string; isBuiltIn?: boolean }>;
  strategy: ImportConflictStrategy;
  /** 内置技能冲突时：true 表示直接抛错（单技能导入），false 表示跳过保留原引用（专家随包导入） */
  rejectBuiltInOverwrite?: boolean;
}

export interface AdaptSkillImportResult {
  success: boolean;
  targetSkillId: string;
  skippedBuiltIn?: boolean;
  skills?: ReturnType<SkillManager['listSkills']>;
  auditReport?: SkillSecurityReport;
  pendingInstallId?: string;
  error?: string;
}

/**
 * 技能导入薄适配层：
 * 1. 计算冲突处理后的目标 skillId（新建 / 副本 / 覆盖）并保护内置技能；
 * 2. 将包内技能适配为标准顶层目录 ZIP 临时文件；
 * 3. 直接委托给 SkillManager.downloadSkill 或 upgradeSkill（完整复用安全扫描与 pendingInstalls 挂起确认流）。
 */
export async function adaptSkillImportToSkillManager(
  options: AdaptSkillImportOptions,
): Promise<AdaptSkillImportResult> {
  const existingIds = new Set(options.existingSkills.map((item) => item.id));
  const conflictSkill = options.existingSkills.find((item) => item.id === options.skillId)
    || (options.skillName
      ? options.existingSkills.find((item) => item.name === options.skillName)
      : undefined);
  let targetSkillId = options.skillId;
  let isOverwrite = false;

  if (conflictSkill) {
    if (options.strategy === ImportConflictStrategy.Copy) {
      targetSkillId = existingIds.has(options.skillId)
        ? resolveCopySkillId(options.skillId, (id) => existingIds.has(id))
        : options.skillId;
    } else if (options.strategy === ImportConflictStrategy.Overwrite) {
      if (conflictSkill.isBuiltIn) {
        if (options.rejectBuiltInOverwrite) {
          return {
            success: false,
            targetSkillId: conflictSkill.id,
            error: '不能覆盖内置技能，请选择新建副本',
          };
        }
        return {
          success: true,
          targetSkillId: conflictSkill.id,
          skippedBuiltIn: true,
        };
      }
      targetSkillId = conflictSkill.id;
      isOverwrite = true;
    }
  }

  let tempZipPath: string | null = null;
  try {
    const packed = await writeSkillPrefixToTempZip(options.zip, options.zipPrefix, targetSkillId);
    tempZipPath = packed.tempZipPath;
    if (packed.fileCount === 0) {
      return {
        success: false,
        targetSkillId,
        error: '技能包内没有可导入的文件',
      };
    }

    const result = isOverwrite
      ? await options.skillManager.upgradeSkill(targetSkillId, tempZipPath)
      : await options.skillManager.downloadSkill(tempZipPath);

    return {
      success: result.success,
      targetSkillId,
      skills: result.skills,
      auditReport: result.auditReport,
      pendingInstallId: result.pendingInstallId,
      error: result.error,
    };
  } finally {
    if (tempZipPath) {
      fs.rmSync(path.dirname(tempZipPath), { recursive: true, force: true });
    }
  }
}
