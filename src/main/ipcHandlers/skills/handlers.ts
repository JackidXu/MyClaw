import fs from 'node:fs';
import path from 'node:path';

import { dialog, ipcMain } from 'electron';

import {
  ImportConflictStrategy,
  SkillEvolveErrorCode,
  SkillEvolveStatus,
  SkillIpcChannel,
} from '../../../shared/skills/constants';
import type { CoworkMessage } from '../../coworkStore';
import { mainHttpClient } from '../../libs/mainHttpClient';
import {
  adaptSkillImportToSkillManager,
  packSkillArchive,
  readSkillArchive,
  tryReadSkillArchive,
} from '../../libs/resourceArchive';
import { updatePluginSkillIdsFromReport } from '../../skills';
import { evolveSkillFromTurn } from '../../skills/skillEvolveService';
import type { SkillManager } from '../../skills/skillManager';

export interface SkillHandlerDeps {
  getSkillManager: () => SkillManager;
  getTurnMessagesByAnchor?: (sessionId: string, anchorMessageId: string) => CoworkMessage[];
  getOpenClawRuntimeAdapter: () => {
    connectGatewayIfNeeded: () => Promise<void>;
    getGatewayClient: () => {
      request: <T = Record<string, unknown>>(
        method: string,
        params?: unknown,
        opts?: { timeoutMs?: number },
      ) => Promise<T>;
    } | null;
    runOneShotTextPrompt?: (options: {
      sourceSessionId: string;
      prompt: string;
      timeoutMs?: number;
    }) => Promise<string>;
  } | null;
}

export function registerSkillHandlers(deps: SkillHandlerDeps): void {
  const { getSkillManager, getOpenClawRuntimeAdapter, getTurnMessagesByAnchor } = deps;

  ipcMain.handle('skills:list', () => {
    try {
      const skills = getSkillManager().listSkills();
      return { success: true, skills };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to load skills',
      };
    }
  });

  ipcMain.handle('skills:setEnabled', async (_event, options: { id: string; enabled: boolean }) => {
    try {
      const skills = getSkillManager().setSkillEnabled(options.id, options.enabled);
      // Best-effort sync to OpenClaw
      try {
        const adapter = getOpenClawRuntimeAdapter();
        if (adapter) {
          await adapter.connectGatewayIfNeeded();
          const client = adapter.getGatewayClient();
          if (client) {
            await client.request(
              'skills.update',
              { skillKey: options.id, enabled: options.enabled },
              { timeoutMs: 10_000 },
            );
          }
        }
      } catch (ocError) {
        console.warn('[skills] Failed to sync enabled state to OpenClaw:', ocError);
      }
      return { success: true, skills };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update skill',
      };
    }
  });

  ipcMain.handle('skills:delete', async (_event, id: string) => {
    try {
      // Only the skill's own directory is removed. Files inside it come from the
      // installed package, so they must never name anything else to delete.
      const skills = await getSkillManager().deleteSkill(id);
      return { success: true, skills };
    } catch (error) {
      console.error('[skills] Failed to delete skill:', id, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete skill',
      };
    }
  });

  ipcMain.handle('skills:download', async (_event, source: string) => {
    return getSkillManager().downloadSkill(source);
  });

  ipcMain.handle('skills:upgrade', async (_event, skillId: string, downloadUrl: string) => {
    return getSkillManager().upgradeSkill(skillId, downloadUrl);
  });

  ipcMain.handle('skills:confirmInstall', async (_event, pendingId: string, action: string) => {
    const validActions = ['install', 'installDisabled', 'cancel'];
    if (!validActions.includes(action)) {
      return { success: false, error: 'Invalid action' };
    }
    return getSkillManager().confirmPendingInstall(
      pendingId,
      action as 'install' | 'installDisabled' | 'cancel',
    );
  });

  ipcMain.handle('skills:getRoot', () => {
    try {
      const root = getSkillManager().getSkillsRoot();
      return { success: true, path: root };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to resolve skills root',
      };
    }
  });

  ipcMain.handle('skills:autoRoutingPrompt', () => {
    try {
      const prompt = getSkillManager().buildAutoRoutingPrompt();
      return { success: true, prompt };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to build auto-routing prompt',
      };
    }
  });

  ipcMain.handle('skills:getConfig', (_event, skillId: string) => {
    return getSkillManager().getSkillConfig(skillId);
  });

  ipcMain.handle('skills:setConfig', (_event, skillId: string, config: Record<string, string>) => {
    return getSkillManager().setSkillConfig(skillId, config);
  });

  ipcMain.handle('skills:getEmailAccountsConfig', (_event, skillId: string) => {
    return getSkillManager().getEmailAccountsConfig(skillId);
  });

  ipcMain.handle('skills:setEmailAccountsConfig', (_event, skillId: string, config: Parameters<SkillManager['setEmailAccountsConfig']>[1]) => {
    return getSkillManager().setEmailAccountsConfig(skillId, config);
  });

  ipcMain.handle('skills:testEmailAccountConnectivity', async (
    _event,
    skillId: string,
    account: Parameters<SkillManager['testEmailAccountConnectivity']>[1]
  ) => {
    return getSkillManager().testEmailAccountConnectivity(skillId, account);
  });

  ipcMain.handle('skills:testEmailConnectivity', async (
    _event,
    skillId: string,
    config: Record<string, string>
  ) => {
    return getSkillManager().testEmailConnectivity(skillId, config);
  });

  ipcMain.handle('skills:fetchMarketplace', async () => {
    try {
      const res = await mainHttpClient.admin.get('/api/skills');
      if (!res.ok) {
        throw new Error(res.error || `HTTP ${res.status}`);
      }
      const rawData = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
      return { success: true, data: rawData };
    } catch (error) {
      console.error('[SkillMarketplace] fetch failed:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Failed to fetch skill marketplace' };
    }
  });

  ipcMain.handle('skills:detectFromOpenClaw', async () => {
    try {
      const adapter = getOpenClawRuntimeAdapter();
      if (!adapter) {
        return { skills: [], error: 'OpenClaw runtime not available' };
      }
      await adapter.connectGatewayIfNeeded();
      const client = adapter.getGatewayClient();
      if (!client) {
        return { skills: [], error: 'Gateway client not connected' };
      }
      const report = await client.request<{ skills: Array<Record<string, unknown>> }>(
        'skills.status',
        {},
        { timeoutMs: 10_000 },
      );
      const sm = getSkillManager();
      updatePluginSkillIdsFromReport(sm, report as any);
      return sm.detectSkillsFromOpenClaw(report as any);
    } catch (error) {
      return { skills: [], error: error instanceof Error ? error.message : 'Detection failed' };
    }
  });

  ipcMain.handle('skills:syncFromOpenClaw', async () => {
    try {
      const adapter = getOpenClawRuntimeAdapter();
      if (!adapter) {
        return { synced: [], error: 'OpenClaw runtime not available' };
      }
      await adapter.connectGatewayIfNeeded();
      const client = adapter.getGatewayClient();
      if (!client) {
        return { synced: [], error: 'Gateway client not connected' };
      }
      const report = await client.request<{ skills: Array<Record<string, unknown>> }>(
        'skills.status',
        {},
        { timeoutMs: 10_000 },
      );
      const sm = getSkillManager();
      updatePluginSkillIdsFromReport(sm, report as any);
      return sm.syncSkillsFromOpenClaw(report as any);
    } catch (error) {
      return { synced: [], error: error instanceof Error ? error.message : 'Sync failed' };
    }
  });

  ipcMain.handle('skills:refreshPluginSkillIds', async () => {
    try {
      const adapter = getOpenClawRuntimeAdapter();
      if (!adapter) {
        return { success: false, error: 'OpenClaw runtime not available' };
      }
      await adapter.connectGatewayIfNeeded();
      const client = adapter.getGatewayClient();
      if (!client) {
        return { success: false, error: 'Gateway client not connected' };
      }
      const report = await client.request<{ skills: Array<Record<string, unknown>> }>(
        'skills.status',
        {},
        { timeoutMs: 10_000 },
      );
      const sm = getSkillManager();
      updatePluginSkillIdsFromReport(sm, report as any);
      return { success: true, pluginSkillIds: [...sm.getPluginSkillIds()] };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Refresh failed' };
    }
  });

  // 导出单个自定义技能为 ZIP
  ipcMain.handle(SkillIpcChannel.ExportCustom, async (_event, skillId: string) => {
    try {
      const sm = getSkillManager();
      const skill = sm.listSkills().find((item) => item.id === skillId);
      if (!skill) {
        return { success: false, error: '未找到指定技能' };
      }
      if (skill.isBuiltIn || skill.isOfficial) {
        return { success: false, error: '仅支持导出自定义技能（不包含内置和官方市场技能）' };
      }
      const skillsRoot = sm.getSkillsRoot();
      const skillDir = path.join(skillsRoot, skill.id);
      if (!fs.existsSync(skillDir)) {
        return { success: false, error: '技能目录不存在' };
      }
      const defaultFileName = `${skill.id}.heyclaw-skill.zip`;
      const saveResult = await dialog.showSaveDialog({
        title: '导出自定义技能',
        defaultPath: defaultFileName,
        filters: [{ name: 'HeyClaw 技能包', extensions: ['zip'] }],
      });
      if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, canceled: true };
      }
      const buffer = await packSkillArchive({
        skillDir,
        skillId: skill.id,
        skillName: skill.name,
        skillDescription: skill.description,
      });
      fs.writeFileSync(saveResult.filePath, buffer);
      return { success: true, filePath: saveResult.filePath };
    } catch (error) {
      console.error('[skills] Failed to export custom skill:', skillId, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : '导出技能失败',
      };
    }
  });

  // 选择或接收 ZIP 路径并检查是否为 HeyClaw 自定义技能导出包（含本地同名/同 ID 冲突检测）
  ipcMain.handle(SkillIpcChannel.ImportCustomInspect, async (_event, inputFilePath?: string) => {
    try {
      let filePath = inputFilePath;
      if (!filePath) {
        const openResult = await dialog.showOpenDialog({
          title: '导入自定义技能',
          properties: ['openFile'],
          filters: [{ name: 'HeyClaw 技能包', extensions: ['zip'] }],
        });
        if (openResult.canceled || openResult.filePaths.length === 0) {
          return { success: false, canceled: true };
        }
        filePath = openResult.filePaths[0];
      }
      const archive = await tryReadSkillArchive(filePath);
      if (!archive) {
        return { success: true, isHeyClawPackage: false, filePath };
      }
      const { manifest } = archive;
      const sm = getSkillManager();
      const existing = sm.listSkills().find(
        (item) => item.id === manifest.skill.id || item.name === manifest.skill.name,
      );
      return {
        success: true,
        isHeyClawPackage: true,
        filePath,
        manifest,
        conflict: existing
          ? {
              existingId: existing.id,
              existingName: existing.name,
              isBuiltIn: Boolean(existing.isBuiltIn),
            }
          : null,
      };
    } catch (error) {
      console.error('[skills] Failed to inspect skill archive:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : '解析技能包失败',
      };
    }
  });

  // 执行自定义技能导入（按用户选择的冲突策略）
  ipcMain.handle(
    SkillIpcChannel.ImportCustomCommit,
    async (
      _event,
      options: { filePath: string; strategy: ImportConflictStrategy },
    ) => {
      try {
        if (options.strategy === ImportConflictStrategy.Skip) {
          return { success: true, skipped: true };
        }
        const { zip, manifest, zipPrefix } = await readSkillArchive(options.filePath);
        const sm = getSkillManager();
        const existingSkills = sm.listSkills();
        const result = await adaptSkillImportToSkillManager({
          skillManager: sm,
          zip,
          zipPrefix,
          skillId: manifest.skill.id,
          skillName: manifest.skill.name,
          existingSkills,
          strategy: options.strategy,
          rejectBuiltInOverwrite: true,
        });
        if (!result.success) {
          return { success: false, error: result.error || '导入技能失败' };
        }
        return {
          success: true,
          importedSkillId: result.targetSkillId,
          auditReport: result.auditReport,
          pendingInstallId: result.pendingInstallId,
          skills: result.skills,
        };
      } catch (error) {
        console.error('[skills] Failed to commit skill import:', error);
        return {
          success: false,
          error: error instanceof Error ? error.message : '导入技能失败',
        };
      }
    },
  );

  // 从单轮对话执行轨迹提炼自定义 Skill 并写入 userData/SKILLs
  ipcMain.handle(
    SkillIpcChannel.EvolveFromMessage,
    async (
      _event,
      options: { sessionId: string; messageId: string },
    ) => {
      const sessionId = typeof options?.sessionId === 'string' ? options.sessionId.trim() : '';
      const messageId = typeof options?.messageId === 'string' ? options.messageId.trim() : '';
      if (!sessionId || !messageId) {
        return {
          success: false,
          status: SkillEvolveStatus.Failed,
          errorCode: SkillEvolveErrorCode.InvalidRequest,
          error: 'Missing sessionId or messageId.',
        };
      }

      const adapter = getOpenClawRuntimeAdapter();
      if (!adapter || typeof adapter.runOneShotTextPrompt !== 'function') {
        return {
          success: false,
          status: SkillEvolveStatus.Failed,
          errorCode: SkillEvolveErrorCode.RuntimeUnavailable,
          error: 'OpenClaw runtime is unavailable.',
        };
      }

      if (!getTurnMessagesByAnchor) {
        return {
          success: false,
          status: SkillEvolveStatus.Failed,
          errorCode: SkillEvolveErrorCode.HistoryUnavailable,
          error: 'Conversation history reader is unavailable.',
        };
      }

      const turnMessages = getTurnMessagesByAnchor(sessionId, messageId);
      const sm = getSkillManager();
      const result = await evolveSkillFromTurn({
        sessionId,
        turnMessages,
        skillsRoot: sm.getSkillsRoot(),
        existingSkillIds: sm.listSkills().map(item => item.id),
        runOneShotTextPrompt: (promptOptions) => adapter.runOneShotTextPrompt!(promptOptions),
      });

      if (result.status !== SkillEvolveStatus.Success) {
        return {
          success: false,
          status: result.status,
          errorCode: result.errorCode,
          riskLevel: result.riskLevel,
          error: result.error,
        };
      }

      return {
        success: true,
        status: result.status,
        skillId: result.skillId,
        skillName: result.skillName,
        description: result.description,
        riskLevel: result.riskLevel,
        skills: sm.listSkills(),
      };
    },
  );
}
