import fs from 'node:fs';
import path from 'node:path';

import { BrowserWindow, dialog, ipcMain, type WebContents } from 'electron';

import {
  AgentId,
  AgentIpcChannel,
  type AgentLegacyIdentityCleanupResult,
  AgentLegacyIdentityCleanupStatus,
  AgentSource,
} from '../../../shared/agent/constants';
import { parseAgentModelSelection } from '../../../shared/agent/modelSelection';
import { usageFailureCode, UsageOutcome, type UsageParams } from '../../../shared/analytics/usage';
import { ImportConflictStrategy } from '../../../shared/skills/constants';
import type { AgentManager } from '../../agentManager';
import type { Agent, CoworkStore, CreateAgentRequest, UpdateAgentRequest } from '../../coworkStore';
import type { IMGatewayManager } from '../../im';
import type { CoworkEngineRouter } from '../../libs/agentEngine';
import { pickChangedAgentPersona, writeAgentPersonaFiles } from '../../libs/agentPersonaFiles';
import { getExpertTeams, getPaidExperts } from '../../libs/expertStore';
import { cleanupLegacyAgentsMdIdentityBlockInWorkspace } from '../../libs/openclawAgentsMdIdentityMigration';
import {
  adaptSkillImportToSkillManager,
  packExpertArchive,
  readExpertArchive,
  resolveCopyName,
} from '../../libs/resourceArchive';
import type { SkillSecurityReport } from '../../libs/skillSecurity/skillSecurityTypes';
import type { SkillManager } from '../../skills/skillManager';

type SyncOpenClawConfig = (options: {
  reason: string;
  restartGatewayIfRunning?: boolean;
}) => Promise<{
  success: boolean;
  changed: boolean;
  error?: string;
}>;

export interface AgentHandlerDeps {
  reportPresetPreparation?: (fields: UsageParams) => void;
  getAgentManager: () => AgentManager;
  getSkillManager?: () => SkillManager;
  getCoworkStore: () => CoworkStore;
  getCoworkEngineRouter: () => CoworkEngineRouter;
  getIMGatewayManager: () => IMGatewayManager | null;
  refreshImSessionWorkingDirectoriesForAgent: (agentId: string) => number;
  resolveAgentWorkspacePath: (agentId: string) => string;
  resolveDefaultAgentModelRef: () => string;
  deleteAgentWithRuntime: (agentId: string, commitLocalDeletion: () => boolean) => Promise<boolean>;
  syncOpenClawConfig: SyncOpenClawConfig;
}

const buildLegacyIdentityCleanupFailure = (
  error: unknown,
): Extract<AgentLegacyIdentityCleanupResult, { status: typeof AgentLegacyIdentityCleanupStatus.Failed }> => ({
  status: AgentLegacyIdentityCleanupStatus.Failed,
  error: error instanceof Error ? error.message : String(error),
});

async function cleanupLegacyIdentityBlockForAgent(
  agentId: string,
  deps: Pick<
    AgentHandlerDeps,
    'getAgentManager' | 'resolveAgentWorkspacePath' | 'syncOpenClawConfig'
  >,
): Promise<AgentLegacyIdentityCleanupResult> {
  if (agentId !== AgentId.Main && deps.getAgentManager().getAgent(agentId) === null) {
    return buildLegacyIdentityCleanupFailure(`Agent ${agentId} not found`);
  }

  const syncResult = await deps.syncOpenClawConfig({ reason: 'agent-identity-cleanup-prereq' });
  if (!syncResult.success) {
    return buildLegacyIdentityCleanupFailure(syncResult.error || 'OpenClaw config sync failed before cleanup.');
  }

  const workspacePath = deps.resolveAgentWorkspacePath(agentId);
  const result = cleanupLegacyAgentsMdIdentityBlockInWorkspace(workspacePath);
  if (result.status === AgentLegacyIdentityCleanupStatus.Cleaned) {
    console.log(
      `[OpenClaw] Cleaned legacy AGENTS.md identity block for agent ${agentId}; backup=${result.backupPath}`,
    );
  } else if (result.status === AgentLegacyIdentityCleanupStatus.Failed) {
    console.warn(
      `[OpenClaw] Failed to clean legacy AGENTS.md identity block for agent ${agentId}: ${result.error}`,
    );
  }
  return result;
}

/**
 * Config sync only seeds missing persona files, so a new agent writes its own:
 * a workspace left behind by a deleted agent with the same ID must not supply
 * the new agent's persona.
 */
function writeNewAgentPersonaFiles(
  agent: Agent,
  resolveAgentWorkspacePath: AgentHandlerDeps['resolveAgentWorkspacePath'],
): void {
  try {
    writeAgentPersonaFiles(resolveAgentWorkspacePath(agent.id), pickChangedAgentPersona(null, agent));
  } catch (error) {
    console.warn(`[Agents] Failed to write persona files for new agent ${agent.id}:`, error);
  }
}

/** Lets other windows (e.g. the desktop companion's composer) reload agents after a change. */
function notifyAgentsChanged(sender: WebContents): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.webContents.id === sender.id) continue;
    win.webContents.send(AgentIpcChannel.Changed);
  }
}

export function registerAgentHandlers(deps: AgentHandlerDeps): void {
  const {
    getAgentManager,
    getCoworkStore,
    getCoworkEngineRouter,
    getIMGatewayManager,
    refreshImSessionWorkingDirectoriesForAgent,
    resolveAgentWorkspacePath,
    resolveDefaultAgentModelRef,
    syncOpenClawConfig,
  } = deps;

  ipcMain.handle(AgentIpcChannel.List, async () => {
    try {
      const agents = getAgentManager().listAgents();
      return { success: true, agents };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to list agents',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.Get, async (_event, id: string) => {
    try {
      const agent = getAgentManager().getAgent(id);
      return { success: true, agent };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get agent',
      };
    }
  });

  ipcMain.handle(
    AgentIpcChannel.Create,
    async (event, request: CreateAgentRequest) => {
      try {
        const agent = getAgentManager().createAgent(request, resolveDefaultAgentModelRef());
        writeNewAgentPersonaFiles(agent, resolveAgentWorkspacePath);
        syncOpenClawConfig({ reason: 'agent-created' }).catch(err => {
          console.error('[OpenClaw] config sync after agent-created failed:', err);
        });
        notifyAgentsChanged(event.sender);
        return { success: true, agent };
      } catch (error) {
        console.error('[Agents] Failed to create agent:', error);
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to create agent',
        };
      }
    },
  );

  ipcMain.handle(
    AgentIpcChannel.Update,
    async (event, id: string, updates: UpdateAgentRequest) => {
      try {
        const previousAgent = getAgentManager().getAgent(id);
        const previousWorkingDirectory = previousAgent?.workingDirectory?.trim() || '';
        const nextWorkingDirectory = updates.workingDirectory?.trim() || '';
        const workingDirectoryChanged =
          updates.workingDirectory !== undefined
          && previousAgent !== null
          && previousWorkingDirectory !== nextWorkingDirectory;
        const agent = getAgentManager().updateAgent(id, updates);
        if (workingDirectoryChanged && agent) {
          refreshImSessionWorkingDirectoriesForAgent(agent.id);
        }
        const shouldSyncOpenClawConfig = Object.keys(updates).some(
          key => key !== 'pinned' && key !== 'sortOrder',
        );
        if (shouldSyncOpenClawConfig) {
          // `agents.defaults.cwd` / `agents.entries.<id>.cwd` hot-reload in OpenClaw:
          // channel and cron runs resolve cwd from the republished runtime config.
          syncOpenClawConfig({
            reason: workingDirectoryChanged ? 'agent-working-directory-updated' : 'agent-updated',
          }).catch(err => {
            console.error('[OpenClaw] config sync after agent update failed:', err);
          });
        }
        notifyAgentsChanged(event.sender);
        return { success: true, agent };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to update agent',
        };
      }
    },
  );

  ipcMain.handle(AgentIpcChannel.Reorder, async (event, agentIds: string[]) => {
    try {
      const agents = getAgentManager().reorderAgents(agentIds);
      notifyAgentsChanged(event.sender);
      return { success: true, agents };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to reorder agents',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.CleanupLegacyIdentityBlock, async (_event, id: string) => {
    try {
      const result = await cleanupLegacyIdentityBlockForAgent(id, deps);
      return { success: true, result };
    } catch (error) {
      const result = buildLegacyIdentityCleanupFailure(error);
      console.warn(`[OpenClaw] Failed to clean legacy AGENTS.md identity block for agent ${id}: ${result.error}`);
      return { success: false, result, error: result.error };
    }
  });

  ipcMain.handle(AgentIpcChannel.Delete, async (event, id: string) => {
    try {
      const agentExists = id !== AgentId.Main && getAgentManager().getAgent(id) !== null;
      if (!agentExists) return { success: true, deleted: false, deletedSessionIds: [] };
      const deletedSessionIds = getCoworkStore().listSessionIdsByAgent(id);
      const router = getCoworkEngineRouter();
      for (const sessionId of deletedSessionIds) {
        router.stopSession(sessionId);
      }

      const result = await deps.deleteAgentWithRuntime(id, () => getAgentManager().deleteAgent(id));

      try {
        const imStore = getIMGatewayManager()?.getIMStore();
        if (imStore) {
          const imSettings = imStore.getIMSettings();
          const bindings = imSettings.platformAgentBindings;
          if (bindings) {
            let changed = false;
            for (const [platform, agentId] of Object.entries(bindings)) {
              if (agentId === id) {
                delete bindings[platform];
                changed = true;
              }
            }
            if (changed) {
              imStore.setIMSettings({ platformAgentBindings: bindings });
            }
          }
        }
      } catch {
        // IM store may not be initialised yet; safe to ignore.
      }

      if (result) {
        for (const sessionId of deletedSessionIds) {
          try {
            getIMGatewayManager()?.getIMStore()?.deleteSessionMappingByCoworkSessionId(sessionId);
          } catch {
            // IM store may not be initialised yet; safe to ignore.
          }
          try {
            router.onSessionDeleted(sessionId);
          } catch {
            // Router may not be initialised yet; safe to ignore.
          }
        }
      }

      syncOpenClawConfig({ reason: 'agent-deleted' }).catch(err => {
        console.error('[OpenClaw] config sync after agent-deleted failed:', err);
      });
      notifyAgentsChanged(event.sender);
      return { success: true, deleted: result, deletedSessionIds: result ? deletedSessionIds : [] };
    } catch (error) {
      console.error('[Agents] Failed to delete agent:', id, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete agent',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.Presets, async () => {
    try {
      const presets = await getAgentManager().getPresetAgents();
      return { success: true, presets };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get presets',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.PresetTemplates, async () => {
    try {
      const presets = await getAgentManager().getAllPresetAgents();
      return { success: true, presets };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get preset templates',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.GetPaidExperts, async () => {
    try {
      const experts = getPaidExperts();
      return { success: true, experts };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get paid experts',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.GetExpertTeams, async () => {
    try {
      const teams = getExpertTeams();
      return { success: true, teams };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get expert teams',
      };
    }
  });

  ipcMain.handle(AgentIpcChannel.ExpertCatalog, async () => {
    try {
      return { success: true, catalog: await getAgentManager().getExpertCatalog() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Failed to get expert catalog' };
    }
  });

  ipcMain.handle(AgentIpcChannel.AddPreset, async (event, presetId: string, rawModelSelection?: unknown) => {
    const startedAt = Date.now();
    let failureStage: PresetPreparationStage = PresetPreparationStage.Catalog;
    let prepareMode: PresetPreparationMode = PresetPreparationMode.Install;
    const report = (outcome: string, failureCode?: string) => {
      try {
        deps.reportPresetPreparation?.({ presetId, outcome, prepareMode, durationMs: Date.now() - startedAt,
          ...(failureCode ? { failureStage, failureCode } : {}) });
      } catch { /* Reporting must not affect expert preparation. */ }
    };
    const fail = (error: unknown, failureCode: string = usageFailureCode(error)) => {
      console.error('[Agents] Failed to prepare preset agent:', {
        presetId, failureStage, prepareMode, durationMs: Date.now() - startedAt,
      }, error);
      report(UsageOutcome.Failed, failureCode);
      return {
        success: false,
        error: error instanceof Error ? error.message
          : typeof error === 'string' ? error : 'Failed to add preset agent',
      };
    };
    try {
      const existing = getAgentManager().listAgents().find(agent => agent.source === AgentSource.Preset && agent.presetId === presetId);
      prepareMode = existing ? existing.enabled ? PresetPreparationMode.Reuse : PresetPreparationMode.Reenable : PresetPreparationMode.Install;
      const modelSelection = parseAgentModelSelection(rawModelSelection);
      const agent = await getAgentManager().addPresetAgent(
        presetId,
        modelSelection ? modelSelection.model : resolveDefaultAgentModelRef(),
        modelSelection?.thinkingLevel,
      );
      if (!agent) return fail(new Error(`Preset agent not found: ${presetId}`), 'preset_not_found');
      // A reused or re-enabled instance keeps the persona its workspace already has.
      if (prepareMode === PresetPreparationMode.Install) writeNewAgentPersonaFiles(agent, resolveAgentWorkspacePath);
      // The composer must not become ready before OpenClaw knows this agent.
      // If sync fails, a retry reuses the saved instance instead of duplicating it.
      failureStage = PresetPreparationStage.ConfigSync;
      const syncResult = await syncOpenClawConfig({ reason: 'agent-preset-added' });
      if (!syncResult.success) {
        return fail(new Error(syncResult.error || 'Failed to sync preset agent'));
      }
      notifyAgentsChanged(event.sender);
      report(UsageOutcome.Succeeded);
      return { success: true, agent };
    } catch (error) {
      return fail(error);
    }
  });

  // 导出自定义专家（自动一并打包其关联的自定义技能）
  ipcMain.handle(AgentIpcChannel.ExportCustom, async (_event, agentId: string) => {
    try {
      const agent = getAgentManager().getAgent(agentId);
      if (!agent || agent.id === AgentId.Main) {
        return { success: false, error: '未找到指定专家' };
      }
      if (agent.source !== AgentSource.Custom) {
        return { success: false, error: '仅支持导出自定义专家' };
      }
      const bundledSkills: Array<{ id: string; name: string; dir: string }> = [];
      const skillIds = agent.skillIds || [];
      if (skillIds.length > 0 && deps.getSkillManager) {
        const sm = deps.getSkillManager();
        const skillsRoot = sm.getSkillsRoot();
        const allSkills = sm.listSkills();
        for (const sid of skillIds) {
          const skill = allSkills.find((item) => item.id === sid);
          if (!skill || skill.isBuiltIn || skill.isOfficial) continue;
          const skillDir = path.join(skillsRoot, skill.id);
          if (fs.existsSync(skillDir)) {
            bundledSkills.push({ id: skill.id, name: skill.name, dir: skillDir });
          }
        }
      }

      const safeName = (agent.name || 'expert').replace(/[\\/:*?"<>|]/g, '-');
      const saveResult = await dialog.showSaveDialog({
        title: '导出自定义专家',
        defaultPath: `${safeName}.heyclaw-expert.zip`,
        filters: [{ name: 'HeyClaw 专家包', extensions: ['zip'] }],
      });
      if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, canceled: true };
      }

      const buffer = await packExpertArchive({
        expert: {
          name: agent.name,
          description: agent.description || '',
          identity: agent.identity || '',
          systemPrompt: agent.systemPrompt || '',
          avatar: agent.avatar || '',
          department: agent.department || '',
          level: agent.level || '',
          model: agent.model || '',
          skillIds: agent.skillIds || [],
          subagentAllowAgentIds: agent.subagentAllowAgentIds || [],
        },
        bundledSkills,
      });
      fs.writeFileSync(saveResult.filePath, buffer);
      return {
        success: true,
        filePath: saveResult.filePath,
        bundledSkillCount: bundledSkills.length,
      };
    } catch (error) {
      console.error('[Agents] Failed to export custom agent:', agentId, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : '导出专家失败',
      };
    }
  });

  // 选择并检查待导入的自定义专家 ZIP 包
  ipcMain.handle(AgentIpcChannel.ImportCustomInspect, async () => {
    try {
      const openResult = await dialog.showOpenDialog({
        title: '导入自定义专家',
        properties: ['openFile'],
        filters: [{ name: 'HeyClaw 专家包', extensions: ['zip'] }],
      });
      if (openResult.canceled || openResult.filePaths.length === 0) {
        return { success: false, canceled: true };
      }
      const filePath = openResult.filePaths[0];
      const { manifest } = await readExpertArchive(filePath);
      const existingAgents = getAgentManager().listAgents();
      const conflictAgent = existingAgents.find(
        (item) => item.source === AgentSource.Custom && item.name === manifest.expert.name,
      );

      let conflictingSkillCount = 0;
      if (manifest.bundledSkills.length > 0 && deps.getSkillManager) {
        const existingSkillIds = new Set(deps.getSkillManager().listSkills().map((item) => item.id));
        conflictingSkillCount = manifest.bundledSkills.filter((item) => existingSkillIds.has(item.id)).length;
      }

      const hasConflict = Boolean(conflictAgent) || conflictingSkillCount > 0;
      return {
        success: true,
        filePath,
        manifest,
        conflict: hasConflict
          ? {
              existingId: conflictAgent?.id || '',
              existingName: conflictAgent?.name || '',
              conflictingSkillCount,
            }
          : null,
      };
    } catch (error) {
      console.error('[Agents] Failed to inspect expert archive:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : '解析专家包失败',
      };
    }
  });

  // 执行自定义专家导入（按用户选择的冲突策略）
  ipcMain.handle(
    AgentIpcChannel.ImportCustomCommit,
    async (
      event,
      options: { filePath: string; strategy: ImportConflictStrategy },
    ) => {
      try {
        if (options.strategy === ImportConflictStrategy.Skip) {
          return { success: true, skipped: true };
        }
        const { zip, manifest } = await readExpertArchive(options.filePath);
        const remappedSkillIds = new Map<string, string>();
        let importedSkillCount = 0;

        // 先通过薄适配层将随包自定义技能交给 SkillManager（复用安全扫描与挂起确认流）
        const pendingSkillInstalls: Array<{
          skillId: string;
          auditReport: SkillSecurityReport;
          pendingInstallId: string;
        }> = [];
        if (manifest.bundledSkills.length > 0 && deps.getSkillManager) {
          const sm = deps.getSkillManager();
          const existingSkills = sm.listSkills();
          const trackedSkills: Array<{ id: string; isBuiltIn?: boolean }> = existingSkills.map(
            (item) => ({ id: item.id, isBuiltIn: item.isBuiltIn }),
          );

          for (const bundled of manifest.bundledSkills) {
            const imported = await adaptSkillImportToSkillManager({
              skillManager: sm,
              zip,
              zipPrefix: `skills/${bundled.id}`,
              skillId: bundled.id,
              existingSkills: trackedSkills,
              strategy: options.strategy,
              rejectBuiltInOverwrite: false,
            });
            if (imported.skippedBuiltIn) {
              remappedSkillIds.set(bundled.id, bundled.id);
              continue;
            }
            if (!imported.success) {
              console.warn('[Agents] Failed to adapt bundled skill import:', bundled.id, imported.error);
              continue;
            }
            trackedSkills.push({ id: imported.targetSkillId, isBuiltIn: false });
            remappedSkillIds.set(bundled.id, imported.targetSkillId);
            if (imported.auditReport && imported.pendingInstallId) {
              pendingSkillInstalls.push({
                skillId: imported.targetSkillId,
                auditReport: imported.auditReport,
                pendingInstallId: imported.pendingInstallId,
              });
            } else {
              importedSkillCount += 1;
            }
          }
        }

        const finalSkillIds = (manifest.expert.skillIds || []).map(
          (id) => remappedSkillIds.get(id) || id,
        );
        const am = getAgentManager();
        const existingAgents = am.listAgents();
        const existingCustomNames = new Set(
          existingAgents.filter((item) => item.source === AgentSource.Custom).map((item) => item.name),
        );
        const conflictAgent = existingAgents.find(
          (item) => item.source === AgentSource.Custom && item.name === manifest.expert.name,
        );

        let savedAgent: Agent | null = null;
        if (conflictAgent && options.strategy === ImportConflictStrategy.Overwrite) {
          savedAgent = am.updateAgent(conflictAgent.id, {
            name: manifest.expert.name,
            description: manifest.expert.description,
            identity: manifest.expert.identity,
            systemPrompt: manifest.expert.systemPrompt,
            avatar: manifest.expert.avatar || '',
            department: manifest.expert.department || '',
            level:
              manifest.expert.level === '高级' || manifest.expert.level === '中级' || manifest.expert.level === '初级'
                ? manifest.expert.level
                : undefined,
            model: manifest.expert.model || conflictAgent.model || resolveDefaultAgentModelRef(),
            skillIds: finalSkillIds,
            subagentAllowAgentIds: manifest.expert.subagentAllowAgentIds || [],
          });
        } else {
          const finalName =
            conflictAgent && options.strategy === ImportConflictStrategy.Copy
              ? resolveCopyName(manifest.expert.name, (n) => existingCustomNames.has(n))
              : manifest.expert.name;
          const req: CreateAgentRequest = {
            name: finalName,
            description: manifest.expert.description,
            identity: manifest.expert.identity,
            systemPrompt: manifest.expert.systemPrompt,
            avatar: manifest.expert.avatar || '',
            department: manifest.expert.department || '',
            level:
              manifest.expert.level === '高级' || manifest.expert.level === '中级' || manifest.expert.level === '初级'
                ? manifest.expert.level
                : undefined,
            model: manifest.expert.model || resolveDefaultAgentModelRef(),
            skillIds: finalSkillIds,
            subagentAllowAgentIds: manifest.expert.subagentAllowAgentIds || [],
          };
          savedAgent = am.createAgent(req);
        }

        if (savedAgent) {
          writeNewAgentPersonaFiles(savedAgent, resolveAgentWorkspacePath);
        }

        const syncResult = await syncOpenClawConfig({ reason: 'agent-custom-imported' });
        if (!syncResult.success) {
          console.warn('[Agents] Config sync failed after custom import:', syncResult.error);
        }
        notifyAgentsChanged(event.sender);
        return {
          success: true,
          agent: savedAgent,
          importedSkillCount,
          pendingSkillInstalls,
        };
      } catch (error) {
        console.error('[Agents] Failed to commit expert import:', error);
        return {
          success: false,
          error: error instanceof Error ? error.message : '导入专家失败',
        };
      }
    },
  );
}

const PresetPreparationStage = { Catalog: 'catalog', ConfigSync: 'config_sync' } as const;
type PresetPreparationStage = typeof PresetPreparationStage[keyof typeof PresetPreparationStage];
const PresetPreparationMode = { Install: 'install', Reuse: 'reuse', Reenable: 'reenable' } as const;
type PresetPreparationMode = typeof PresetPreparationMode[keyof typeof PresetPreparationMode];
