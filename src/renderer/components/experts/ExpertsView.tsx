import React, { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import type {
  SecurityReportAction,
  SkillSecurityReport as SkillSecurityReportData,
} from '../../../main/libs/skillSecurity/skillSecurityTypes';
import { agentService } from '../../services/agent';
import { coworkService } from '../../services/cowork';
import { i18nService } from '../../services/i18n';
import { skillService } from '../../services/skill';
import { RootState } from '../../store';
import { setDraftPrompt } from '../../store/slices/coworkSlice';
import type { ExpertTeam } from '../../types/expertTeam';
import AgentAvatarIcon from '../agent/AgentAvatarIcon';
import AgentCreateModal from '../agent/AgentCreateModal';
import AgentSettingsPanel from '../agent/AgentSettingsPanel';
import ImportConflictModal from '../common/ImportConflictModal';
import Modal from '../common/Modal';
import ComposeIcon from '../icons/ComposeIcon';
import SidebarToggleIcon from '../icons/SidebarToggleIcon';
import McpManager from '../mcp/McpManager';
import SkillSecurityReport from '../skills/SkillSecurityReport';
import SkillsManager from '../skills/SkillsManager';
import { ExpertEngineType } from './builtinExpertData';
import BuiltinExpertsSection from './BuiltinExpertsSection';

export interface PresetAgent {
  id: string;
  name: string;
  nameEn?: string;
  avatar?: string;
  description: string;
  descriptionEn?: string;
  identity?: string;
  identityEn?: string;
  level?: '高级' | '中级' | '初级';
  department?: string;
  author?: string;
  tags?: string[];
  helps?: string[];
  engine?: ExpertEngineType;
  scene?: string;
  group?: string;
  coverImage?: string;
  input?: string;
  output?: string;
  deliver?: string;
}

interface ExpertsViewProps {
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onNewChat?: (targetAgentId?: string) => void;
  updateBadge?: React.ReactNode;
  initialTab?: 'teams' | 'experts' | 'skills' | 'mcp';
}

const ALL_DEPT_KEY = '__ALL__';

const ExpertsView: React.FC<ExpertsViewProps> = ({
  isSidebarCollapsed,
  onToggleSidebar,
  onNewChat,
  updateBadge,
  initialTab = 'teams',
}) => {
  const [selectedDept, setSelectedDept] = useState(ALL_DEPT_KEY);
  const [searchQuery, setSearchQuery] = useState('');
  const [presets, setPresets] = useState<PresetAgent[]>([]);
  const [expertTeams, setExpertTeams] = useState<ExpertTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [hiringId, setHiringId] = useState<string | null>(null);

  // 当前激活视图：专家团 / 专家 / 技能库 / MCP（通过侧边栏直接驱动，顶部 Tab 移除）
  const [activeTab, setActiveTab] = useState<'teams' | 'experts' | 'skills' | 'mcp'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
    setSelectedDept(ALL_DEPT_KEY);
    setSearchQuery('');
  }, [initialTab]);

  // 专家 Tab 内子 Tab：内置 / 专家团 / 我的
  const [expertSubTab, setExpertSubTab] = useState<'preset' | 'teams' | 'custom'>('preset');

  // 专家团详情模态弹窗状态（仅用于专家团）
  const [selectedTeamDetail, setSelectedTeamDetail] = useState<ExpertTeam | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [agentToDelete, setAgentToDelete] = useState<any | null>(null);
  const [importExpertPending, setImportExpertPending] = useState<{
    filePath: string;
    name: string;
    hasAgentConflict: boolean;
    bundledSkillCount: number;
    conflictingSkillCount: number;
  } | null>(null);
  const [resourceNotice, setResourceNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingSkillQueue, setPendingSkillQueue] = useState<
    Array<{
      agentId?: string;
      skillId: string;
      auditReport: SkillSecurityReportData;
      pendingInstallId: string;
    }>
  >([]);
  const [isConfirmingSkill, setIsConfirmingSkill] = useState(false);

  const handleConfirmPendingBundledSkill = async (action: SecurityReportAction) => {
    const current = pendingSkillQueue[0];
    if (!current) return;
    setIsConfirmingSkill(true);
    try {
      const result = await skillService.confirmInstall(current.pendingInstallId, action);
      if (!result.success) {
        showResourceNotice('error', result.error || i18nService.t('importSkillFailed'));
      } else if (action === 'cancel' && current.agentId) {
        // 用户取消安装高风险随包技能时，以本地真实技能列表为准，清理专家中未安装的悬空 skillId
        const [skillsRes, latestAgent] = await Promise.all([
          window.electron.skills.list(),
          window.electron.agents.get(current.agentId),
        ]);
        const skillExists =
          skillsRes?.success &&
          Array.isArray(skillsRes.skills) &&
          skillsRes.skills.some((item: { id: string }) => item.id === current.skillId);
        if (!skillExists && latestAgent && latestAgent.skillIds?.includes(current.skillId)) {
          await agentService.updateAgent(current.agentId, {
            skillIds: latestAgent.skillIds.filter((id) => id !== current.skillId),
          });
        }
      }
    } catch (error) {
      showResourceNotice('error', error instanceof Error ? error.message : i18nService.t('importSkillFailed'));
    } finally {
      setIsConfirmingSkill(false);
      setPendingSkillQueue((prev) => prev.slice(1));
    }
  };

  const showResourceNotice = (type: 'success' | 'error', text: string) => {
    setResourceNotice({ type, text });
    window.setTimeout(() => {
      setResourceNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const handleExportExpert = async (agentId: string) => {
    try {
      const result = await window.electron.agents.exportCustom(agentId);
      if (result.canceled) return;
      if (!result.success) {
        showResourceNotice('error', result.error || i18nService.t('exportExpertFailed'));
        return;
      }
      const message =
        result.bundledSkillCount && result.bundledSkillCount > 0
          ? i18nService.t('exportExpertSuccessWithSkills').replace('{count}', String(result.bundledSkillCount))
          : i18nService.t('exportExpertSuccess');
      showResourceNotice('success', message);
    } catch (error) {
      showResourceNotice('error', error instanceof Error ? error.message : i18nService.t('exportExpertFailed'));
    }
  };

  const handleCommitExpertImport = async (
    filePath: string,
    strategy: 'overwrite' | 'copy' | 'skip',
  ) => {
    setImportExpertPending(null);
    try {
      const result = await window.electron.agents.importCustomCommit({ filePath, strategy });
      if (result.success && !result.skipped) {
        await agentService.loadAgents();
        if (result.pendingSkillInstalls && result.pendingSkillInstalls.length > 0) {
          const importedAgentId = result.agent?.id as string | undefined;
          setPendingSkillQueue(
            result.pendingSkillInstalls.map((item) => ({
              ...item,
              agentId: importedAgentId,
            })),
          );
        }
        const message =
          result.importedSkillCount && result.importedSkillCount > 0
            ? i18nService.t('importExpertSuccessWithSkills').replace('{count}', String(result.importedSkillCount))
            : i18nService.t('importExpertSuccess');
        showResourceNotice('success', message);
      } else if (!result.success) {
        showResourceNotice('error', result.error || i18nService.t('importExpertFailed'));
      }
    } catch (error) {
      showResourceNotice('error', error instanceof Error ? error.message : i18nService.t('importExpertFailed'));
    }
  };

  const handleImportExpert = async () => {
    try {
      const inspect = await window.electron.agents.importCustomInspect();
      if (inspect.canceled) return;
      if (!inspect.success || !inspect.filePath || !inspect.manifest) {
        showResourceNotice('error', inspect.error || i18nService.t('importExpertInspectFailed'));
        return;
      }
      if (inspect.conflict) {
        setImportExpertPending({
          filePath: inspect.filePath,
          name: inspect.manifest.expert.name,
          hasAgentConflict: Boolean(inspect.conflict.existingId),
          bundledSkillCount: inspect.manifest.bundledSkills.length,
          conflictingSkillCount: inspect.conflict.conflictingSkillCount,
        });
        return;
      }
      await handleCommitExpertImport(inspect.filePath, 'copy');
    } catch (error) {
      showResourceNotice('error', error instanceof Error ? error.message : i18nService.t('importExpertFailed'));
    }
  };

  const dispatch = useDispatch();
  const installedAgents = useSelector((state: RootState) => state.agent.agents);
  const currentAgentId = useSelector((state: RootState) => state.agent.currentAgentId);
  const isMac = window.electron.platform === 'darwin';
  const isWindows = window.electron.platform === 'win32';

  // 初始化拉取内置专家列表 + 专家团列表，并监听云端数据更新广播
  useEffect(() => {
    let active = true;
    const fetchData = async (showLoading = true) => {
      try {
        if (showLoading) {
          setLoading(true);
        }
        const [presetsData, teamsData] = await Promise.all([
          window.electron.agents.presetTemplates(),
          window.electron.agents.getExpertTeams(),
        ]);
        if (active) {
          setPresets(presetsData);
          setExpertTeams(teamsData);
        }
      } catch (err) {
        console.error('[ExpertsView] Failed to load data:', err);
      } finally {
        if (active && showLoading) {
          setLoading(false);
        }
      }
    };
    void fetchData(true);

    // 监听主进程云端拉取完成的广播通知，静默刷新最新专家与专家团列表
    const unsubscribe = window.electron.agents?.onExpertsUpdated?.(() => {
      if (active) {
        void fetchData(false);
      }
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // 自定义专家列表
  const customExperts = useMemo(() => {
    return installedAgents.filter((a) => a.source === 'custom' && a.id !== 'main');
  }, [installedAgents]);

  // 检查专家是否已在左侧菜单栏“我的专家”列表中（已召唤）
  const isAgentSummoned = useMemo(() => {
    const summonedIdSet = new Set<string>();
    for (const a of installedAgents) {
      if (a.enabled !== false) {
        if (a.id) summonedIdSet.add(a.id);
        if (a.presetId) summonedIdSet.add(a.presetId);
      }
    }
    return (id: string) => summonedIdSet.has(id);
  }, [installedAgents]);

  // 当前专家 Tab 展示的部门分类
  const departments = useMemo(() => {
    const set = new Set<string>();
    const list = activeTab === 'experts' && expertSubTab === 'preset' ? presets : [];
    list.forEach((p: any) => {
      if (p.department && p.department.trim()) {
        set.add(p.department.trim());
      }
    });
    const result = Array.from(set);
    return result.length > 0 ? [ALL_DEPT_KEY, ...result] : [];
  }, [activeTab, expertSubTab, presets]);

  // 自定义专家过滤
  const filteredCustom = useMemo(() => {
    return customExperts.filter((expert) => {
      const matchSearch =
        expert.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        expert.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (expert.identity && expert.identity.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchSearch;
    });
  }, [customExperts, searchQuery]);

  // 专家团过滤
  const filteredTeams = useMemo(() => {
    return expertTeams.filter((team) => {
      const matchSearch =
        team.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        team.description.toLowerCase().includes(searchQuery.toLowerCase());
      return matchSearch;
    });
  }, [expertTeams, searchQuery]);

  // 点击"开始干活"（支持可选携带 initialPrompt 自动填入输入框）
  const handleStartWork = async (expert: PresetAgent | ExpertTeam | any, initialPrompt?: string) => {
    try {
      setHiringId(expert.id);

      // 检查该专家是否已被添加（聘用）
      let installed = installedAgents.find(
        (a) => a.presetId === expert.id || a.id === expert.id
      );

      if (!installed) {
        installed = await window.electron.agents.addPreset(expert.id);
        await agentService.loadAgents();
      } else if (!installed.enabled) {
        await agentService.updateAgent(installed.id, { enabled: true });
        await agentService.loadAgents();
        const latestList = await window.electron.agents.list();
        installed = latestList.find(
          (a: any) => a.presetId === expert.id || a.id === expert.id
        );
      }

      if (installed) {
        if (selectedTeamDetail) {
          setSelectedTeamDetail(null);
        }

        if (onNewChat) {
          onNewChat(installed.id);
        }

        // 如果传入了引导问题，将其填入输入框草稿并聚焦到末尾
        if (initialPrompt && initialPrompt.trim()) {
          const trimmedPrompt = initialPrompt.trim();
          dispatch(setDraftPrompt({
            sessionId: '__home__',
            draft: trimmedPrompt,
          }));
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('cowork:focus-input', {
              detail: { clear: false, text: trimmedPrompt, resetCollaborationMode: true },
            }));
          }, 50);
        }
      }
    } catch (err) {
      console.error('[ExpertsView] Failed to start work with expert:', err);
    } finally {
      setHiringId(null);
    }
  };

  return (
    <div data-hc-accent="coral" className="flex-1 flex flex-col bg-background h-full overflow-hidden">
      {/* 顶层 Tab 栏：专家 / 技能库 / MCP + 右侧搜索框 */}
      <div className="draggable flex h-12 items-center justify-between px-6 border-b border-[var(--hc-border-divider)] bg-background shrink-0 select-none">
        <div className="flex items-center gap-6 h-full">
          {isSidebarCollapsed && !isWindows && (
            <div className={`non-draggable flex items-center gap-1 ${isMac ? 'pl-[68px]' : ''}`}>
              <button
                type="button"
                onClick={onToggleSidebar}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-secondary hover:bg-surface-raised transition-colors"
                title={i18nService.t('expand')}
              >
                <SidebarToggleIcon className="h-4 w-4" isCollapsed={true} />
              </button>
              <button
                type="button"
                onClick={() => onNewChat?.()}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-secondary hover:bg-surface-raised transition-colors"
                title={i18nService.t('newChat')}
              >
                <ComposeIcon className="h-4 w-4" />
              </button>
              {updateBadge}
            </div>
          )}

          <div className="non-draggable flex items-center gap-6 h-full">
            <button
              type="button"
              onClick={() => setActiveTab('experts')}
              className={`relative h-full text-[13px] font-medium transition-colors flex items-center gap-1.5 ${
                activeTab === 'experts' || activeTab === 'teams'
                  ? 'text-foreground font-semibold'
                  : 'text-secondary hover:text-foreground'
              }`}
            >
              <span>{i18nService.t('expertTabExperts')}</span>
              {presets.length > 0 && (
                <span className="inline-flex items-center justify-center rounded-full bg-surface-raised px-1.5 py-0.5 text-[10.5px] font-medium text-secondary tabular-nums leading-none">
                  {presets.length}
                </span>
              )}
              {(activeTab === 'experts' || activeTab === 'teams') && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--lobster-primary)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('skills')}
              className={`relative h-full text-[13px] font-medium transition-colors flex items-center ${
                activeTab === 'skills'
                  ? 'text-foreground font-semibold'
                  : 'text-secondary hover:text-foreground'
              }`}
            >
              <span>{i18nService.t('sidebarSkillsLibrary')}</span>
              {activeTab === 'skills' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--lobster-primary)]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mcp')}
              className={`relative h-full text-[13px] font-medium transition-colors flex items-center ${
                activeTab === 'mcp'
                  ? 'text-foreground font-semibold'
                  : 'text-secondary hover:text-foreground'
              }`}
            >
              <span>MCP</span>
              {activeTab === 'mcp' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--lobster-primary)]" />
              )}
            </button>
          </div>
        </div>

        {/* 右侧搜索框和创建按钮 */}
        {(activeTab === 'teams' || activeTab === 'experts') && (
          <div className="non-draggable flex items-center space-x-2.5">
            <div className="hc-search relative w-64 !h-[34px] !py-0">
              <svg
                className="h-3.5 w-3.5 text-secondary shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <input
                type="text"
                placeholder={
                  activeTab === 'teams' || expertSubTab === 'teams'
                    ? i18nService.t('expertsSearchTeamsPlaceholder')
                    : i18nService.t('expertsSearchExpertsPlaceholder')
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-xs text-foreground placeholder:text-secondary/75 focus:outline-none"
              />
            </div>
            {activeTab === 'experts' && expertSubTab === 'custom' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleImportExpert}
                  className="hc-btn flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[var(--hc-border-control)] bg-surface hover:bg-surface-raised text-foreground"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1M12 12V4m0 0L8 8m4-4l4 4" />
                  </svg>
                  <span>{i18nService.t('resourceImport')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="hc-btn hc-btn-coral-hover flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  <span>{i18nService.t('expertsCreateExpert')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 专家 Tab 内：内置 / 专家团 / 我的 子 Tab 栏 + 部门过滤 */}
      {activeTab === 'experts' && (
        <div className="border-b border-[var(--hc-border-divider)] bg-background shrink-0 py-2.5 px-6 flex flex-col gap-2.5">
          <div className="hc-seg w-fit select-none">
            <button
              type="button"
              onClick={() => { setExpertSubTab('preset'); setSelectedDept(ALL_DEPT_KEY); }}
              className={`hc-seg-btn tabular-nums ${
                expertSubTab === 'preset' ? 'is-active' : ''
              }`}
            >
              {i18nService.t('expertSubTabPreset')}
              {presets.length > 0 && (
                <span className="ml-1.5 text-[10.5px] opacity-65">{presets.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => { setExpertSubTab('teams'); setSelectedDept(ALL_DEPT_KEY); }}
              className={`hc-seg-btn tabular-nums ${
                expertSubTab === 'teams' ? 'is-active' : ''
              }`}
            >
              {i18nService.t('expertTabTeams')}
              {expertTeams.length > 0 && (
                <span className="ml-1.5 text-[10.5px] opacity-65">{expertTeams.length}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => { setExpertSubTab('custom'); setSelectedDept(ALL_DEPT_KEY); }}
              className={`hc-seg-btn tabular-nums ${
                expertSubTab === 'custom' ? 'is-active' : ''
              }`}
            >
              {i18nService.t('expertSubTabCustom')}
              {customExperts.length > 0 && (
                <span className="ml-1.5 text-[10.5px] opacity-65">{customExperts.length}</span>
              )}
            </button>
          </div>

          {/* 部门/分类过滤标签（仅在自定义专家 Tab 展示） */}
          {expertSubTab === 'custom' && departments.length > 0 && (
            <div className="overflow-x-auto scrollbar-hidden">
              <div className="flex items-center gap-2">
                {departments.map((dept) => {
                  const isSelected = selectedDept === dept;
                  return (
                    <button
                      key={dept}
                      type="button"
                      onClick={() => setSelectedDept(dept)}
                      className={`hc-chip whitespace-nowrap ${
                        isSelected ? 'is-active' : ''
                      }`}
                    >
                      {dept === ALL_DEPT_KEY ? i18nService.t('expertsDeptAll') : dept}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 主体渲染区 */}
      {activeTab === 'skills' ? (
        <div className="flex-1 overflow-y-auto min-h-0 [scrollbar-gutter:stable] bg-background">
          <div className="mx-auto w-full max-w-[1120px] px-6 py-6 hc-view-enter">
            <SkillsManager />
          </div>
        </div>
      ) : activeTab === 'mcp' ? (
        <div className="flex-1 overflow-y-auto min-h-0 [scrollbar-gutter:stable] bg-background">
          <div className="mx-auto w-full max-w-[1120px] px-6 py-6 hc-view-enter">
            <McpManager />
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto min-h-0 [scrollbar-gutter:stable] bg-background">
          <div className="mx-auto w-full max-w-[1200px] px-6 py-6 hc-view-enter">
            {loading ? (
              <div className="flex h-64 items-center justify-center">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div>
              </div>
            ) : activeTab === 'teams' || expertSubTab === 'teams' ? (
              /* ── 专家团 Hero 卡片列表 ── */
              filteredTeams.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-secondary">
                  <p className="text-sm font-medium">{i18nService.t('noExpertTeams')}</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {filteredTeams.map((team) => (
                    <HeroTeamCard
                      key={team.id}
                      team={team}
                      presetExperts={presets}
                      hiringId={hiringId}
                      onStartWork={handleStartWork}
                      onClick={() => setSelectedTeamDetail(team)}
                    />
                  ))}
                </div>
              )
            ) : expertSubTab === 'preset' ? (
              /* ── 升级版内置专家区域（双引擎 + 阶段 Chips + 真实图片封面卡片 + 详情弹窗） ── */
              <BuiltinExpertsSection
                presets={presets}
                searchQuery={searchQuery}
                hiringId={hiringId}
                pinnedIds={new Set(
                  installedAgents
                    .filter((a) => a.pinned)
                    .map((a) => a.presetId || a.id),
                )}
                onTogglePin={async (expert) => {
                  let installed = installedAgents.find(
                    (a) => a.presetId === expert.id || a.id === expert.id,
                  );
                  if (!installed) {
                    installed = await window.electron.agents.addPreset(expert.id);
                    if (installed) {
                      await agentService.updateAgent(installed.id, { pinned: true });
                    }
                  } else {
                    await agentService.updateAgent(installed.id, { pinned: !installed.pinned });
                  }
                  await agentService.loadAgents();
                }}
                onStartWork={handleStartWork}
                onEdit={async (expert) => {
                  let installed = installedAgents.find(
                    (a) => a.presetId === expert.id || a.id === expert.id
                  );
                  if (!installed) {
                    installed = await window.electron.agents.addPreset(expert.id);
                    await agentService.loadAgents();
                  }
                  if (installed) {
                    setEditingAgentId(installed.id);
                  }
                }}
              />
            ) : (
              /* ── 我的（自定义）专家列表 ── */
              filteredCustom.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center text-secondary">
                  <p className="text-sm font-medium">{i18nService.t('expertsNoCustomExperts')}</p>
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(true)}
                    className="mt-4 flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer hover:opacity-90 transition-opacity"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    {i18nService.t('expertsCreateFirstExpert')}
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 min-[1240px]:grid-cols-3 gap-4">
                  {/* 新增专家虚线引导卡片 */}
                  <div
                    onClick={() => setIsCreateOpen(true)}
                    className="flex flex-col items-center justify-center gap-2 p-6 rounded-[14px] border border-dashed border-[var(--hc-border-control)] hover:border-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-muted)] transition-all min-h-[140px] cursor-pointer text-center group"
                  >
                    <div className="w-10 h-10 rounded-full flex items-center justify-center bg-surface border border-[var(--hc-border-control)] group-hover:border-[var(--lobster-primary)] group-hover:text-[var(--lobster-primary)] transition-colors text-secondary text-xl font-light">
                      +
                    </div>
                    <div className="text-sm font-semibold text-foreground group-hover:text-[var(--lobster-primary)] transition-colors">
                      {i18nService.t('expertsAddExpertCard')}
                    </div>
                    <div className="text-xs text-secondary">{i18nService.t('expertsAddExpertCardDesc')}</div>
                  </div>

                  {filteredCustom.map((expert) => (
                    <PrototypeExpertCard
                      key={expert.id}
                      expert={expert as any}
                      hiringId={hiringId}
                      isCustom={true}
                      isSummoned={isAgentSummoned(expert.id)}
                      onStartWork={handleStartWork}
                      onEdit={() => setEditingAgentId(expert.id)}
                      onExport={() => handleExportExpert(expert.id)}
                      onDelete={() => setAgentToDelete(expert)}
                    />
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* 导入自定义专家同名冲突弹窗 */}
      <ImportConflictModal
        isOpen={Boolean(importExpertPending)}
        title={
          importExpertPending?.hasAgentConflict
            ? i18nService.t('importExpertConflictTitle')
            : i18nService.t('importExpertSkillConflictTitle')
        }
        description={
          importExpertPending
            ? importExpertPending.hasAgentConflict
              ? i18nService
                  .t('importExpertConflictDesc')
                  .replace('{name}', importExpertPending.name)
                  .replace(
                    '{extra}',
                    importExpertPending.bundledSkillCount > 0
                      ? importExpertPending.conflictingSkillCount > 0
                        ? i18nService
                            .t('importExpertConflictExtraWithDup')
                            .replace('{count}', String(importExpertPending.bundledSkillCount))
                            .replace('{dup}', String(importExpertPending.conflictingSkillCount))
                        : i18nService
                            .t('importExpertConflictExtra')
                            .replace('{count}', String(importExpertPending.bundledSkillCount))
                      : '',
                  )
              : i18nService
                  .t('importExpertSkillConflictDesc')
                  .replace('{name}', importExpertPending.name)
                  .replace('{count}', String(importExpertPending.conflictingSkillCount))
            : ''
        }
        onSelect={(strategy) => {
          if (importExpertPending) {
            void handleCommitExpertImport(importExpertPending.filePath, strategy);
          }
        }}
        onClose={() => setImportExpertPending(null)}
      />

      {pendingSkillQueue.length > 0 && (
        <SkillSecurityReport
          report={pendingSkillQueue[0].auditReport}
          onAction={(action) => void handleConfirmPendingBundledSkill(action)}
          isLoading={isConfirmingSkill}
        />
      )}

      {resourceNotice && (
        <div
          className={`fixed bottom-6 right-6 z-50 rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg border ${
            resourceNotice.type === 'success'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
              : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
          }`}
        >
          {resourceNotice.text}
        </div>
      )}

      {/* 专家团详情弹窗（仅点击专家团卡片打开） */}
      {selectedTeamDetail && (() => {
        const isEn = i18nService.getLanguage() === 'en';
        const modalTeamName = (isEn && selectedTeamDetail.nameEn) ? selectedTeamDetail.nameEn : selectedTeamDetail.name;
        const modalTeamDesc = (isEn && selectedTeamDetail.descriptionEn) ? selectedTeamDetail.descriptionEn : selectedTeamDetail.description;

        return (
          <Modal
            isOpen={true}
            onClose={() => setSelectedTeamDetail(null)}
            className="w-[620px] max-w-[92vw] max-h-[86vh] bg-surface border border-[var(--hc-border-card)] p-6 rounded-[18px] shadow-[var(--hc-shadow-modal)] overflow-y-auto animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="flex items-start gap-4 pr-6 pb-5 border-b border-[var(--hc-border-divider)]">
              <AgentAvatarIcon
                avatar={selectedTeamDetail.avatar}
                className="h-16 w-16 rounded-full shrink-0 ring-2 ring-background ring-offset-2"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-foreground truncate">
                    {modalTeamName}
                  </h2>
                  <span className="text-[10px] font-semibold text-[var(--lobster-primary)] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] px-2 py-0.5 rounded-full">
                    {i18nService.t('expertsTeamBadge')}
                  </span>
                </div>
                <div className="text-xs text-secondary mt-1">
                  {!!selectedTeamDetail.author && <>{i18nService.t('expertsAuthorPrefix', { author: selectedTeamDetail.author })}</>}
                  {selectedTeamDetail.usesCount && (
                    <span className="ml-3 tabular-nums">{i18nService.t('expertsUsesCount', { count: selectedTeamDetail.usesCount })}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleStartWork(selectedTeamDetail)}
                disabled={hiringId !== null}
                className="hc-btn hc-btn-dark px-5 py-2.5 text-xs shrink-0 disabled:opacity-50"
              >
                {hiringId === selectedTeamDetail.id ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent"></div>
                ) : (
                  i18nService.t('expertsSummonTeamModalButton')
                )}
              </button>
            </div>

            <div className="py-5 space-y-5">
              <div>
                <div className="text-xs font-semibold text-[var(--lobster-primary)] tracking-wider uppercase mb-1.5">
                  {i18nService.t('expertsTeamSkillPosition')}
                </div>
                <p className="text-sm text-foreground/90 leading-relaxed text-justify">
                  {modalTeamDesc}
                </p>
              </div>

            {/* 标签 */}
            {selectedTeamDetail.tags && selectedTeamDetail.tags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {selectedTeamDetail.tags.map((tag: string) => (
                  <span
                    key={tag}
                    className="text-xs font-medium text-secondary bg-surface-raised border border-[var(--hc-border-divider)] px-2.5 py-0.5 rounded-md"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            {/* 1. 专家帮你做（参考原型先展示，点击直接带入问题进入对话） */}
            {selectedTeamDetail.helps && selectedTeamDetail.helps.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-foreground border-l-2 border-[var(--lobster-primary)] pl-2 mb-2">
                  {i18nService.t('expertsExpertHelpYou')}
                </div>
                <div className="space-y-2">
                  {selectedTeamDetail.helps.map((item: string, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-3 rounded-[11px] bg-surface-raised/60 border border-[var(--hc-border-divider)] hover:border-[var(--lobster-primary-muted)] hover:bg-[var(--lobster-primary-muted)] transition-all cursor-pointer group"
                      onClick={() => handleStartWork(selectedTeamDetail, item)}
                    >
                      <div className="flex items-center gap-2 text-xs text-foreground">
                        <span className="text-[var(--lobster-primary)]">💬</span>
                        <span>{item}</span>
                      </div>
                      <span className="text-secondary group-hover:text-[var(--lobster-primary)] transition-colors text-xs font-semibold">
                        →
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. 团队协同专家阵容 */}
            {(() => {
              const teamMembers = (selectedTeamDetail.subagentAllowAgentIds || [])
                .map((id) => presets.find((e) => e.id === id))
                .filter(Boolean) as PresetAgent[];
              if (teamMembers.length === 0) return null;
              return (
                <div>
                  <div className="text-xs font-bold text-foreground flex items-center gap-1.5 mb-2.5">
                    <span>{i18nService.t('expertsTeamMembers')}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {teamMembers.map((member, idx) => (
                      <div
                        key={member.id}
                        className="flex items-center gap-2.5 p-2.5 rounded-xl bg-surface-raised border border-border/60"
                      >
                        <AgentAvatarIcon
                          avatar={member.avatar}
                          className="w-8 h-8 rounded-full shadow-xs shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-foreground truncate flex items-center gap-1">
                            <span>{member.name}</span>
                            {idx === 0 && (
                              <span className="text-[9px] bg-amber-500 text-white px-1 py-0.2 rounded-xs font-normal">{i18nService.t('expertsLeadExpertBadge')}</span>
                            )}
                          </div>
                          <div className="text-[10px] text-secondary truncate">
                            {member.department || i18nService.t('expertsBuiltinExpertDept')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </Modal>
      );
    })()}

      {/* 创建专家弹窗 */}
      <AgentCreateModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        source="home_agent_sidebar"
      />

      {/* 编辑专家设置面板 */}
      <AgentSettingsPanel
        agentId={editingAgentId}
        onClose={() => setEditingAgentId(null)}
      />

      {/* 删除专家确认弹窗 */}
      <Modal
        isOpen={!!agentToDelete}
        onClose={() => setAgentToDelete(null)}
        className="w-[340px] bg-surface border border-[var(--hc-border-card)] p-5 rounded-[16px] shadow-[var(--hc-shadow-modal)] flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-200"
      >
        <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mb-3">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </div>
        <h3 className="text-sm font-semibold text-foreground mb-1">{i18nService.t('expertsDeleteConfirmTitle')}</h3>
        <p className="text-xs text-secondary mb-5 max-w-[240px] truncate">
          {agentToDelete?.name}
        </p>
        <div className="flex w-full space-x-3">
          <button
            type="button"
            onClick={() => setAgentToDelete(null)}
            className="flex-1 py-1.5 rounded-lg border border-border bg-surface text-foreground text-xs font-medium hover:bg-secondary/10 active:bg-secondary/15 transition-colors cursor-pointer"
          >
            {i18nService.t('cancel')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const targetAgent = agentToDelete;
              setAgentToDelete(null);
              if (targetAgent) {
                const deleted = await agentService.deleteAgent(targetAgent.id);
                if (deleted) {
                  await agentService.loadAgents();
                  if (currentAgentId === targetAgent.id) {
                    agentService.switchAgent('main');
                    await coworkService.loadSessions('main');
                  }
                }
              }
            }}
            className="flex-1 py-1.5 rounded-lg bg-red-500 text-white text-xs font-medium hover:bg-red-600 active:bg-red-700 transition-colors cursor-pointer"
          >
            {i18nService.t('expertsConfirmDeleteAction')}
          </button>
        </div>
      </Modal>
    </div>
  );
};

/* ── 专家团 Hero 大卡片 ── */

const HeroTeamCard: React.FC<{
  team: ExpertTeam;
  presetExperts: PresetAgent[];
  hiringId: string | null;
  onStartWork: (team: ExpertTeam) => void;
  onClick: () => void;
}> = ({ team, presetExperts, hiringId, onStartWork, onClick }) => {
  const isEn = i18nService.getLanguage() === 'en';
  const teamName = (isEn && team.nameEn) ? team.nameEn : team.name;
  const teamDesc = (isEn && team.descriptionEn) ? team.descriptionEn : team.description;
  const allowAgentIds = team.subagentAllowAgentIds || [];
  const teamMembers = allowAgentIds
    .map((agentId) => presetExperts.find((e) => e.id === agentId))
    .filter(Boolean) as PresetAgent[];
  const memberCount = teamMembers.length || allowAgentIds.length;
  const previewMembers = teamMembers.slice(0, 4);

  return (
    <div
      onClick={onClick}
      className="group relative hc-card hc-card-hover p-5 cursor-pointer flex flex-col gap-3.5 will-change-transform"
    >
      {/* 头部标题与专家团Badge */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-foreground tracking-tight group-hover:text-[var(--lobster-primary)] transition-colors">{teamName}</h3>
        <span className="text-[10px] font-semibold text-[var(--lobster-primary)] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] px-2 py-0.5 rounded-full">
          {i18nService.t('expertsTeamBadge')}
        </span>
      </div>

      {/* 视觉大封面 Cover */}
      {team.coverTitle && (
        <div
          className="relative h-36 rounded-xl overflow-hidden flex flex-col items-center justify-center p-4 text-white bg-slate-800"
          style={team.coverGradient ? { background: team.coverGradient } : undefined}
        >
          <div className="relative z-10 flex flex-col items-center text-center gap-1">
            {team.coverTag && (
              <div className="text-[11px] font-bold tracking-widest px-2.5 py-0.5 rounded-full bg-white/20 border border-white/30">
                {team.coverTag}
              </div>
            )}
            <div className="text-xl font-black tracking-wider text-white">
              {team.coverTitle}
            </div>
            {team.coverSubtitle && (
              <div className="text-xs font-medium tracking-wider opacity-90">
                {team.coverSubtitle}
              </div>
            )}
            <div className="text-[11px] opacity-95 mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/30 font-medium">
              {i18nService.t('expertsViewExampleLink')}
            </div>
          </div>
        </div>
      )}

      {/* 成员头像与使用量 */}
      <div className="flex items-center justify-between text-xs text-secondary px-0.5">
        <div className="flex items-center gap-2">
          {previewMembers.length > 0 && (
            <div className="flex -space-x-1.5 overflow-hidden">
              {previewMembers.map((m, i) => (
                <AgentAvatarIcon
                  key={m.id || i}
                  avatar={m.avatar}
                  className="w-5 h-5 rounded-full border border-surface shadow-xs"
                />
              ))}
            </div>
          )}
          {memberCount > 0 && (
            <span className="font-semibold text-foreground">{i18nService.t('expertsCollabMembersCount', { count: memberCount })}</span>
          )}
        </div>
        {team.usesCount && <span>{i18nService.t('expertsUsesCount', { count: team.usesCount })}</span>}
      </div>

      {/* 作者 */}
      {team.author && (
        <div className="text-xs text-secondary px-0.5">
          {i18nService.t('expertsAuthorPrefix', { author: team.author })}
        </div>
      )}

      {/* 技能描述 */}
      <div className="px-0.5 flex-1">
        <div className="text-[11px] font-semibold text-[var(--lobster-primary)] tracking-wider mb-1">{i18nService.t('expertsSkillDescriptionTitle')}</div>
        <p className="text-xs text-secondary/90 leading-relaxed line-clamp-2 text-justify">
          {teamDesc}
        </p>
      </div>

      {/* 查看作者示例链接 */}
      <div className="text-xs font-medium text-[var(--lobster-primary)] hover:opacity-80 transition-opacity px-0.5 flex items-center gap-1">
        {i18nService.t('expertsViewAuthorResultLink')}
      </div>

      {/* 召唤专家团按钮 */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onStartWork(team);
        }}
        disabled={hiringId !== null}
        className="hc-btn hc-btn-dark w-full mt-1 py-2.5 text-xs flex items-center justify-center disabled:opacity-50"
      >
        {hiringId === team.id ? (
          <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent"></div>
        ) : (
          i18nService.t('expertsSummonTeamCardButton')
        )}
      </button>
    </div>
  );
};

/* ── 专家卡片（按原型 agent-card 横排左右布局复刻） ── */

const PrototypeExpertCard: React.FC<{
  expert: PresetAgent;
  hiringId: string | null;
  isCustom: boolean;
  isSummoned?: boolean;
  onStartWork: (expert: any) => void;
  onEdit?: () => void;
  onExport?: () => void;
  onDelete?: () => void;
}> = ({ expert, hiringId, isCustom, isSummoned = false, onStartWork, onEdit, onExport, onDelete }) => {
  const department = expert.department && expert.department.trim() !== '其他' ? expert.department.trim() : null;
  const author = expert.author;
  const hasMenu = Boolean(onEdit || onExport || onDelete);

  return (
    <div
      className="group relative flex gap-4 hc-card hc-card-hover p-4 items-start will-change-transform"
    >
      {/* 左侧头像：纯净无边框 */}
      <div className="shrink-0 relative">
        <div className="w-16 h-16 sm:w-18 sm:h-18 rounded-[12px] overflow-hidden flex items-center justify-center bg-surface-raised">
          <AgentAvatarIcon
            avatar={expert.avatar}
            className="w-full h-full rounded-[12px] object-cover group-hover:scale-105 transition-transform duration-300"
          />
        </div>
      </div>

      {/* 右侧内容 */}
      <div className={`flex-1 min-w-0 flex flex-col justify-between self-stretch gap-1.5 ${hasMenu ? 'pr-7' : ''}`}>
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <h4 className="text-sm sm:text-[15px] font-semibold text-foreground truncate" title={expert.name}>
                {expert.name}
              </h4>
              {!isCustom ? (
                <span className="text-[10px] font-medium text-[var(--lobster-primary)] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] px-1.5 py-0.5 rounded-full shrink-0">
                  {i18nService.t('expertsOfficialBadge')}
                </span>
              ) : (
                <span className="text-[10px] font-medium text-primary bg-primary/10 border border-primary/25 px-1.5 py-0.5 rounded-full shrink-0">
                  {i18nService.t('expertsCustomBadge')}
                </span>
              )}
            </div>

            {/* 鼠标悬停展示统一按钮：已召唤显示“对话”，未召唤显示“召唤” */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStartWork(expert);
              }}
              disabled={hiringId !== null}
              className="hc-btn hc-btn-primary opacity-0 group-hover:opacity-100 transition-opacity px-3 py-1 rounded-[7px] text-xs shrink-0 disabled:opacity-50"
            >
              {hiringId === expert.id ? '...' : (isSummoned ? i18nService.t('expertsChatAction') : i18nService.t('expertsSummonAction'))}
            </button>
          </div>

          {/* 状态指示点（已召唤 / 未召唤）与作者 */}
          <div className="flex items-center gap-2 text-[11px] text-secondary mt-1">
            {isSummoned ? (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                {i18nService.t('expertsSummonedStatus')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-secondary bg-surface-raised border border-border/50 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary/40"></span>
                {i18nService.t('expertsNotSummonedStatus')}
              </span>
            )}
            {!!author && <span>{i18nService.t('expertsAuthorPrefix', { author })}</span>}
          </div>
        </div>

        {/* 描述摘要 */}
        <p className="text-xs text-secondary/90 leading-relaxed line-clamp-2 text-justify">
          {expert.description}
        </p>

        {/* 标签栏 */}
        {!isCustom &&
          <div className="flex flex-wrap gap-1.5 mt-1">
            {department && (
              <span className="text-[10.5px] text-amber-700 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900 px-2 py-0.5 rounded-full whitespace-nowrap font-medium">
                {department}
              </span>
            )}
            {expert.level && (
              <span className="text-[10.5px] text-secondary bg-surface-raised border border-border px-2 py-0.5 rounded-full whitespace-nowrap">
                {expert.level}
              </span>
            )}
          </div>
        }
      </div>

      {/* 专家的三点操作菜单（固定在右上角，独立区域，不与召唤按钮重合） */}
      {hasMenu && (
        <div className="absolute right-2.5 top-3.5 group/menu cursor-pointer z-20">
          <div className="p-1 rounded-md hover:bg-secondary/15 text-secondary hover:text-foreground transition-colors">
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
            </svg>
          </div>
          <div className="absolute right-0 top-full pt-1 hidden group-hover/menu:block z-30">
            <div className="bg-surface border border-border rounded-lg shadow-lg w-20 py-1 animate-in fade-in duration-100">
              {onEdit && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onEdit(); }}
                  className="w-full text-left px-3 py-1.5 text-xs text-foreground hover:bg-secondary/15 transition-colors cursor-pointer font-medium"
                >{i18nService.t('edit')}</button>
              )}
              {onExport && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onExport(); }}
                  className="w-full text-left px-3 py-1.5 text-xs text-foreground hover:bg-secondary/15 transition-colors cursor-pointer font-medium"
                >{i18nService.t('resourceExport')}</button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onDelete(); }}
                  className="w-full text-left px-3 py-1.5 text-xs text-red-500 hover:bg-red-50 transition-colors cursor-pointer font-medium"
                >{i18nService.t('delete')}</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExpertsView;
