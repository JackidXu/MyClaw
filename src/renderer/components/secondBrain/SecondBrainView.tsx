import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSelector } from 'react-redux';

import {
  SECOND_BRAIN_MAX_BATCH_COUNT,
  SECOND_BRAIN_MAX_FILE_SIZE,
  SECOND_BRAIN_SUPPORTED_EXTENSIONS,
} from '../../../shared/secondBrain/constants';
import { i18nService } from '../../services/i18n';
import {
  adoptCognitionItem,
  batchAuditCognitionNodes,
  batchUploadDocuments,
  type CognitionItem,
  type CognitionStats,
  deleteAudio,
  deleteChat,
  deleteDocument,
  DOCUMENT_STATUS,
  type DocumentItem,
  downloadDocument,
  fetchAudioList,
  fetchChatList,
  fetchCognitionItemList,
  fetchCognitionStats,
  fetchCognitionTrend,
  fetchDocumentList,
  fetchPersonaDetail,
  LAYER_LABEL,
  type PersonaData,
  reExtractAudio,
  reExtractDocument,
  rejectCognitionItem,
  TrendWeekItem,
  updatePersona,
} from '../../services/secondBrainApi';
import { secondBrainAutoUploadService } from '../../services/secondBrainAutoUpload';
import { RootState } from '../../store';
import {
  MANAGEMENT_PAGE_TITLE_TEXT,
} from '../common/managementTypography';
import SidebarToggleIcon from '../icons/SidebarToggleIcon';
import { AutoUploadSettingsModal } from './AutoUploadSettingsModal';
import { CognitionPrivacySection } from './CognitionPrivacySection';
import { EnterpriseSection } from './EnterpriseSection';
import { UsageCallLogSection } from './UsageCallLogSection';

interface SecondBrainViewProps {
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onNewChat?: () => void;
  updateBadge?: React.ReactNode;
}

/** 资料 Tab */
const MATERIAL_TABS = ['文档', '对话', '录音'] as const;
type MaterialTab = typeof MATERIAL_TABS[number];


/** 获取层级国际化标签 */
function getLayerLabel(layer: number): string {
  switch (layer) {
    case 0:
      return i18nService.t('secondBrainLayerModel');
    case 1:
      return i18nService.t('secondBrainLayerValue');
    case 2:
      return i18nService.t('secondBrainLayerRule');
    case 3:
      return i18nService.t('secondBrainLayerMethod');
    case 4:
      return i18nService.t('secondBrainLayerIndustry');
    case 5:
      return i18nService.t('secondBrainLayerCase');
    case 6:
      return i18nService.t('secondBrainLayerExpression');
    default:
      return LAYER_LABEL[layer] ?? `Layer ${layer}`;
  }
}

/** 秒级时间戳转可读日期时间 */
function formatTimestamp(ts: string | number): string {
  const num = typeof ts === 'string' ? Number(ts) : ts;
  if (!num || isNaN(num)) return '';
  const d = new Date(num * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 秒级时间戳转日期（MM-DD HH:mm） */
function formatDate(ts: string | number): string {
  const num = typeof ts === 'string' ? Number(ts) : ts;
  if (!num || isNaN(num)) return '';
  const d = new Date(num * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const SecondBrainView: React.FC<SecondBrainViewProps> = ({
  isSidebarCollapsed,
  onToggleSidebar,
  onNewChat,
  updateBadge,
}) => {
  const [materialTab, setMaterialTab] = useState<MaterialTab>('文档');
  const [stats, setStats] = useState<CognitionStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);

  /** 待审核认知列表相关 */
  const [items, setItems] = useState<CognitionItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsLastPage, setItemsLastPage] = useState(1);
  const [itemsTotal, setItemsTotal] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  /** 批量操作：当前选中的 nodeId 集合 */
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<number>>(new Set());
  /** 批量操作执行中状态（'adopt' | 'reject' | null） */
  const [batchActionType, setBatchActionType] = useState<'adopt' | 'reject' | null>(null);

  /** 当前用户角色（owner / staff / individual） */
  const userRole = useSelector((state: RootState) => state.auth.userRole);

  /** 员工角色无权访问第二大脑页面，直接跳转回新建任务页面 */
  useEffect(() => {
    if (userRole === 'staff') {
      onNewChat?.();
    }
  }, [userRole, onNewChat]);

  /** 今日/近7日 AI 自动吸收相关 */
  const [todayAdoptedList, setTodayAdoptedList] = useState<CognitionItem[]>([]);
  const [todayAdoptedLoading, setTodayAdoptedLoading] = useState(true);
  const [isUpgradeCollapsed, setIsUpgradeCollapsed] = useState(true);
  const [selectedCalendarOffset, setSelectedCalendarOffset] = useState<number>(0);
  const [absorbPage, setAbsorbPage] = useState<number>(1);
  const [calendarDayCounts, setCalendarDayCounts] = useState<Record<number, number>>({});
  const [isBatchMode, setIsBatchMode] = useState<boolean>(false);

  /** 正在操作中的 nodeId（防止重复点击） */
  const [actioningIds, setActioningIds] = useState<Set<number>>(new Set());
  /** 用户编辑后的认知命题：key 为 node_id，value 为最新编辑的命题 */
  const [editedPropositions, setEditedPropositions] = useState<Record<number, string>>({});
  /** 用户编辑后的认知阐述/正文：key 为 node_id，value 为最新编辑的正文 */
  const [editedElaborations, setEditedElaborations] = useState<Record<number, string>>({});
  const [editingNodeId, setEditingNodeId] = useState<number | null>(null);
  const [editingPropText, setEditingPropText] = useState<string>('');
  const [editingElabText, setEditingElabText] = useState<string>('');

  const startEditing = (item: CognitionItem) => {
    const curProp = editedPropositions[item.node_id] ?? item.proposition;
    const curElab = editedElaborations[item.node_id] ?? item.elaboration ?? '';
    setEditingNodeId(item.node_id);
    setEditingPropText(curProp);
    setEditingElabText(curElab);
  };

  const saveEditing = (nodeId: number) => {
    setEditedPropositions((prev) => ({
      ...prev,
      [nodeId]: editingPropText,
    }));
    setEditedElaborations((prev) => ({
      ...prev,
      [nodeId]: editingElabText,
    }));
    setEditingNodeId(null);
  };

  const cancelEditing = () => {
    setEditingNodeId(null);
  };

  /** 人设相关状态 */
  const [persona, setPersona] = useState<PersonaData | null>(null);
  const [personaLoading, setPersonaLoading] = useState(true);
  const [showPersonaModal, setShowPersonaModal] = useState(false);
  const [savingPersona, setSavingPersona] = useState(false);
  const [personaForm, setPersonaForm] = useState<{
    name: string;
    business: string;
    industry: string;
    positioning: string;
  }>({
    name: '',
    business: '',
    industry: '',
    positioning: '',
  });

  const hasValidPersona = Boolean(persona?.name?.trim() && persona?.business?.trim());

  /** 资料列表相关 */
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsPage, setDocsPage] = useState(1);
  const [docsLastPage, setDocsLastPage] = useState(1);
  const [docsTotal, setDocsTotal] = useState(0);

  /** 上传/删除/下载/重新萃取/更多菜单状态 */
  const [uploading, setUploading] = useState(false);
  const [deletingDoc, setDeletingDoc] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [reExtractingId, setReExtractingId] = useState<number | null>(null);
  const [moreMenuDocId, setMoreMenuDocId] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /** 自动同步弹窗控制 */
  const [showAutoUploadModal, setShowAutoUploadModal] = useState(false);
  const [autoUploadWatchDir, setAutoUploadWatchDir] = useState<string>('');
  const [autoUploadSyncing, setAutoUploadSyncing] = useState<boolean>(false);

  const refreshAutoUploadStatus = React.useCallback(() => {
    void secondBrainAutoUploadService.getConfigAndStatus().then((res) => {
      if (res) {
        setAutoUploadWatchDir(res.config.watchDir || '');
        setAutoUploadSyncing(res.status.isSyncing);
      }
    });
  }, []);

  useEffect(() => {
    refreshAutoUploadStatus();
    const cleanup = window.electron.secondBrainAutoUpload?.onStatusChanged?.((status) => {
      setAutoUploadWatchDir(status.watchDir || '');
      setAutoUploadSyncing(status.isSyncing);
    });
    return () => {
      cleanup?.();
    };
  }, [refreshAutoUploadStatus]);

  /** 触发立即同步操作 */
  const handleTriggerAutoSync = async () => {
    if (!autoUploadWatchDir) {
      showToast('error', i18nService.t('secondBrainNoSyncDirToast'));
      return;
    }
    if (autoUploadSyncing) return;

    setAutoUploadSyncing(true);
    try {
      const result = await secondBrainAutoUploadService.triggerSync();
      if (result.success) {
        if (result.count === 0) {
          showToast('info', i18nService.t('secondBrainAlreadyLatestToast'));
        } else {
          showToast('success', i18nService.t('secondBrainSyncSuccessToast', { count: result.count }));
        }
      } else {
        showToast('error', i18nService.t('secondBrainSyncScanFailToast'));
      }
    } catch {
      showToast('error', i18nService.t('secondBrainSyncExecuteErrorToast'));
    } finally {
      setAutoUploadSyncing(false);
    }
  };

  /** 点击外部关闭更多菜单 */
  useEffect(() => {
    const handleOutsideClick = () => {
      setMoreMenuDocId(null);
    };
    window.addEventListener('click', handleOutsideClick);
    return () => {
      window.removeEventListener('click', handleOutsideClick);
    };
  }, []);

  /** Toast 提示状态 */
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  /** 每周趋势数据 */
  const [trendWeeks, setTrendWeeks] = useState<TrendWeekItem[]>([]);
  const [trendLoading, setTrendLoading] = useState(false);
  const [hoveredWeekIndex, setHoveredWeekIndex] = useState<number | null>(null);

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  /** 添加/移除操作中标记 */
  const setActioning = (id: number, on: boolean) => {
    setActioningIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  };

  /** 刷新统计数据 */
  const loadStats = () => {
    setStatsLoading(true);
    fetchCognitionStats()
      .then((data) => {
        setStats(data);
        if (data && typeof data.pending_count === 'number') {
          window.dispatchEvent(
            new CustomEvent('app:secondBrain:statsUpdated', { detail: data.pending_count })
          );
        }
      })
      .catch((err) => console.warn('[SecondBrainView] 统计接口失败:', err))
      .finally(() => setStatsLoading(false));
  };

  /** 拉取每周趋势数据 (近 8 周) */
  const loadTrend = () => {
    setTrendLoading(true);
    fetchCognitionTrend(8)
      .then((res) => {
        setTrendWeeks(res.trend || res.weeks || []);
      })
      .catch((err) => {
        console.warn('[SecondBrainView] 每周趋势接口失败:', err);
        setTrendWeeks([]);
      })
      .finally(() => {
        setTrendLoading(false);
      });
  };

  /** 拉取待审核认知列表 (status: 0) */
  const loadItems = React.useCallback((page: number, options?: { silent?: boolean }): void => {
    if (!options?.silent) {
      setItemsLoading(true);
    }
    fetchCognitionItemList({ status: 0, page, pageSize: 10 })
      .then((res) => {
        const list = res.data || [];
        const lastPage = Number(res.last_page) || 1;
        const total = Number(res.total) || 0;

        // 若当前页已无数据但总数大于0且页码大于1（如整页裁决完毕），自动回退到上一页
        if (list.length === 0 && total > 0 && page > 1) {
          const prevPage = Math.min(page - 1, lastPage);
          setItemsPage(prevPage);
          loadItems(prevPage, options);
          return;
        }

        setItems(list);
        setItemsLastPage(lastPage);
        setItemsTotal(total);
      })
      .catch((err) => {
        console.warn('[SecondBrainView] 待审核认知列表接口失败:', err);
        if (!options?.silent) {
          setItems([]);
        }
      })
      .finally(() => {
        if (!options?.silent) {
          setItemsLoading(false);
        }
      });
  }, []);

  /** 拉取近 7 天每日自动吸收条数 */
  const loadCalendarDayCounts = React.useCallback(() => {
    const offsets = [0, 1, 2, 3, 4, 5, 6];
    offsets.forEach((offset) => {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() - offset);
      const pad = (n: number) => String(n).padStart(2, '0');
      const ymd = `${targetDate.getFullYear()}-${pad(targetDate.getMonth() + 1)}-${pad(targetDate.getDate())}`;
      fetchCognitionItemList({
        status: 1,
        auditSource: 1,
        createTimeStart: `${ymd} 00:00:00`,
        createTimeEnd: `${ymd} 23:59:59`,
        page: 1,
        pageSize: 1,
      })
        .then((res) => {
          const total = Number(res.total) || 0;
          setCalendarDayCounts((prev) => ({ ...prev, [offset]: total }));
        })
        .catch(() => {});
    });
  }, []);

  const calendarCountsLoadedRef = useRef(false);

  const selectedCalendarOffsetRef = useRef(selectedCalendarOffset);
  selectedCalendarOffsetRef.current = selectedCalendarOffset;

  /** 拉取 AI 自动吸收列表 (status: 1, auditSource: 1, 指定日期范围) */
  const loadTodayAdopted = React.useCallback((dayOffset = selectedCalendarOffsetRef.current) => {
    setTodayAdoptedLoading(true);
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() - dayOffset);
    const pad = (n: number) => String(n).padStart(2, '0');
    const ymd = `${targetDate.getFullYear()}-${pad(targetDate.getMonth() + 1)}-${pad(targetDate.getDate())}`;
    fetchCognitionItemList({
      status: 1,
      auditSource: 1, // 系统自动采纳
      createTimeStart: `${ymd} 00:00:00`,
      createTimeEnd: `${ymd} 23:59:59`,
      page: 1,
      pageSize: 50,
    })
      .then((res) => {
        const list = res.data || [];
        setTodayAdoptedList(list);
        setCalendarDayCounts((prev) => ({ ...prev, [dayOffset]: Number(res.total) || list.length }));
      })
      .catch((err) => { console.warn('[SecondBrainView] 自动吸收接口失败:', err); })
      .finally(() => { setTodayAdoptedLoading(false); });
  }, []);

  /** 采纳 */
  const handleAdopt = async (item: CognitionItem) => {
    if (actioningIds.has(item.node_id)) return;
    setActioning(item.node_id, true);
    try {
      const propToAdopt = (editingNodeId === item.node_id ? editingPropText : editedPropositions[item.node_id]) ?? item.proposition;
      const elabToAdopt = (editingNodeId === item.node_id ? editingElabText : editedElaborations[item.node_id]) ?? item.elaboration;
      await adoptCognitionItem({
        nodeId: item.node_id,
        proposition: propToAdopt,
        elaboration: elabToAdopt,
      });
      if (editingNodeId === item.node_id) {
        setEditingNodeId(null);
      }
      setItems((prev) => prev.filter((i) => i.node_id !== item.node_id));
      setSelectedNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(item.node_id);
        return next;
      });
      setItemsTotal((prev) => Math.max(0, prev - 1));
      setReviewedCount((prev) => prev + 1);
      loadStats();
      loadTodayAdopted();
      loadTrend();
      loadItems(itemsPage, { silent: true });
      showToast('success', item.replaces ? i18nService.t('secondBrainAdoptSuccessOverrideToast') : i18nService.t('secondBrainAdoptSuccessToast'));
    } catch (err: any) {
      console.warn('[SecondBrainView] 采纳失败:', err);
      showToast('error', i18nService.t('secondBrainAdoptFailToast', { error: err?.message || '' }));
    } finally {
      setActioning(item.node_id, false);
    }
  };

  /** 驳回 */
  const handleReject = async (item: CognitionItem) => {
    if (actioningIds.has(item.node_id)) return;
    setActioning(item.node_id, true);
    try {
      await rejectCognitionItem(item.node_id);
      if (editingNodeId === item.node_id) {
        setEditingNodeId(null);
      }
      setItems((prev) => prev.filter((i) => i.node_id !== item.node_id));
      setSelectedNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(item.node_id);
        return next;
      });
      setItemsTotal((prev) => Math.max(0, prev - 1));
      setReviewedCount((prev) => prev + 1);
      loadStats();
      loadItems(itemsPage, { silent: true });
      showToast('success', item.replaces ? i18nService.t('secondBrainRejectSuccessKeepToast') : i18nService.t('secondBrainRejectSuccessToast'));
    } catch (err: any) {
      console.warn('[SecondBrainView] 驳回失败:', err);
      showToast('error', i18nService.t('secondBrainRejectFailToast', { error: err?.message || '' }));
    } finally {
      setActioning(item.node_id, false);
    }
  };

  /** 切换单项选择状态 */
  const toggleSelectNode = (nodeId: number) => {
    setSelectedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  /** 批量采纳 */
  const handleBatchAdopt = async () => {
    if (selectedNodeIds.size === 0 || batchActionType !== null) return;
    const targetItems = items.filter((item) => selectedNodeIds.has(item.node_id));
    if (targetItems.length === 0) return;

    setBatchActionType('adopt');
    targetItems.forEach((i) => setActioning(i.node_id, true));

    try {
      const nodeIds = targetItems.map((i) => i.node_id);
      await batchAuditCognitionNodes({
        nodeIds,
        action: 'adopt',
      });

      setSelectedNodeIds(new Set());
      if (editingNodeId && selectedNodeIds.has(editingNodeId)) {
        setEditingNodeId(null);
      }

      setReviewedCount((prev) => prev + nodeIds.length);
      loadStats();
      loadTodayAdopted();
      loadTrend();
      loadItems(itemsPage, { silent: true });

      showToast('success', i18nService.t('secondBrainBatchAdoptSuccessToast', { count: nodeIds.length }));
    } catch (err: any) {
      console.warn('[SecondBrainView] 批量采纳失败:', err);
      showToast('error', err?.message || '批量采纳失败');
    } finally {
      targetItems.forEach((i) => setActioning(i.node_id, false));
      setBatchActionType(null);
    }
  };

  /** 批量驳回 */
  const handleBatchReject = async () => {
    if (selectedNodeIds.size === 0 || batchActionType !== null) return;
    const targetItems = items.filter((item) => selectedNodeIds.has(item.node_id));
    if (targetItems.length === 0) return;

    setBatchActionType('reject');
    targetItems.forEach((i) => setActioning(i.node_id, true));

    try {
      const nodeIds = targetItems.map((i) => i.node_id);
      await batchAuditCognitionNodes({
        nodeIds,
        action: 'reject',
      });

      setSelectedNodeIds(new Set());
      if (editingNodeId && selectedNodeIds.has(editingNodeId)) {
        setEditingNodeId(null);
      }

      setReviewedCount((prev) => prev + nodeIds.length);
      loadStats();
      loadItems(itemsPage, { silent: true });

      showToast('success', i18nService.t('secondBrainBatchRejectSuccessToast', { count: nodeIds.length }));
    } catch (err: any) {
      console.warn('[SecondBrainView] 批量驳回失败:', err);
      showToast('error', err?.message || '批量驳回失败');
    } finally {
      targetItems.forEach((i) => setActioning(i.node_id, false));
      setBatchActionType(null);
    }
  };

  /** 加载人设详情 */
  const loadPersona = async () => {
    setPersonaLoading(true);
    try {
      const data = await fetchPersonaDetail();
      setPersona(data);
      if (data && data.name?.trim() && data.business?.trim()) {
        setPersonaForm({
          name: data.name ?? '',
          business: data.business ?? '',
          industry: data.industry ?? '',
          positioning: data.positioning ?? '',
        });
      } else {
        setShowPersonaModal(true);
      }
    } catch (err) {
      console.warn('[SecondBrainView] 获取人设详情失败:', err);
      setShowPersonaModal(true);
    } finally {
      setPersonaLoading(false);
    }
  };

  /** 保存/完善人设信息 */
  const handleSavePersona = async () => {
    if (!personaForm.name.trim() || !personaForm.business.trim() || savingPersona) return;
    setSavingPersona(true);
    try {
      await updatePersona({
        name: personaForm.name.trim(),
        business: personaForm.business.trim(),
        industry: personaForm.industry.trim(),
        positioning: personaForm.positioning.trim(),
      });
      setPersona({
        name: personaForm.name.trim(),
        business: personaForm.business.trim(),
        industry: personaForm.industry.trim(),
        positioning: personaForm.positioning.trim(),
      });
      setShowPersonaModal(false);
      loadStats();
      showToast('success', i18nService.t('secondBrainPersonaSaveSuccessToast'));
    } catch (err: any) {
      console.warn('[SecondBrainView] 保存人设失败:', err);
      showToast('error', i18nService.t('secondBrainPersonaSaveFailToast', { error: err?.message || '' }));
    } finally {
      setSavingPersona(false);
    }
  };

  /** 挂载时拉取人设、统计、今日自动吸收和趋势 */
  useEffect(() => {
    loadPersona();
    loadStats();
    loadTodayAdopted();
    loadTrend();
  }, [loadTodayAdopted]);

  /** 翻页或挂载时拉取待审核认知列表 */
  useEffect(() => {
    setSelectedNodeIds(new Set());
    loadItems(itemsPage);
  }, [itemsPage, loadItems]);

  /** 拉取资料列表（根据当前 Tab 区分文档/对话/录音） */
  const loadDocs = React.useCallback((tab: MaterialTab, page: number) => {
    setDocsLoading(true);
    if (tab === '对话') {
      fetchChatList({ page, pageSize: 10 })
        .then((res) => {
          if (materialTab !== '对话') return;
          const list: DocumentItem[] = (res.data || []).map((item) => ({
            type: 'chat',
            id: item.chat_id,
            name: item.name,
            extract_status: item.extract_status,
            extract_count: item.extract_count,
            create_time: Number(item.create_time) || 0,
          }));
          setDocs(list);
          setDocsLastPage(Number(res.last_page) || 1);
          setDocsTotal(Number(res.total) || 0);
        })
        .catch((err) => { console.warn('[SecondBrainView] 对话列表接口失败:', err); })
        .finally(() => { setDocsLoading(false); });
    } else if (tab === '录音') {
      fetchAudioList({ page, pageSize: 10 })
        .then((res) => {
          if (materialTab !== '录音') return;
          const rawList = res.data || [];
          const list: DocumentItem[] = rawList.map((item) => ({
            type: 'audio' as any,
            id: item.audio_id,
            name: item.name,
            extract_status: item.extract_status,
            extract_count: item.extract_count,
            create_time: Number(item.create_time) || 0,
          }));
          setDocs(list);
          setDocsLastPage(Number(res.last_page) || 1);
          setDocsTotal(Number(res.total) || 0);
        })
        .catch((err) => { console.warn('[SecondBrainView] 录音音频列表接口失败:', err); })
        .finally(() => { setDocsLoading(false); });
    } else {
      fetchDocumentList({ page, pageSize: 10 })
        .then((res) => {
          if (materialTab !== '文档') return;
          const list: DocumentItem[] = (res.data || []).map((item) => ({
            type: 'document',
            id: item.document_id,
            name: item.name,
            extract_status: item.extract_status,
            extract_count: item.extract_count,
            create_time: Number(item.create_time) || 0,
          }));
          setDocs(list);
          setDocsLastPage(Number(res.last_page) || 1);
          setDocsTotal(Number(res.total) || 0);
        })
        .catch((err) => { console.warn('[SecondBrainView] 资料文档列表接口失败:', err); })
        .finally(() => { setDocsLoading(false); });
    }
  }, [materialTab]);

  /** 资料 Tab 或页码切换时拉取资料列表 */
  useEffect(() => {
    loadDocs(materialTab, docsPage);
  }, [loadDocs, materialTab, docsPage]);

  const loadDocsRef = useRef(loadDocs);
  loadDocsRef.current = loadDocs;
  const loadStatsRef = useRef(loadStats);
  loadStatsRef.current = loadStats;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  /** 监听自动同步成功事件，自动刷新列表与统计 */
  useEffect(() => {
    let isMounted = true;
    const handleDocUploaded = (e: Event) => {
      if (!isMounted) return;
      const customEvt = e as CustomEvent<{ count: number }>;
      const count = customEvt.detail?.count ?? 1;
      loadDocsRef.current('文档', 1);
      loadStatsRef.current();
      showToastRef.current('success', i18nService.t('secondBrainAutoSyncUploadedToast', { count }));
    };
    window.addEventListener('secondBrain:docUploaded', handleDocUploaded);

    return () => {
      isMounted = false;
      window.removeEventListener('secondBrain:docUploaded', handleDocUploaded);
    };
  }, []);

  /** Tab 切换处理（即刻清空历史列表，重置回第 1 页） */
  const handleTabChange = (tab: MaterialTab) => {
    if (tab === materialTab) return;
    setDocs([]);
    setDocsTotal(0);
    setDocsLastPage(1);
    setDocsLoading(true);
    setMaterialTab(tab);
    if (docsPage !== 1) {
      setDocsPage(1);
    }
  };

  /** 点击上传资料触发文件选择框 */
  const handleUploadClick = () => {
    if (uploading) return;
    fileInputRef.current?.click();
  };

  /** 文件选择回调：批量支持 预签名 -> TOS 上传 -> 创建记录 -> 刷新列表 */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    e.target.value = '';

    const unsupportedFiles: string[] = [];
    const oversizedFiles: string[] = [];
    const validFiles: File[] = [];

    for (const file of files) {
      // 忽略隐藏文件与 Office 临时锁文件（如 ~$xxx.docx）
      if (file.name.startsWith('.') || file.name.startsWith('~$')) {
        continue;
      }
      const ext = '.' + file.name.split('.').pop()?.toLowerCase();
      if (!SECOND_BRAIN_SUPPORTED_EXTENSIONS.includes(ext as any)) {
        unsupportedFiles.push(file.name);
      } else if (file.size > SECOND_BRAIN_MAX_FILE_SIZE) {
        oversizedFiles.push(file.name);
      } else {
        validFiles.push(file);
      }
    }

    if (unsupportedFiles.length > 0) {
      showToast(
        'error',
        i18nService.t('secondBrainFileFormatUnsupportedToast', {
          name: unsupportedFiles.join(', '),
          exts: SECOND_BRAIN_SUPPORTED_EXTENSIONS.join('、'),
        }),
      );
    }

    if (oversizedFiles.length > 0) {
      showToast('error', i18nService.t('secondBrainFileSizeExceededToast', { name: oversizedFiles.join(', ') }));
    }

    if (validFiles.length === 0) return;

    setUploading(true);

    const uploadItems = validFiles.map((file) => {
      let filePath: string | undefined;
      try {
        filePath = window.electron.dialog?.getPathForFile?.(file);
      } catch {
        // ignore
      }
      if (!filePath && (file as any).path) {
        filePath = (file as any).path;
      }
      return {
        name: file.name,
        content: file,
        filePath,
        mtimeMs: file.lastModified || Date.now(),
      };
    });

    const result = await batchUploadDocuments(uploadItems);

    if (result.realUploadedCount > 0) {
      loadDocs(materialTab, 1);
      loadStats();
    }

    if (result.failedItems.length === 0) {
      if (result.truncatedCount > 0) {
        showToast(
          'info',
          i18nService.t('secondBrainUploadMaxBatchToast', {
            count: result.realUploadedCount,
            max: SECOND_BRAIN_MAX_BATCH_COUNT,
            truncated: result.truncatedCount,
          }),
        );
      } else if (result.realUploadedCount > 0 && result.skippedCount > 0) {
        showToast('success', i18nService.t('secondBrainUploadSuccessSkippedToast', {
          count: result.realUploadedCount,
          skipped: result.skippedCount,
        }));
      } else if (result.realUploadedCount > 0) {
        showToast(
          'success',
          validFiles.length === 1
            ? i18nService.t('secondBrainUploadSingleSuccessToast', { name: validFiles[0].name })
            : i18nService.t('secondBrainUploadBatchSuccessToast', { count: result.realUploadedCount }),
        );
      } else if (result.skippedCount > 0) {
        showToast(
          'info',
          validFiles.length === 1
            ? i18nService.t('secondBrainUploadAlreadyExistsToast', { name: validFiles[0].name })
            : i18nService.t('secondBrainUploadAllSkippedToast', { count: result.skippedCount }),
        );
      }
    } else {
      const failSummary = result.failedItems.map((f) => `${f.name} (${f.error})`).join('；');
      if (result.realUploadedCount > 0) {
        showToast('error', i18nService.t('secondBrainUploadPartialFailToast', {
          count: result.realUploadedCount,
          failCount: result.failedItems.length,
          summary: failSummary,
        }));
      } else {
        showToast('error', i18nService.t('secondBrainUploadFailToast', { summary: failSummary }));
      }
    }

    setUploading(false);
  };

  /** 下载资料 */
  const handleDownload = async (docId: number) => {
    if (downloadingId === docId) return;
    setDownloadingId(docId);
    try {
      const res = await downloadDocument(docId);
      if (res.download_url) {
        const a = document.createElement('a');
        a.href = res.download_url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.click();
        showToast('success', i18nService.t('secondBrainDownloadStartedToast'));
      }
    } catch (err: any) {
      console.warn('[SecondBrainView] 获取下载地址失败:', err);
      showToast('error', i18nService.t('secondBrainDownloadFailToast', { error: err?.message || '' }));
    } finally {
      setDownloadingId(null);
    }
  };

  /** 重新萃取资料/音频 */
  const handleReExtract = async (docId: number, isAudio = false) => {
    if (reExtractingId === docId) return;
    setReExtractingId(docId);
    try {
      if (isAudio) {
        await reExtractAudio(docId);
      } else {
        await reExtractDocument(docId);
      }
      loadDocs(materialTab, docsPage);
      loadStats();
      showToast('success', i18nService.t('secondBrainReExtractSuccessToast'));
    } catch (err: any) {
      console.warn('[SecondBrainView] 重新萃取失败:', err);
      showToast('error', i18nService.t('secondBrainReExtractFailToast', { error: err?.message || '' }));
    } finally {
      setReExtractingId(null);
    }
  };

  /** 确认删除 */
  const handleConfirmDelete = async () => {
    if (!deletingDoc || deleting) return;
    setDeleting(true);
    const docName = deletingDoc.name;
    const isChat = deletingDoc.type === 'chat';
    const isAudio = (deletingDoc.type as any) === 'audio';
    const typeLabel = isChat ? i18nService.t('secondBrainUnitChat') : isAudio ? i18nService.t('secondBrainUnitAudio') : i18nService.t('secondBrainUnitDoc');
    try {
      if (isChat) {
        await deleteChat(deletingDoc.id);
      } else if (isAudio) {
        await deleteAudio(deletingDoc.id);
      } else {
        await deleteDocument(deletingDoc.id);
      }
      setDeletingDoc(null);
      loadDocs(materialTab, docsPage);
      loadStats();
      showToast('success', i18nService.t('secondBrainDeleteSuccessToast', { type: typeLabel, name: docName }));
    } catch (err: any) {
      console.warn('[SecondBrainView] 删除失败:', err);
      showToast('error', i18nService.t('secondBrainDeleteFailToast', { error: err?.message || '' }));
    } finally {
      setDeleting(false);
    }
  };

  /** 原型款通用居中分页器 */
  const renderPager = (
    page: number,
    lastPage: number,
    total: number,
    onPageChange: (p: number) => void,
    unitName: string
  ) => {
    if (lastPage <= 1) return null;
    return (
      <div className="flex items-center justify-center gap-3.5 pt-4 border-t border-[var(--hc-border-divider)] text-xs select-none">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="hc-btn hc-btn-coral-hover min-w-[76px] h-7 px-3 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {i18nService.t('secondBrainPrevPage')}
        </button>
        <div className="flex items-center gap-1 font-mono tabular-nums">
          <span className="text-[var(--lobster-primary)] font-bold text-[15px]">{page}</span>
          <span className="text-secondary/60 font-medium">/</span>
          <span className="text-secondary font-semibold text-xs">{lastPage}</span>
        </div>
        <button
          type="button"
          disabled={page >= lastPage}
          onClick={() => onPageChange(page + 1)}
          className="hc-btn hc-btn-coral-hover min-w-[76px] h-7 px-3 text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {i18nService.t('secondBrainNextPage')}
        </button>
        <span
          className="text-secondary text-[11px] ml-1 tabular-nums"
          dangerouslySetInnerHTML={{
            __html: i18nService.t('secondBrainTotalCount', {
              count: `<b class="text-foreground font-semibold">${total}</b>`,
              unit: unitName,
            }),
          }}
        />
      </div>
    );
  };

  return (
    <div data-skin-management-page="true" data-hc-accent="coral" className="relative z-10 flex-1 flex flex-col bg-background h-full overflow-hidden">
      {/* 顶部 Header */}
      <div className="draggable flex h-12 items-center justify-between px-4 border-b border-border shrink-0">
        <div className="flex items-center gap-2">
          {isSidebarCollapsed && (
            <button
              type="button"
              className="non-draggable p-1.5 text-secondary hover:text-foreground hover:bg-surface-raised rounded-md transition-colors"
              onClick={onToggleSidebar}
              title={i18nService.t('secondBrainExpandSidebar')}
            >
              <SidebarToggleIcon className="w-4 h-4" isCollapsed={isSidebarCollapsed ?? false} />
            </button>
          )}
          <h1 className={`${MANAGEMENT_PAGE_TITLE_TEXT} font-semibold text-foreground`}>
            {i18nService.t('secondBrainTitle')}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {updateBadge}
        </div>
      </div>

      {/* 隐藏文件输入框（支持批量与常见格式） */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={SECOND_BRAIN_SUPPORTED_EXTENSIONS.join(',')}
        onChange={handleFileChange}
        className="hidden"
      />

      {/* 页面内容区域 */}
      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
        {personaLoading ? (
          <div className="h-full flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-3 text-secondary text-xs">
              <div className="w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
              <span>{i18nService.t('secondBrainLoading')}</span>
            </div>
          </div>
        ) : !hasValidPersona ? (
          <div className="h-full flex flex-col items-center justify-center py-24 text-center px-4 space-y-3">
            <div className="w-14 h-14 rounded-[14px] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] flex items-center justify-center text-3xl">
              🧠
            </div>
            <h3 className="text-base font-bold text-foreground">{i18nService.t('secondBrainPersonaModalTitle')}</h3>
            <p className="text-xs text-secondary max-w-sm">
              {i18nService.t('secondBrainPersonaModalSubtitle')}
            </p>
            <button
              type="button"
              onClick={() => setShowPersonaModal(true)}
              className="mt-2 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-white hover:bg-primary-hover transition-colors shadow-sm cursor-pointer"
            >
              {i18nService.t('secondBrainPersonaCompleteBtn')}
            </button>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[1040px] px-8 py-7 space-y-6 hc-view-enter">

          {/* 1. 我的判断库（统领大卡片 .hero） */}
          <div className="hc-card p-[22px_24px_20px] space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-[18px] border-b border-[var(--hc-border-divider)]">
              <div className="flex items-center gap-3.5">
                <div className="w-[46px] h-[46px] shrink-0 rounded-[12px] bg-gradient-to-br from-[var(--lobster-primary)] to-[var(--lobster-primary-hover)] text-white flex items-center justify-center hc-mark-halo">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M13 7 9 13h4l-1 4 4-6h-4l1-4Z" />
                  </svg>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-semibold text-[var(--lobster-primary)] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] rounded-[4px] px-2 py-[1.5px] tracking-[1px]">
                      老板
                    </span>
                    <h2 className="text-[16px] font-semibold text-foreground tracking-[-0.2px]">
                      {persona?.name ? i18nService.t('secondBrainUserPersonaTitle', { name: persona.name }) : i18nService.t('secondBrainBossPersonaTitle')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowPersonaModal(true)}
                      className="text-[11.5px] text-secondary hover:text-[var(--lobster-primary)] underline ml-1 font-normal cursor-pointer transition-colors"
                    >
                      {i18nService.t('secondBrainPersonaProfileBtn')}
                    </button>
                  </div>
                  <p
                    className="text-[12px] text-secondary leading-snug"
                    dangerouslySetInnerHTML={{
                      __html: i18nService.t('secondBrainPersonaRequiredNotice', {
                        count: `<b class="text-foreground font-semibold">${stats?.adopted_count ?? 0}</b>`,
                      }),
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0 self-end md:self-auto">
                <div className="relative group">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={handleUploadClick}
                    className="hc-btn hc-btn-primary text-[13px] px-[18px] py-[9px] rounded-[9px] font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {uploading ? i18nService.t('secondBrainUploadingBtn') : i18nService.t('secondBrainUploadDocBtn')}
                  </button>
                  <div className="pointer-events-none absolute right-0 bottom-full mb-2 z-20 whitespace-nowrap rounded-xl bg-black/90 dark:bg-black px-3.5 py-1.5 text-xs font-medium text-white shadow-lg opacity-0 group-hover:opacity-100 transition-all duration-200">
                    {i18nService.t('secondBrainUploadDocTip')}
                  </div>
                </div>
              </div>
            </div>

            {/* 3 个大字重指标格 (.hstats) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* 格子 1：持续学习 */}
              <div className="hc-card-sm bg-surface border-[var(--hc-border-divider)] p-[14px_16px] transition-colors hover:border-[var(--hc-border-control)]">
                <div className="text-[11px] text-secondary font-medium mb-1">{i18nService.t('secondBrainStatContinuousLearn')}</div>
                <div className="text-[24px] font-semibold text-foreground tracking-[-0.5px] tabular-nums leading-tight flex items-baseline">
                  {statsLoading ? '--' : stats?.learning_days ?? 0}
                  <span className="text-xs font-medium text-secondary ml-1">{i18nService.t('secondBrainStatContinuousLearnDays')}</span>
                </div>
                <div
                  className="text-[10.5px] text-secondary mt-1.5 tabular-nums"
                  dangerouslySetInnerHTML={{
                    __html: i18nService.t('secondBrainStatUsageToday', {
                      count: `<b class="text-[var(--lobster-primary)] font-semibold">${stats?.usage_count_today ?? 0}</b>`,
                    }),
                  }}
                />
              </div>

              {/* 格子 2：学习资料 */}
              <div className="hc-card-sm bg-surface border-[var(--hc-border-divider)] p-[14px_16px] transition-colors hover:border-[var(--hc-border-control)]">
                <div className="text-[11px] text-secondary font-medium mb-1">{i18nService.t('secondBrainStatMaterials')}</div>
                <div className="text-[24px] font-semibold text-foreground tracking-[-0.5px] tabular-nums leading-tight flex items-baseline">
                  {statsLoading ? '--' : stats?.material_count ?? 0}
                  {i18nService.t('secondBrainStatMaterialsCount') && (
                    <span className="text-xs font-medium text-secondary ml-1">{i18nService.t('secondBrainStatMaterialsCount')}</span>
                  )}
                </div>
                <div
                  className="text-[10.5px] text-secondary mt-1.5 tabular-nums"
                  dangerouslySetInnerHTML={{
                    __html: i18nService.t('secondBrainStatUploads7d', {
                      count: `<b class="text-foreground font-semibold">${stats?.material_count_7d ?? 0}</b>`,
                    }),
                  }}
                />
              </div>

              {/* 格子 3：已形成认知 */}
              <div
                onClick={() => {
                  const el = document.getElementById('sec-cognition-privacy');
                  el?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="hc-card-sm bg-surface border-[var(--hc-border-divider)] p-[14px_16px] transition-colors hover:border-[var(--hc-border-control)] cursor-pointer"
              >
                <div className="text-[11px] text-secondary font-medium mb-1">{i18nService.t('secondBrainStatAdoptedCognition')}</div>
                <div className="text-[24px] font-semibold text-foreground tracking-[-0.5px] tabular-nums leading-tight flex items-baseline">
                  {statsLoading ? '--' : stats?.adopted_count ?? 0}
                  <span className="text-xs font-medium text-secondary ml-1">{i18nService.t('secondBrainStatAdoptedItems')}</span>
                </div>
                <div
                  className="text-[10.5px] text-secondary mt-1.5 tabular-nums"
                  dangerouslySetInnerHTML={{
                    __html: i18nService.t('secondBrainStatYesterdayNew', {
                      count: `<b class="text-[var(--lobster-primary)] font-semibold">${stats?.adopted_count_yesterday ?? 0}</b>`,
                    }),
                  }}
                />
              </div>
            </div>
          </div>

          {/* 1.5 今日待确认行动横幅 (.tdy) */}
          {(() => {
            const pendingCount = stats?.pending_count ?? itemsTotal ?? 0;
            const todayDone = reviewedCount;
            const totalToday = todayDone + pendingCount;
            const pct = totalToday > 0 ? Math.round((todayDone / totalToday) * 100) : 0;
            const radius = 27;
            const circumference = 2 * Math.PI * radius;
            const strokeDashoffset = circumference * (1 - pct / 100);

            return (
              <div className="relative overflow-hidden rounded-[15px] border border-[var(--lobster-primary-muted)] bg-[var(--lobster-primary-muted)]/60 px-6 py-[19px] pl-[26px] flex flex-col sm:flex-row sm:items-center gap-[22px] shadow-subtle">
                <div className="absolute left-0 top-0 bottom-0 w-[3.5px] bg-[var(--lobster-primary)]" />

                {/* 左侧环形进度 */}
                <div className="relative w-[66px] h-[66px] shrink-0 flex items-center justify-center">
                  <svg className="w-[66px] h-[66px] -rotate-90" viewBox="0 0 66 66">
                    <circle
                      cx="33"
                      cy="33"
                      r={radius}
                      fill="none"
                      stroke="var(--lobster-primary-muted)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="33"
                      cy="33"
                      r={radius}
                      fill="none"
                      stroke="var(--lobster-primary)"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-baseline justify-center pt-[22px] text-[17px] font-bold tracking-[-0.03em] text-[var(--lobster-primary)] tabular-nums">
                    {pct}
                    <em className="not-italic text-[9px] font-semibold ml-[0.5px]">%</em>
                  </div>
                </div>

                {/* 中间文案 */}
                <div className="flex-1 min-w-0">
                  <div className="text-[16px] font-semibold text-[#2A1C14] dark:text-foreground tracking-[-0.01em] flex items-baseline gap-1.5 flex-wrap">
                    {pendingCount > 0 ? (
                      <>
                        <span>今天还有</span>
                        <b className="text-[22px] font-bold text-[var(--lobster-primary)] tracking-[-0.03em] tabular-nums leading-none">{pendingCount}</b>
                        <span>条等你拍板</span>
                      </>
                    ) : (
                      '今日待拍板已全部清完'
                    )}
                  </div>
                  <div className="text-[11.5px] text-[#8C6A57] dark:text-secondary mt-[5px] leading-[1.6]">
                    昨日新增 <b className="text-[#6E4E3C] dark:text-foreground font-semibold tabular-nums">{stats?.adopted_count_yesterday ?? 0}</b> 条 · 今日已自动吸收 <b className="text-[#6E4E3C] dark:text-foreground font-semibold tabular-nums">{todayAdoptedList.length}</b> 条，其余拿不准的等你拍板
                  </div>
                  <div className="flex items-center gap-[9px] mt-[10px] text-[11px] text-[#9C7A66] dark:text-secondary tabular-nums">
                    <span className="inline-flex items-center gap-1 bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] rounded-full px-[9px] py-[3px] font-semibold leading-none">
                      已确认 <b className="font-semibold">{todayDone}</b> / <b className="font-semibold">{totalToday}</b> 条
                    </span>
                  </div>
                </div>

                {/* 右侧 CTA */}
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('s-pending');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="shrink-0 inline-flex items-center gap-2 text-[13px] font-semibold text-white bg-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)] rounded-[11px] px-[19px] py-[11px] cursor-pointer shadow-sm transition-all duration-150 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.985]"
                >
                  <span>现在过一遍</span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            );
          })()}

          {/* 2. 今日 AI 自动吸收（单行折叠 + 日历选天 + 点击展开） */}
          <div className="hc-card overflow-hidden transition-all">
            <div
              onClick={() => {
                const willExpand = isUpgradeCollapsed;
                setIsUpgradeCollapsed(!isUpgradeCollapsed);
                if (willExpand && !calendarCountsLoadedRef.current) {
                  calendarCountsLoadedRef.current = true;
                  loadCalendarDayCounts();
                }
              }}
              className="flex items-center gap-2.5 px-5 py-3.5 cursor-pointer select-none hover:bg-[var(--hc-surface-hover)] transition-colors"
            >
              <div className="w-[26px] h-[26px] rounded-lg bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] flex items-center justify-center shrink-0">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
                </svg>
              </div>

              <span className="text-[12.5px] text-foreground flex-1">
                <b>今日 AI 自动吸收 {todayAdoptedList.length} 条</b> · 已自动沉淀到第二大脑，AI 拿不准的才会出现在下面等你拍板
              </span>

              <div className="flex items-center gap-1.5 text-xs font-medium text-secondary hover:text-foreground transition-colors ml-auto shrink-0 select-none">
                <span>{isUpgradeCollapsed ? '展开' : '收起'}</span>
                <svg
                  className={`w-4 h-4 text-secondary/80 transition-transform duration-200 ${isUpgradeCollapsed ? '' : 'rotate-180'}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </div>
            </div>

            {/* 展开内容 */}
            {!isUpgradeCollapsed && (
              <div className="border-t border-[var(--hc-border-divider)] px-5 py-4 bg-background/40 space-y-3">
                {/* 7天日历栏 */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {[0, 1, 2, 3, 4, 5, 6].map((offset) => {
                    const d = new Date();
                    d.setDate(d.getDate() - offset);
                    const isSelected = selectedCalendarOffset === offset;
                    const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
                    const dayLabel = offset === 0 ? '今天' : offset === 1 ? '昨天' : weekNames[d.getDay()];
                    const pad = (n: number) => String(n).padStart(2, '0');
                    const dateStr = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                    const count = calendarDayCounts[offset] ?? (offset === 0 ? todayAdoptedList.length : 0);

                    return (
                      <button
                        key={offset}
                        type="button"
                        onClick={() => {
                          setSelectedCalendarOffset(offset);
                          setAbsorbPage(1);
                          loadTodayAdopted(offset);
                        }}
                        className={`flex-1 min-w-[86px] rounded-[10px] border py-2 px-2.5 text-center transition-all cursor-pointer tabular-nums ${
                          isSelected
                            ? 'bg-[var(--lobster-primary-muted)] border-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)]'
                            : 'bg-surface border-[var(--hc-border-divider)] text-secondary hover:border-[var(--hc-border-control)] hover:bg-[var(--hc-surface-hover)]'
                        }`}
                      >
                        <div className={`text-[10.5px] ${isSelected ? 'text-[var(--lobster-primary-hover)] font-semibold' : 'text-secondary/70'}`}>
                          {dayLabel}
                        </div>
                        <div className={`text-[12px] font-medium mt-0.5 ${isSelected ? 'text-[var(--lobster-primary-hover)] font-semibold' : 'text-foreground'}`}>
                          {dateStr}
                        </div>
                        <div className={`text-[11px] mt-1 ${isSelected ? 'text-[var(--lobster-primary)] font-semibold' : 'text-secondary/80'}`}>
                          {count} 条
                        </div>
                      </button>
                    );
                  })}
                </div>

                {todayAdoptedLoading && (
                  <div className="py-6 text-center text-xs text-secondary/60">{i18nService.t('secondBrainTrendsLoading')}</div>
                )}
                {!todayAdoptedLoading && todayAdoptedList.length === 0 && (
                  <div className="py-6 text-center text-xs text-secondary">
                    {i18nService.t('secondBrainAutoAbsorbEmpty')}
                  </div>
                )}
                {!todayAdoptedLoading && todayAdoptedList.length > 0 && (() => {
                  const ABSORB_PAGE_SIZE = 5;
                  const absorbTotalPages = Math.max(1, Math.ceil(todayAdoptedList.length / ABSORB_PAGE_SIZE));
                  const currentAbsorbPage = Math.min(absorbPage, absorbTotalPages);
                  const currentAbsorbItems = todayAdoptedList.slice(
                    (currentAbsorbPage - 1) * ABSORB_PAGE_SIZE,
                    currentAbsorbPage * ABSORB_PAGE_SIZE
                  );

                  return (
                    <div className="space-y-2.5">
                      {currentAbsorbItems.map((item) => (
                        <div
                          key={item.node_id}
                          className="bg-surface border border-[var(--hc-border-divider)] rounded-[12px] p-3.5 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-[10.5px] font-semibold text-[var(--lobster-primary-hover)] bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] rounded px-2 py-0.5">
                              + 新增
                            </span>
                            <span className="text-[10.5px] text-secondary bg-surface-raised border border-[var(--hc-border-divider)] rounded px-2 py-0.5">
                              {getLayerLabel(item.layer)}
                            </span>
                            <span className="text-[10.5px] text-secondary/60 ml-auto tabular-nums">
                              {formatTimestamp(item.create_time)}
                            </span>
                          </div>
                          <div className="text-[13.5px] font-semibold text-foreground leading-[1.65]">
                            「{item.proposition}」
                          </div>
                          {item.elaboration && (
                            <div className="text-[12px] text-secondary leading-[1.7]">
                              {item.elaboration}
                            </div>
                          )}
                          <div className="flex items-center gap-1.5 text-[11px] text-secondary/80 pt-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] inline-block shrink-0" />
                            <span>
                              {item.source_type === 1
                                ? '来自文档 · 已写入第二大脑'
                                : item.source_type === 2
                                ? '来自对话 · 已写入第二大脑'
                                : item.source_type === 3
                                ? '来自音频 · 已写入第二大脑'
                                : '来自 AI 归纳 · 已写入第二大脑'}
                            </span>
                          </div>
                        </div>
                      ))}

                      {todayAdoptedList.length > ABSORB_PAGE_SIZE && (
                        <div className="flex items-center justify-between pt-3 border-t border-[var(--hc-border-divider)] text-xs text-secondary tabular-nums">
                          <button
                            type="button"
                            disabled={currentAbsorbPage <= 1}
                            onClick={() => setAbsorbPage((p) => Math.max(1, p - 1))}
                            className="hc-btn hc-btn-coral-hover px-3 py-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            ‹ 上一页
                          </button>
                          <span className="font-medium">
                            <b className="text-foreground">{currentAbsorbPage}</b> / {absorbTotalPages} 页 (共 {todayAdoptedList.length} 条)
                          </span>
                          <button
                            type="button"
                            disabled={currentAbsorbPage >= absorbTotalPages}
                            onClick={() => setAbsorbPage((p) => Math.min(absorbTotalPages, p + 1))}
                            className="hc-btn hc-btn-coral-hover px-3 py-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            下一页 ›
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* 2. 等你拍板区 (#s-pending) */}
          <div id="s-pending" className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="text-[15.5px] font-semibold text-foreground tracking-[-0.1px]">
                  {i18nService.t('secondBrainPendingTitle')}
                </h2>
                <span className="text-[12px] text-secondary">
                  {i18nService.t('secondBrainPendingSubtitle')}
                </span>
              </div>

              {/* 右侧：剩 N 条 + 批量按钮 */}
              <div className="flex items-center gap-2.5 self-end sm:self-auto shrink-0">
                <span className="text-[12.5px] font-semibold text-foreground/80 bg-surface-raised px-2.5 py-0.5 rounded-[6px] tabular-nums">
                  剩 {itemsTotal} 条
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (isBatchMode) {
                      setSelectedNodeIds(new Set());
                    }
                    setIsBatchMode(!isBatchMode);
                  }}
                  className={`hc-btn text-xs px-3.5 py-1.5 ${
                    isBatchMode
                      ? 'bg-[var(--lobster-primary)] text-white border-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)]'
                      : 'hc-btn-coral-hover'
                  }`}
                >
                  {isBatchMode ? '退出批量' : '批量'}
                </button>
              </div>
            </div>

            <div className="hc-card overflow-hidden">
            {/* 批量操作条 (batchbar) */}
            {isBatchMode && (
              <div className="flex items-center gap-3 bg-surface-raised/70 border-b border-[var(--hc-border-divider)] px-5 py-3 flex-wrap transition-all">
                <span className="text-xs text-foreground font-medium tabular-nums">
                  已选 <b className="font-semibold text-[var(--lobster-primary)]">{selectedNodeIds.size}</b> 条
                </span>
                <span className="text-[11px] text-secondary hidden md:inline">
                  批量采纳＝全部写入第二大脑 · 批量驳回＝全部不收
                </span>
                <div className="flex-1" />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedNodeIds.size === 0 || batchActionType !== null}
                    onClick={handleBatchAdopt}
                    className="hc-btn hc-btn-coral-hover text-xs px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {batchActionType === 'adopt' ? i18nService.t('secondBrainPendingBatchAdopting') : '批量采纳'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedNodeIds.size === 0 || batchActionType !== null}
                    onClick={handleBatchReject}
                    className="hc-btn hc-btn-coral-hover text-xs px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {batchActionType === 'reject' ? i18nService.t('secondBrainPendingBatchRejecting') : '批量驳回'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNodeIds(new Set())}
                    className="text-xs text-secondary hover:text-[var(--lobster-primary)] px-2 py-1 transition-colors cursor-pointer"
                  >
                    取消选择
                  </button>
                </div>
              </div>
            )}

            {/* 加载中 */}
            {itemsLoading && (
              <div className="flex items-center justify-center py-12">
                <span className="text-xs text-secondary/60">{i18nService.t('secondBrainTrendsLoading')}</span>
              </div>
            )}

            {/* 空状态 */}
            {!itemsLoading && items.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="h-10 w-10 rounded-full bg-surface-raised border border-[var(--hc-border-divider)] flex items-center justify-center mb-2 text-secondary font-bold">
                  ✓
                </div>
                <p className="text-xs font-semibold text-foreground">{i18nService.t('secondBrainPendingEmptyTitle')}</p>
                <p className="text-[11px] text-secondary mt-0.5">{i18nService.t('secondBrainPendingEmptySubtitle')}</p>
              </div>
            )}

            {/* 待审核列表 */}
            {!itemsLoading && items.length > 0 && (
              <div className="divide-y divide-[var(--hc-border-divider)]">
                {items.map((item) => {
                  const isConflict = Boolean(item.replaces);
                  const isEditing = editingNodeId === item.node_id;
                  const isSelected = selectedNodeIds.has(item.node_id);
                  const isActioning = actioningIds.has(item.node_id);

                  return (
                    <div
                      key={item.node_id}
                      className={`px-[21px] pt-4 pb-[15px] transition-colors space-y-2.5 ${
                        isSelected ? 'bg-[var(--lobster-primary-muted)]/50' : 'hover:bg-[#FDFAF8] dark:hover:bg-[var(--hc-surface-hover)]/45'
                      }`}
                    >
                      {/* 顶部标签与来源 */}
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isBatchMode && (
                            <label className="flex items-center cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                disabled={isActioning || batchActionType !== null}
                                onChange={() => toggleSelectNode(item.node_id)}
                                className="rounded border-[var(--hc-border-control)] accent-[var(--lobster-primary)] text-[var(--lobster-primary)] focus:ring-0 focus:outline-hidden h-3.5 w-3.5 cursor-pointer disabled:opacity-50"
                              />
                            </label>
                          )}
                          <span className="text-[12px] font-semibold text-foreground bg-surface-raised border border-[var(--hc-border-divider)] px-2.5 py-0.5 rounded-[6px]">
                            {getLayerLabel(item.layer)}
                          </span>
                          <span className={`text-[11px] font-medium ${isConflict ? 'text-[var(--lobster-primary)]' : 'text-secondary'}`}>
                            {isConflict ? i18nService.t('secondBrainPendingConflictBadge') : i18nService.t('secondBrainPendingCandidateBadge')}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-[#ADA6A0] dark:text-muted ml-auto tabular-nums">
                          {item.source_type === 1 && (item.source_name ? i18nService.t('secondBrainPendingSourceNamed', { source: item.source_name }) : i18nService.t('secondBrainPendingSourceDoc'))}
                          {item.source_type === 2 && (item.source_name ? i18nService.t('secondBrainPendingSourceNamed', { source: item.source_name }) : i18nService.t('secondBrainPendingSourceChat'))}
                          {item.source_type === 3 && (item.source_name ? i18nService.t('secondBrainPendingSourceNamed', { source: item.source_name }) : i18nService.t('secondBrainPendingSourceAudio'))}
                          {item.source_type === 9 && (item.source_name ? i18nService.t('secondBrainPendingSourceNamed', { source: item.source_name }) : i18nService.t('secondBrainPendingSourceGeneral'))}
                          {` · ${formatTimestamp(item.create_time)}`}
                        </span>
                      </div>

                      {/* 编辑态 */}
                      {isEditing ? (
                        <div className="space-y-2.5 pt-1">
                          <div>
                            <label className="block text-[11px] font-medium text-secondary mb-1">
                              {i18nService.t('secondBrainPendingEditTitleLabel')}
                            </label>
                            <input
                              type="text"
                              autoFocus
                              value={editingPropText}
                              onChange={(e) => setEditingPropText(e.target.value)}
                              placeholder={i18nService.t('secondBrainPendingEditTitlePlaceholder')}
                              className="w-full rounded-[9px] border border-[var(--lobster-primary)] bg-surface px-3 py-2 text-xs font-semibold text-foreground outline-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-secondary mb-1">
                              {i18nService.t('secondBrainPendingEditContentLabel')}
                            </label>
                            <textarea
                              rows={3}
                              value={editingElabText}
                              onChange={(e) => setEditingElabText(e.target.value)}
                              placeholder={i18nService.t('secondBrainPendingEditContentPlaceholder')}
                              className="w-full rounded-[9px] border border-[var(--lobster-primary)] bg-surface px-3 py-2 text-xs text-foreground outline-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 resize-none leading-relaxed"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="hc-btn hc-btn-coral-hover px-3 py-1.5 text-xs"
                            >
                              {i18nService.t('secondBrainPendingCancelEdit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => saveEditing(item.node_id)}
                              className="hc-btn hc-btn-primary px-3 py-1.5 text-xs"
                            >
                              {i18nService.t('secondBrainPendingFinishEdit')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* 展示态：普通认知 vs 冲突对比认知 */
                        <>
                          {isConflict ? (
                            <div className="space-y-2.5">
                              {/* VS 对比框 */}
                              <div className="grid grid-cols-[minmax(0,1fr)_38px_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_42px_minmax(0,1fr)] items-stretch gap-2 md:gap-3">
                                {/* 左侧：旧认知 */}
                                <div className="min-w-0 flex flex-col justify-between bg-surface border border-[var(--hc-border-divider)] rounded-[12px] p-3.5 space-y-2">
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-semibold text-secondary">{i18nService.t('secondBrainPendingOldCognitionTitle')}</div>
                                    <div className="text-xs md:text-[13.5px] font-semibold text-foreground leading-snug break-words">
                                      "{item.replaces?.proposition || i18nService.t('secondBrainPendingOldCognitionDefault')}"
                                    </div>
                                  </div>
                                  <div className="text-[11px] text-secondary pl-2.5 py-0.5 border-l-2 border-l-secondary/35 truncate block" title={item.replaces?.elaboration || i18nService.t('secondBrainPendingAdoptedTitle')}>
                                    {item.replaces?.elaboration || i18nService.t('secondBrainPendingAdoptedTitle')}
                                  </div>
                                </div>

                                {/* 中间：VS 圆圈 */}
                                <div className="flex items-center justify-center shrink-0">
                                  <div className="w-8 h-8 md:w-[34px] md:h-[34px] rounded-full bg-[var(--lobster-primary)] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                                    VS
                                  </div>
                                </div>

                                {/* 右侧：新萃取 */}
                                <div className="min-w-0 flex flex-col justify-between bg-[var(--lobster-primary-muted)] border border-[var(--lobster-primary-muted)] rounded-[12px] p-3.5 space-y-2">
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-semibold text-[var(--lobster-primary-hover)]">{i18nService.t('secondBrainPendingNewCognitionTitle')}</div>
                                    <div className="text-xs md:text-[13.5px] font-semibold text-foreground leading-snug break-words">
                                      "{editedPropositions[item.node_id] ?? item.proposition}"
                                    </div>
                                  </div>
                                  <div className="text-[11px] text-secondary pl-2.5 py-0.5 border-l-2 border-l-[var(--lobster-primary)]/70 truncate block" title={item.source_name || i18nService.t('secondBrainPendingNewCognitionDefault')}>
                                    {item.source_name || i18nService.t('secondBrainPendingNewCognitionDefault')}
                                  </div>
                                </div>
                              </div>

                              {/* 提示文案 */}
                              <div className="bg-surface-raised/60 rounded-lg px-3 py-2 text-[11.5px] text-secondary leading-relaxed">
                                {i18nService.t('secondBrainPendingOverrideTip')}
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="text-[14.5px] font-semibold text-[#1E1815] dark:text-foreground leading-[1.68] tracking-[-0.005em]">
                                {editedPropositions[item.node_id] ?? item.proposition}
                              </div>
                              {(editedElaborations[item.node_id] ?? item.elaboration) && (
                                <p className="text-[12.5px] text-secondary leading-[1.65]">
                                  {editedElaborations[item.node_id] ?? item.elaboration}
                                </p>
                              )}
                              <div
                                className="text-[11.5px] text-muted leading-relaxed pt-1"
                                dangerouslySetInnerHTML={{ __html: i18nService.t('secondBrainPendingImpactTip') }}
                              />
                            </div>
                          )}

                          {/* 底部按钮组 (.pact) - 遵循 V30 统一常驻白底边框、hover 珊瑚橙 */}
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={actioningIds.has(item.node_id)}
                              onClick={() => handleAdopt(item)}
                              className="hc-btn hc-btn-coral-hover text-[11.5px] px-[14px] py-[5px] disabled:opacity-50"
                            >
                              {actioningIds.has(item.node_id) ? i18nService.t('secondBrainPendingProcessing') : i18nService.t('secondBrainPendingAdoptBtn')}
                            </button>
                            <button
                              type="button"
                              disabled={actioningIds.has(item.node_id)}
                              onClick={() => handleReject(item)}
                              className="hc-btn hc-btn-coral-hover text-[11.5px] px-[14px] py-[5px] disabled:opacity-50"
                            >
                              {actioningIds.has(item.node_id) ? i18nService.t('secondBrainPendingProcessing') : i18nService.t('secondBrainPendingRejectBtn')}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditing(item)}
                              className="hc-btn hc-btn-coral-hover text-[11.5px] px-[14px] py-[5px]"
                            >
                              {i18nService.t('secondBrainPendingEditBtn')}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                {/* 分页器 */}
                <div className="px-5 pb-4">
                  {renderPager(itemsPage, itemsLastPage, itemsTotal, setItemsPage, i18nService.t('secondBrainPendingTitle'))}
                </div>
              </div>
            )}
            </div>
          </div>

          {/* 3. 员工调用记录 */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="text-[15.5px] font-semibold text-foreground tracking-[-0.1px]">
                  {userRole === 'owner' ? i18nService.t('secondBrainCallLogTitle') : '调用记录'}
                </h2>
                <span className="text-[12px] text-secondary">
                  {userRole === 'owner'
                    ? i18nService.t('secondBrainCallLogSubtitle')
                    : i18nService.t('secondBrainCallLogSelfSubtitle')}
                </span>
              </div>
            </div>

            <div className="hc-card p-5 md:p-6 space-y-4">
            {/* 调用与沉淀折线图 */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs md:text-[13px] font-semibold text-foreground">
                    {i18nService.t('secondBrainTrendsCurveTitle')}
                  </div>
                  <div className="text-[11px] text-secondary mt-0.5">
                    {i18nService.t('secondBrainTrendsSubtitle')}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-secondary">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#8b8b90]" />
                    {i18nService.t('secondBrainTrendsSelfLegend')}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[var(--lobster-primary)]" />
                    {i18nService.t('secondBrainTrendsStaffLegend')}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
                    {i18nService.t('secondBrainTrendsAdoptedLegend')}
                  </span>
                </div>
              </div>

              {/* 曲线图 */}
              {trendLoading ? (
                <div className="h-[120px] flex items-center justify-center text-xs text-secondary/60">
                  {i18nService.t('secondBrainTrendsLoading')}
                </div>
              ) : trendWeeks.length === 0 ? (
                <div className="h-[120px] flex items-center justify-center text-xs text-secondary/60">
                  {i18nService.t('secondBrainTrendsEmpty')}
                </div>
              ) : (() => {
                const count = trendWeeks.length;
                const maxVal = Math.max(
                  ...trendWeeks.flatMap((w) => [
                    w.self_count ?? 0,
                    w.staff_count ?? w.usage_count ?? 0,
                    w.generated_count ?? w.adopted_count ?? 0,
                  ]),
                  1
                );
                const stepX = count > 1 ? (302 - 18) / (count - 1) : 0;

                const pointsSelf = trendWeeks.map((w, idx) => {
                  const val = w.self_count ?? 0;
                  const x = 18 + idx * stepX;
                  const y = 68 - (val / maxVal) * 52;
                  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), val, week: w };
                });

                const pointsStaff = trendWeeks.map((w, idx) => {
                  const val = w.staff_count ?? w.usage_count ?? 0;
                  const x = 18 + idx * stepX;
                  const y = 68 - (val / maxVal) * 52;
                  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), val, week: w };
                });

                const pointsGenerated = trendWeeks.map((w, idx) => {
                  const val = w.generated_count ?? w.adopted_count ?? 0;
                  const x = 18 + idx * stepX;
                  const y = 68 - (val / maxVal) * 52;
                  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), val, week: w };
                });

                const pathSelf = pointsSelf.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
                const pathStaff = pointsStaff.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
                const fillStaff = `${pathStaff} L${pointsStaff[pointsStaff.length - 1].x},72 L${pointsStaff[0].x},72 Z`;
                const pathGenerated = pointsGenerated.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');

                return (
                  <div className="space-y-2">
                    <div className="relative pt-1">
                      <svg className="w-full h-[95px] block overflow-visible" viewBox="0 0 320 80" preserveAspectRatio="none">
                        <defs>
                          <linearGradient id="gcFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--lobster-primary)" stopOpacity="0.22" />
                            <stop offset="100%" stopColor="var(--lobster-primary)" stopOpacity="0" />
                          </linearGradient>
                        </defs>

                        {/* 背景水平网格虚线 */}
                        <line x1="0" y1="16" x2="320" y2="16" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
                        <line x1="0" y1="42" x2="320" y2="42" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="3 3" />
                        <line x1="0" y1="68" x2="320" y2="68" stroke="currentColor" strokeOpacity="0.12" />

                        {/* 员工调用面积渐变 */}
                        {pointsStaff.length > 1 && (
                          <path d={fillStaff} fill="url(#gcFill)" />
                        )}

                        {/* 1. 生成认知折线（绿色虚线） */}
                        {pointsGenerated.length > 1 && (
                          <path
                            d={pathGenerated}
                            fill="none"
                            stroke="#22C55E"
                            strokeWidth="1.8"
                            strokeDasharray="4 3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* 2. 自己调用折线（灰色实线） */}
                        {pointsSelf.length > 1 && (
                          <path
                            d={pathSelf}
                            fill="none"
                            stroke="#8b8b90"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* 3. 员工调用折线（橙色粗线） */}
                        {pointsStaff.length > 1 && (
                          <path
                            d={pathStaff}
                            fill="none"
                            stroke="var(--lobster-primary)"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* 悬浮基准竖线 */}
                        {hoveredWeekIndex !== null && pointsStaff[hoveredWeekIndex] && (
                          <line
                            x1={pointsStaff[hoveredWeekIndex].x}
                            y1={8}
                            x2={pointsStaff[hoveredWeekIndex].x}
                            y2={68}
                            stroke="var(--lobster-primary)"
                            strokeWidth="1.2"
                            strokeDasharray="2 2"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}

                        {/* 末尾端点圆点（常驻显示最新一周状态） */}
                        {hoveredWeekIndex === null && pointsStaff.length > 0 && (
                          <g>
                            <circle
                              cx={pointsSelf[pointsSelf.length - 1].x}
                              cy={pointsSelf[pointsSelf.length - 1].y}
                              r="2.8"
                              fill="#8b8b90"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                            <circle
                              cx={pointsStaff[pointsStaff.length - 1].x}
                              cy={pointsStaff[pointsStaff.length - 1].y}
                              r="3.5"
                              fill="var(--lobster-primary)"
                              stroke="#ffffff"
                              strokeWidth="1.2"
                            />
                            <circle
                              cx={pointsGenerated[pointsGenerated.length - 1].x}
                              cy={pointsGenerated[pointsGenerated.length - 1].y}
                              r="2.8"
                              fill="#22C55E"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                          </g>
                        )}

                        {/* 悬浮时高亮点 */}
                        {hoveredWeekIndex !== null && pointsStaff[hoveredWeekIndex] && (
                          <g>
                            <circle
                              cx={pointsSelf[hoveredWeekIndex].x}
                              cy={pointsSelf[hoveredWeekIndex].y}
                              r="3"
                              fill="#8b8b90"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                            <circle
                              cx={pointsStaff[hoveredWeekIndex].x}
                              cy={pointsStaff[hoveredWeekIndex].y}
                              r="3.5"
                              fill="var(--lobster-primary)"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                            <circle
                              cx={pointsGenerated[hoveredWeekIndex].x}
                              cy={pointsGenerated[hoveredWeekIndex].y}
                              r="3"
                              fill="#22C55E"
                              stroke="#ffffff"
                              strokeWidth="1"
                            />
                          </g>
                        )}

                        {/* 交互热区 rect */}
                        {pointsStaff.map((p, i) => (
                          <rect
                            key={i}
                            x={Math.max(0, p.x - (stepX || 40) / 2)}
                            y={0}
                            width={stepX || 40}
                            height={80}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredWeekIndex(i)}
                            onMouseLeave={() => setHoveredWeekIndex(null)}
                          />
                        ))}
                      </svg>

                      {/* 动态随位置浮动的 Tooltip 卡片 */}
                      {hoveredWeekIndex !== null && trendWeeks[hoveredWeekIndex] && (() => {
                        const cur = trendWeeks[hoveredWeekIndex];
                        const leftPercent = count > 1 ? (hoveredWeekIndex / (count - 1)) * 100 : 50;
                        const transformStyle =
                          hoveredWeekIndex <= 1
                            ? 'translateX(0%)'
                            : hoveredWeekIndex >= count - 2
                              ? 'translateX(-100%)'
                              : 'translateX(-50%)';

                        const selfCnt = cur.self_count ?? 0;
                        const staffCnt = cur.staff_count ?? cur.usage_count ?? 0;
                        const genCnt = cur.generated_count ?? cur.adopted_count ?? 0;

                        return (
                          <div
                            className="absolute -top-11 z-20 pointer-events-none transition-all duration-75 ease-out"
                            style={{
                              left: `${leftPercent}%`,
                              transform: transformStyle,
                            }}
                          >
                            <div className="bg-foreground text-background dark:bg-surface-raised dark:text-foreground text-[10.5px] px-2.5 py-1.5 rounded-lg shadow-lg border border-border whitespace-nowrap leading-tight">
                              <div className="font-bold border-b border-background/20 dark:border-border pb-1 mb-1">
                                {cur.label}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#8b8b90] inline-block" />
                                  <span>自己: <b>{selfCnt}</b></span>
                                </span>
                                <span className="flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--lobster-primary)] inline-block" />
                                  <span>员工: <b>{staffCnt}</b></span>
                                </span>
                                <span className="flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] inline-block" />
                                  <span>沉淀: <b>{genCnt}</b></span>
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* X 轴日期刻度列表 */}
                    <div className="flex items-center justify-between px-1 text-[10.5px] text-secondary">
                      {trendWeeks.map((w, idx) => {
                        const isHovered = hoveredWeekIndex === idx;
                        const shortLabel = w.label.includes('~') ? w.label.split('~')[0].trim() : w.label;

                        return (
                          <button
                            key={idx}
                            type="button"
                            onMouseEnter={() => setHoveredWeekIndex(idx)}
                            onMouseLeave={() => setHoveredWeekIndex(null)}
                            className={`text-center font-medium transition-colors cursor-pointer py-0.5 ${
                              isHovered ? 'text-[var(--lobster-primary)] font-bold scale-105' : 'text-secondary/70 hover:text-foreground'
                            }`}
                            style={{ flex: 1 }}
                            title={w.label}
                          >
                            {shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div
                className="text-[11px] text-secondary pt-1"
                dangerouslySetInnerHTML={{
                  __html: i18nService.t('secondBrainTrendsSummaryFooter', {
                    weeks: trendWeeks.length || 8,
                    total: `<b class="text-[var(--lobster-primary)] font-bold">${stats?.adopted_count ?? 0}</b>`,
                    thisWeek: `<b class="text-[var(--lobster-primary)] font-bold">${(trendWeeks[trendWeeks.length - 1]?.staff_count ?? trendWeeks[trendWeeks.length - 1]?.usage_count ?? 0) + (trendWeeks[trendWeeks.length - 1]?.self_count ?? 0)}</b>`,
                  }),
                }}
              />
            </div>

            {/* 员工/个人调用明细（与调用沉淀整合在同一卡片内） */}
            {(userRole === 'owner' || userRole === 'individual') && (
              <UsageCallLogSection userRole={userRole} embedded showToast={showToast} />
            )}
          </div>
          </div>

          {/* 5. 认知与隐私（L1 ~ L7 分层展示与隐私设置） */}
          <div id="sec-cognition-privacy">
            <CognitionPrivacySection
              onStatsChange={loadStats}
              showToast={showToast}
            />
          </div>

          {/* 5. 学习资料区 (#s-materials) */}
          <div id="s-materials" className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="text-[15.5px] font-semibold text-foreground tracking-[-0.1px]">
                  {i18nService.t('secondBrainMaterialsTitle')}
                </h2>
                <span className="text-[12px] text-secondary">
                  导入业务文档、对话与录音，沉淀为你专属的第二大脑
                </span>
              </div>
            </div>

            <div className="hc-card p-5 md:p-6 space-y-4">
              {/* Tab 栏 + 上传按钮 (.mtabs) */}
              <div className="flex items-center justify-between border-b border-[var(--hc-border-divider)]">
                <div className="flex items-end gap-1 -mb-[1px]">
                  {MATERIAL_TABS.map((tab) => {
                    const tabLabel = tab === '文档' ? i18nService.t('secondBrainTabDocument') : tab === '对话' ? i18nService.t('secondBrainTabChat') : i18nService.t('secondBrainTabAudio');
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => handleTabChange(tab)}
                        className={`text-xs md:text-[13px] px-4 py-2 rounded-t-[8px] transition-colors cursor-pointer border-b-2 ${
                          materialTab === tab
                            ? 'bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] border-b-[var(--lobster-primary)] font-semibold'
                            : 'text-secondary hover:text-foreground border-b-transparent font-medium'
                        }`}
                      >
                        {tabLabel}
                      </button>
                    );
                  })}
                </div>

                {/* 仅在文档 Tab 下展示上传与自动同步按钮 */}
                {materialTab === '文档' && (
                  <div className="flex items-center gap-2 mb-1.5">
                    {/* 自动同步悬停菜单入口 */}
                    <div className="relative group">
                      <button
                        type="button"
                        onClick={() => setShowAutoUploadModal(true)}
                        className="hc-btn hc-btn-coral-hover text-xs px-2.5 py-1.5 flex items-center gap-1.5"
                      >
                        <span className={autoUploadSyncing ? 'animate-spin' : ''}>
                          {autoUploadSyncing ? '🔄' : '📁'}
                        </span>
                        <span>{i18nService.t('secondBrainAutoSyncBtn')}</span>
                        <svg
                          className="w-3.5 h-3.5 text-secondary/60 group-hover:text-current transition-transform duration-150 group-hover:rotate-180"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>

                      {/* 鼠标悬浮下拉菜单 */}
                      <div className="invisible opacity-0 group-hover:visible group-hover:opacity-100 transition-all duration-150 absolute left-0 top-full pt-1 z-30">
                        <div className="min-w-[128px] bg-surface border border-[var(--hc-border-card)] rounded-[12px] shadow-[var(--hc-shadow-modal)] p-1 space-y-0.5 text-xs backdrop-blur-md">
                          <button
                            type="button"
                            onClick={() => setShowAutoUploadModal(true)}
                            className="w-full px-2.5 py-1.5 text-left rounded-lg hover:bg-[var(--hc-surface-hover)] text-foreground transition-colors flex items-center gap-2 cursor-pointer"
                          >
                            <span>⚙️</span>
                            <span>{i18nService.t('secondBrainAutoSyncSetting')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={!autoUploadWatchDir || autoUploadSyncing}
                            onClick={handleTriggerAutoSync}
                            title={!autoUploadWatchDir ? i18nService.t('secondBrainNoSyncDirToast') : undefined}
                            className={`w-full px-2.5 py-1.5 text-left rounded-lg transition-colors flex items-center gap-2 ${
                              !autoUploadWatchDir || autoUploadSyncing
                                ? 'opacity-40 cursor-not-allowed text-secondary'
                                : 'hover:bg-[var(--hc-surface-hover)] text-foreground cursor-pointer'
                            }`}
                          >
                            <span className={autoUploadSyncing ? 'animate-spin' : ''}>🔄</span>
                            <span>{autoUploadSyncing ? i18nService.t('secondBrainSyncingBtn') : i18nService.t('secondBrainSyncNowBtn')}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* 手动上传文档按钮 */}
                    <div className="relative group">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={handleUploadClick}
                        className="hc-btn hc-btn-coral-hover text-xs px-3 py-1.5 flex items-center gap-1 disabled:opacity-50"
                      >
                        <span>{uploading ? i18nService.t('secondBrainUploadingBtn') : i18nService.t('secondBrainUploadDocBtn')}</span>
                      </button>
                      <div className="pointer-events-none absolute right-0 bottom-full mb-2 z-20 whitespace-nowrap rounded-xl bg-black/90 dark:bg-black px-3.5 py-1.5 text-xs font-medium text-white shadow-lg opacity-0 group-hover:opacity-100 transition-all duration-200">
                        {i18nService.t('secondBrainUploadDocTip')}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 加载中 */}
              {docsLoading && (
                <div className="flex items-center justify-center py-10">
                  <span className="text-xs text-secondary/60">{i18nService.t('secondBrainTrendsLoading')}</span>
                </div>
              )}

              {/* 当前 Tab 匹配的有效资料列表 */}
              {(() => {
                const currentDocs = docs.filter((d) => {
                  if (materialTab === '录音') return (d.type as any) === 'audio';
                  if (materialTab === '对话') return d.type === 'chat';
                  return d.type === 'document';
                });

                return (
                  <>
                    {/* 空状态 */}
                    {!docsLoading && currentDocs.length === 0 && (
                      <div className="flex flex-col items-center justify-center py-10 text-center">
                        <div className="h-10 w-10 rounded-full bg-surface-raised border border-border flex items-center justify-center mb-2 text-secondary text-base">
                          {materialTab === '录音' ? '🎙' : materialTab === '对话' ? '💬' : '📄'}
                        </div>
                        <p className="text-xs font-semibold text-foreground">
                          {materialTab === '对话' ? i18nService.t('secondBrainEmptyChat') : materialTab === '录音' ? i18nService.t('secondBrainEmptyAudio') : i18nService.t('secondBrainEmptyDoc')}
                        </p>
                        <p className="text-[11px] text-secondary mt-0.5">
                          {materialTab === '对话'
                            ? i18nService.t('secondBrainEmptyChatDesc')
                            : materialTab === '录音'
                            ? i18nService.t('secondBrainEmptyAudioDesc')
                            : i18nService.t('secondBrainEmptyDocDesc')}
                        </p>
                      </div>
                    )}

                    {/* 资料列表 (.mlist & .mitem) */}
                    {!docsLoading && currentDocs.length > 0 && (
                      <div className="space-y-2">
                        {currentDocs.map((doc) => (
                          <div
                            key={`${doc.type}-${doc.id}`}
                            className="group flex items-center gap-3.5 p-3 rounded-[12px] border border-[var(--hc-border-divider)] bg-surface hover:bg-[var(--hc-surface-hover)] hover:border-[var(--hc-border-control)] transition-colors"
                          >
                            {/* 图标 .mic */}
                            <div className="w-8 h-8 rounded-lg bg-surface-raised border border-[var(--hc-border-divider)] flex items-center justify-center text-sm shrink-0">
                              {doc.type === 'document' ? '📄' : (doc.type as any) === 'audio' ? '🎧' : '💬'}
                            </div>

                            {/* 主信息 .mbody */}
                            <div className="flex-1 min-w-0">
                              <div className="text-xs md:text-[13px] font-semibold text-foreground truncate">{doc.name}</div>
                              <div className="text-[11px] text-secondary mt-0.5 flex items-center gap-1.5 tabular-nums">
                                <span>{formatDate(doc.create_time)}</span>
                                <span>·</span>
                                {doc.extract_status === DOCUMENT_STATUS.Pending && (
                                  <span className="text-[var(--lobster-primary)] font-semibold">{i18nService.t('secondBrainQueued')}</span>
                                )}
                                {doc.extract_status === DOCUMENT_STATUS.Processing && (
                                  <span className="text-primary font-semibold">{i18nService.t('secondBrainExtracting')}</span>
                                )}
                                {doc.extract_status === DOCUMENT_STATUS.Done && (
                                  <span className="text-[#22C55E] dark:text-emerald-400 font-semibold">
                                    {i18nService.t('secondBrainExtractedCount', { count: doc.extract_count })}
                                  </span>
                                )}
                                {doc.extract_status === DOCUMENT_STATUS.Failed && (
                                  <span className="text-destructive font-semibold">{i18nService.t('secondBrainReExtractFailToast', { error: '' }).split(':')[0]}</span>
                                )}
                              </div>
                            </div>

                            {/* 右侧操作 .mops */}
                            <div
                              className={`flex items-center gap-2 shrink-0 transition-opacity ${
                                moreMenuDocId === doc.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              {(doc.type === 'document' || (doc.type as any) === 'audio') && (
                                <div className="relative group/re">
                                  <button
                                    type="button"
                                    disabled={
                                      reExtractingId === doc.id ||
                                      doc.extract_status === DOCUMENT_STATUS.Pending ||
                                      doc.extract_status === DOCUMENT_STATUS.Processing
                                    }
                                    onClick={() => handleReExtract(doc.id, (doc.type as any) === 'audio')}
                                    className="hc-btn hc-btn-coral-hover px-2.5 py-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    {reExtractingId === doc.id || doc.extract_status === DOCUMENT_STATUS.Processing
                                      ? i18nService.t('secondBrainExtracting')
                                      : doc.extract_status === DOCUMENT_STATUS.Pending
                                      ? i18nService.t('secondBrainQueued')
                                      : i18nService.t('secondBrainReExtractBtn')}
                                  </button>
                                  <div className="pointer-events-none absolute right-0 bottom-full mb-2 z-20 whitespace-nowrap rounded-xl bg-black/90 dark:bg-black px-3.5 py-1.5 text-xs font-medium text-white shadow-lg opacity-0 group-hover/re:opacity-100 transition-all duration-200">
                                    {doc.extract_status === DOCUMENT_STATUS.Pending || doc.extract_status === DOCUMENT_STATUS.Processing
                                      ? i18nService.t('secondBrainProcessingCannotReExtract')
                                      : i18nService.t('secondBrainDeleteCascadeTip')}
                                  </div>
                                </div>
                              )}

                              {doc.type === 'document' ? (
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setMoreMenuDocId(moreMenuDocId === doc.id ? null : doc.id);
                                    }}
                                    className={`h-7 w-7 inline-flex items-center justify-center rounded-[8px] border border-[var(--hc-border-control)] text-xs text-secondary hover:bg-[var(--hc-surface-hover)] hover:text-foreground transition-colors cursor-pointer ${
                                      moreMenuDocId === doc.id ? 'bg-[var(--hc-surface-hover)] text-foreground' : 'bg-surface'
                                    }`}
                                    title={i18nService.t('secondBrainMoreOps')}
                                  >
                                    ···
                                  </button>
                                  {moreMenuDocId === doc.id && (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      className="absolute right-0 top-full mt-1 z-30 min-w-[88px] rounded-[12px] border border-[var(--hc-border-card)] bg-surface p-1 shadow-[var(--hc-shadow-modal)] animate-in fade-in"
                                    >
                                      <button
                                        type="button"
                                        disabled={downloadingId === doc.id}
                                        onClick={() => {
                                          setMoreMenuDocId(null);
                                          handleDownload(doc.id);
                                        }}
                                        className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-[var(--hc-surface-hover)] transition-colors disabled:opacity-50 cursor-pointer"
                                      >
                                        {downloadingId === doc.id ? i18nService.t('secondBrainDownloading') : i18nService.t('secondBrainDownloadBtn')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setMoreMenuDocId(null);
                                          setDeletingDoc(doc);
                                        }}
                                        className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                                      >
                                        {i18nService.t('secondBrainDeleteConfirmBtn')}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setDeletingDoc(doc)}
                                  className="hc-btn hc-btn-coral-hover px-2.5 py-1 text-xs"
                                >
                                  {i18nService.t('secondBrainDeleteConfirmBtn')}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}

                        {/* 分页器 */}
                        {renderPager(docsPage, docsLastPage, docsTotal, setDocsPage, materialTab === '对话' ? i18nService.t('secondBrainUnitChat') : materialTab === '录音' ? i18nService.t('secondBrainUnitAudio') : i18nService.t('secondBrainUnitDoc'))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          {/* 6. 企业管理（仅企业所有者可见） */}
          {userRole === 'owner' && <EnterpriseSection />}

        </div>
        )}
      </div>

      {/* 删除确认弹窗 */}
      {deletingDoc && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
          onClick={() => !deleting && setDeletingDoc(null)}
        >
          <div
            className="w-full max-w-sm rounded-[16px] border border-[var(--hc-border-card)] bg-surface p-5 shadow-[var(--hc-shadow-modal)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-foreground">
                {i18nService.t('secondBrainDeleteConfirmTitle')}
              </h3>
              <p className="text-xs text-secondary">
                {i18nService.t('secondBrainDeleteConfirmDesc', {
                  type: deletingDoc.type === 'chat' ? i18nService.t('secondBrainTabChat') : i18nService.t('secondBrainTabDocument'),
                  name: deletingDoc.name,
                })}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingDoc(null)}
                className="hc-btn hc-btn-coral-hover px-3.5 py-1.5 text-xs disabled:opacity-50"
              >
                {i18nService.t('cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-[9px] bg-destructive px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-destructive/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {deleting ? i18nService.t('secondBrainDeleteDeletingBtn') : i18nService.t('secondBrainDeleteConfirmBtn')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 人设信息编辑弹窗（限制在页面容器内部，不阻塞左侧侧边栏导航） */}
      {showPersonaModal && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
          onClick={() => {
            if (!savingPersona && hasValidPersona) {
              setShowPersonaModal(false);
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-[16px] border border-[var(--hc-border-card)] bg-surface p-6 shadow-[var(--hc-shadow-modal)] space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--hc-border-divider)] pb-3">
              <h3 className="text-sm font-semibold text-foreground">
                {hasValidPersona ? i18nService.t('secondBrainPersonaProfileBtn').replace(/[^\u4e00-\u9fa5A-Za-z]/g, '') : i18nService.t('secondBrainPersonaModalTitle')}
              </h3>
              {hasValidPersona && (
                <button
                  type="button"
                  onClick={() => setShowPersonaModal(false)}
                  className="text-secondary hover:text-foreground text-sm cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>

            {!hasValidPersona && (
              <p className="text-xs text-secondary leading-relaxed bg-surface-raised/60 p-2.5 rounded-lg border border-[var(--hc-border-divider)]">
                {i18nService.t('secondBrainPersonaModalSubtitle')}
              </p>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-secondary mb-1">
                  {i18nService.t('secondBrainPersonaNameLabel')} <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  value={personaForm.name}
                  onChange={(e) => setPersonaForm({ ...personaForm, name: e.target.value })}
                  placeholder={i18nService.t('secondBrainPersonaNamePlaceholder')}
                  className="w-full rounded-[9px] border border-[var(--hc-border-control)] bg-background px-3 py-2 text-foreground outline-none focus:border-[var(--lobster-primary)]"
                />
              </div>

              <div>
                <label className="block font-medium text-secondary mb-1">
                  {i18nService.t('secondBrainPersonaBusinessLabel')} <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  value={personaForm.business}
                  onChange={(e) => setPersonaForm({ ...personaForm, business: e.target.value })}
                  placeholder={i18nService.t('secondBrainPersonaBusinessPlaceholder')}
                  className="w-full rounded-[9px] border border-[var(--hc-border-control)] bg-background px-3 py-2 text-foreground outline-none focus:border-[var(--lobster-primary)]"
                />
              </div>

              <div>
                <label className="block font-medium text-secondary mb-1">{i18nService.t('secondBrainPersonaIndustryLabel')}</label>
                <input
                  type="text"
                  value={personaForm.industry}
                  onChange={(e) => setPersonaForm({ ...personaForm, industry: e.target.value })}
                  placeholder={i18nService.t('secondBrainPersonaIndustryPlaceholder')}
                  className="w-full rounded-[9px] border border-[var(--hc-border-control)] bg-background px-3 py-1.5 text-foreground outline-none focus:border-[var(--lobster-primary)]"
                />
              </div>

              <div>
                <label className="block font-medium text-secondary mb-1">{i18nService.t('secondBrainPersonaStyleLabel')}</label>
                <textarea
                  rows={3}
                  value={personaForm.positioning}
                  onChange={(e) => setPersonaForm({ ...personaForm, positioning: e.target.value })}
                  placeholder={i18nService.t('secondBrainPersonaStylePlaceholder')}
                  className="w-full rounded-[9px] border border-[var(--hc-border-control)] bg-background px-3 py-1.5 text-foreground outline-none focus:border-[var(--lobster-primary)] resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--hc-border-divider)]">
              {hasValidPersona && (
                <button
                  type="button"
                  disabled={savingPersona}
                  onClick={() => setShowPersonaModal(false)}
                  className="hc-btn hc-btn-coral-hover px-4 py-1.5 text-xs"
                >
                  {i18nService.t('cancel')}
                </button>
              )}
              <button
                type="button"
                disabled={savingPersona || !personaForm.name.trim() || !personaForm.business.trim()}
                onClick={handleSavePersona}
                className="hc-btn hc-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
              >
                {savingPersona ? i18nService.t('secondBrainUploadingBtn') : i18nService.t('confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 自动同步设置弹窗 */}
      <AutoUploadSettingsModal
        isOpen={showAutoUploadModal}
        onClose={() => {
          setShowAutoUploadModal(false);
          refreshAutoUploadStatus();
        }}
      />

      {/* 全局 Toast */}
      {toast && createPortal(
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl text-xs font-medium shadow-lg transition-all ${
            toast.type === 'error'
              ? 'bg-destructive text-destructive-foreground'
              : 'bg-foreground text-background dark:bg-white dark:text-black'
          }`}
        >
          {toast.message}
        </div>,
        document.body
      )}
    </div>
  );
};

export default SecondBrainView;
