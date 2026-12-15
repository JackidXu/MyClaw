import {
  AdjustmentsHorizontalIcon,
  CheckIcon,
  PlusIcon,
  UserIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { httpClient } from '../../services/httpClient';
import Modal from '../common/Modal';

// 默认兜底最多支持 50 名员工席位（优先以后端接口返回为准）
const DEFAULT_FALLBACK_STAFF_LIMIT = 50;

interface EnterpriseInfo {
  id: number;
  name: string;
  ownerUserId: number;
  memberCount: number;
  maxMembers?: number;
  quota: number;
  usedQuota: number;
  accountExpireAt: string | null;
  secondBrainExpireAt: string | null;
}

interface EnterpriseMember {
  memberId: number;
  userId: number;
  username: string;
  displayName: string;
  role: string;
  status: string;
  createdAt: string;
  isUnlimitedQuota?: boolean;
  remainQuota?: number;
  usedQuota?: number;
  roleDesc?: string;
}

export const EnterpriseSection: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [enterpriseInfo, setEnterpriseInfo] = useState<EnterpriseInfo | null>(null);
  const [members, setMembers] = useState<EnterpriseMember[]>([]);

  // 添加员工弹窗状态
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [quotaMode, setQuotaMode] = useState<'unlimited' | 'custom'>('unlimited');
  const [customQuotaAmount, setCustomQuotaAmount] = useState<string>('2000');
  const [adding, setAdding] = useState(false);
  const [addErrorMessage, setAddErrorMessage] = useState<string | null>(null);

  // 调整额度弹窗状态
  const [editingQuotaMember, setEditingQuotaMember] = useState<EnterpriseMember | null>(null);
  const [editQuotaMode, setEditQuotaMode] = useState<'unlimited' | 'custom'>('unlimited');
  const [editCustomAmount, setEditCustomAmount] = useState<string>('2000');
  const [savingQuota, setSavingQuota] = useState(false);
  const [quotaErrorMessage, setQuotaErrorMessage] = useState<string | null>(null);

  const [deletingMember, setDeletingMember] = useState<EnterpriseMember | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sectionErrorMessage, setSectionErrorMessage] = useState<string | null>(null);
  const [isCardCollapsed, setIsCardCollapsed] = useState(true);
  const [staffPage, setStaffPage] = useState(1);

  const membersLoadedRef = useRef(false);

  const fetchInfo = useCallback(async () => {
    setSectionErrorMessage(null);
    try {
      const infoRes = await httpClient.admin.get<{ success: boolean; data?: EnterpriseInfo; error?: string }>(
        '/api/client/enterprise/info'
      );
      if (infoRes.ok && infoRes.data?.success && infoRes.data.data) {
        setEnterpriseInfo(infoRes.data.data);
      } else {
        setSectionErrorMessage(infoRes.data?.error || '获取企业信息失败');
      }
    } catch (err: any) {
      console.error('[EnterpriseSection] fetchInfo error:', err);
      setSectionErrorMessage(err.message || '网络连接异常');
    }
  }, []);

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    try {
      const membersRes = await httpClient.admin.get<{ success: boolean; data?: EnterpriseMember[]; error?: string }>(
        '/api/client/enterprise/members'
      );
      if (membersRes.ok && membersRes.data?.success && Array.isArray(membersRes.data.data)) {
        setMembers(membersRes.data.data);
        membersLoadedRef.current = true;
      }
    } catch (err: any) {
      console.error('[EnterpriseSection] fetchMembers error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const ensureMembersLoaded = useCallback(() => {
    if (!membersLoadedRef.current) {
      fetchMembers();
    }
  }, [fetchMembers]);

  const fetchData = useCallback(async () => {
    await Promise.all([fetchInfo(), fetchMembers()]);
  }, [fetchInfo, fetchMembers]);

  useEffect(() => {
    fetchInfo();
  }, [fetchInfo]);

  const currentCount = enterpriseInfo?.memberCount ?? 0;
  const maxStaffLimit = enterpriseInfo?.maxMembers && enterpriseInfo.maxMembers > 0 ? enterpriseInfo.maxMembers : DEFAULT_FALLBACK_STAFF_LIMIT;
  const isLimitReached = currentCount >= maxStaffLimit;
  const enterpriseName = enterpriseInfo?.name || '企业';
  const suggestedPlaceholder = `例如: ${enterpriseName}-姓名`;

  const handleOpenAddModal = () => {
    if (isLimitReached) return;
    setAddErrorMessage(null);
    setNewUsername('');
    setQuotaMode('unlimited');
    setCustomQuotaAmount('2000');
    setIsAddModalOpen(true);
  };

  const handleCloseAddModal = () => {
    setIsAddModalOpen(false);
    setAddErrorMessage(null);
    setNewUsername('');
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim()) return;

    if (isLimitReached) {
      setAddErrorMessage(`企业席位已满（最多支持 ${maxStaffLimit} 名员工）`);
      return;
    }

    let quota = -1;
    if (quotaMode === 'custom') {
      const parsed = parseInt(customQuotaAmount, 10);
      if (isNaN(parsed) || parsed <= 0) {
        setAddErrorMessage('请输入有效的正数算力额度');
        return;
      }
      quota = parsed;
    }

    setAdding(true);
    setAddErrorMessage(null);
    try {
      const res = await httpClient.admin.post<{
        success: boolean;
        data?: { userId: number; username: string };
        error?: string;
      }>('/api/client/enterprise/members', {
        username: newUsername.trim(),
        quota,
        roleDesc: newRoleDesc.trim(),
      });

      if (res.ok && res.data?.success) {
        setIsAddModalOpen(false);
        setNewUsername('');
        setNewRoleDesc('');
        fetchData();
      } else {
        setAddErrorMessage(res.data?.error || '添加员工失败');
      }
    } catch (err: any) {
      setAddErrorMessage(err.message || '添加员工请求失败');
    } finally {
      setAdding(false);
    }
  };

  const handleOpenQuotaModal = (m: EnterpriseMember) => {
    setEditingQuotaMember(m);
    setQuotaErrorMessage(null);
    if (m.isUnlimitedQuota) {
      setEditQuotaMode('unlimited');
      setEditCustomAmount('2000');
    } else {
      setEditQuotaMode('custom');
      setEditCustomAmount(String(m.remainQuota && m.remainQuota > 0 ? m.remainQuota : 2000));
    }
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuotaMember) return;

    let quota = -1;
    if (editQuotaMode === 'custom') {
      const parsed = parseInt(editCustomAmount, 10);
      if (isNaN(parsed) || parsed <= 0) {
        setQuotaErrorMessage('请输入有效的正数算力额度');
        return;
      }
      quota = parsed;
    }

    setSavingQuota(true);
    setQuotaErrorMessage(null);
    try {
      const res = await httpClient.admin.put<{ success: boolean; error?: string }>(
        `/api/client/enterprise/members/${editingQuotaMember.userId}/quota`,
        { quota }
      );

      if (res.ok && res.data?.success) {
        setEditingQuotaMember(null);
        fetchData();
      } else {
        setQuotaErrorMessage(res.data?.error || '更新额度失败');
      }
    } catch (err: any) {
      setQuotaErrorMessage(err.message || '网络连接异常');
    } finally {
      setSavingQuota(false);
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!deletingMember || deleting) return;

    setDeleting(true);
    const userId = deletingMember.userId;
    try {
      const res = await httpClient.admin.delete<{ success: boolean; error?: string }>(
        `/api/client/enterprise/members/${userId}`
      );
      if (res.ok && res.data?.success) {
        setMembers((prev) => prev.filter((m) => m.userId !== userId));
        if (enterpriseInfo) {
          setEnterpriseInfo({ ...enterpriseInfo, memberCount: Math.max(0, enterpriseInfo.memberCount - 1) });
        }
        setDeletingMember(null);
      } else {
        setSectionErrorMessage(res.data?.error || '解绑员工失败');
      }
    } catch (err: any) {
      setSectionErrorMessage(err.message || '解绑员工请求失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* 模块外部标题栏与添加按钮 */}
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h2 className="text-[15.5px] font-semibold text-foreground tracking-[-0.1px]">
            权限与员工绑定
          </h2>
          <span className="text-[12px] text-secondary">
            平时不用动 · 要绑人、调额度时打开
          </span>
        </div>

        <button
          type="button"
          disabled={isLimitReached}
          onClick={handleOpenAddModal}
          className={`self-end sm:self-auto shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-[9px] transition ${
            isLimitReached
              ? 'bg-surface-raised text-secondary border border-[var(--hc-border-divider)] cursor-not-allowed opacity-60'
              : 'hc-btn hc-btn-coral-hover'
          }`}
          title={isLimitReached ? `已达到最大员工数限制（${maxStaffLimit}人）` : '添加新员工'}
        >
          <PlusIcon className="w-3.5 h-3.5" />
          <span>{isLimitReached ? `席位已满 (${maxStaffLimit}/${maxStaffLimit})` : '添加员工'}</span>
        </button>
      </div>

      <div className="hc-card overflow-hidden">
      {/* 卡片内部折叠头 */}
      <div
        onClick={() => {
          const willExpand = isCardCollapsed;
          setIsCardCollapsed((prev) => !prev);
          if (willExpand) {
            ensureMembersLoaded();
          }
        }}
        className="flex items-center justify-between gap-3 px-6 py-4 cursor-pointer select-none hover:bg-[var(--hc-surface-hover)]/45 transition-colors"
      >
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-foreground">席位与员工绑定</div>
          <div className="text-[11.5px] text-secondary mt-0.5">
            绑定后全量开放 · 单条隐私去「认知与隐私」单独管
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-[11.5px] font-medium text-secondary bg-surface-raised border border-[var(--hc-border-divider)] rounded-[8px] px-2.5 py-1 tabular-nums">
            {currentCount} 个席位
          </span>
          <svg
            className={`w-3.5 h-3.5 text-secondary transition-transform duration-200 ${isCardCollapsed ? 'rotate-180' : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </div>
      </div>

      {!isCardCollapsed && (
      <>
      {/* 原型通栏提示条：绑定 ＝ 全量开放 */}
      <div className="flex items-center gap-2.5 px-6 py-3 border-y border-[var(--hc-border-divider)] bg-surface-raised/60 text-secondary text-xs">
        <div className="w-5 h-5 rounded-[6px] bg-surface border border-[var(--hc-border-control)] flex items-center justify-center shrink-0">
          <CheckIcon className="w-3 h-3 text-foreground/80 stroke-[2.2]" />
        </div>
        <p className="leading-snug">
          <strong className="font-semibold text-foreground">绑定 ＝ 全量开放。</strong>
          <span className="opacity-90 ml-1">想藏住某条，去「认知与隐私」单独设。</span>
        </p>
      </div>

      <div className="px-6 pb-4 pt-1 space-y-4">
      {sectionErrorMessage && (
        <div className="p-3 text-xs rounded-[10px] bg-destructive/10 text-destructive border border-destructive/20 flex items-center justify-between">
          <span>{sectionErrorMessage}</span>
          <button type="button" onClick={() => setSectionErrorMessage(null)} className="text-destructive font-bold text-sm">×</button>
        </div>
      )}

      {/* 员工列表：对齐原型席位绑定与员工管理 */}
      <div className="space-y-3">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="!bg-transparent border-b border-[var(--hc-border-divider)] text-secondary/80 font-medium">
                <th className="!bg-transparent py-2.5 pr-4 font-medium">席位</th>
                <th className="!bg-transparent py-2.5 px-4 font-medium w-[170px]">用量</th>
                <th className="!bg-transparent py-2.5 px-4 font-medium">额度</th>
                <th className="!bg-transparent py-2.5 px-4 font-medium">状态</th>
                <th className="!bg-transparent py-2.5 pl-4 text-right font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--hc-border-divider)]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-secondary">
                    加载席位列表中...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-secondary">
                    暂无已绑定员工，点击右上角【添加员工】分配成员席位
                  </td>
                </tr>
              ) : (
                (() => {
                  const PAGE_SIZE = 10;
                  const totalPages = Math.max(1, Math.ceil(members.length / PAGE_SIZE));
                  const safePage = Math.min(staffPage, totalPages);
                  const pagedMembers = members.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
                  return pagedMembers.map((m) => {
                  const used = m.usedQuota ?? 0;
                  const remain = m.remainQuota ?? 0;
                  const total = used + remain;
                  const pct = !m.isUnlimitedQuota && total > 0
                    ? Math.min(100, Math.round((used / total) * 100))
                    : 0;
                  const isNearlyFull = !m.isUnlimitedQuota && pct >= 90;

                  return (
                  <tr key={m.userId} className="hover:bg-[var(--hc-surface-hover)]/45 transition-colors">
                    {/* 员工席位与描述 */}
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#6E6E76] text-white font-semibold text-xs flex items-center justify-center shrink-0">
                          {m.displayName ? m.displayName.slice(0, 1) : m.username ? m.username.slice(0, 1) : <UserIcon className="w-3.5 h-3.5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground truncate">{m.displayName || m.username}</div>
                          {m.roleDesc && (
                            <div className="text-[11px] text-secondary/80 mt-0.5 truncate">
                              {m.roleDesc}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* 用量进度条 */}
                    <td className="py-3.5 px-4">
                      {m.isUnlimitedQuota ? (
                        <span className="text-xs font-medium text-foreground/80 tabular-nums">
                          已用 {used.toLocaleString()} 点
                        </span>
                      ) : (
                        <div className="flex items-center gap-2.5" title={`已用 ${used.toLocaleString()} 点 / 剩余 ${remain.toLocaleString()} 点`}>
                          <div className="flex-1 h-1.5 rounded-full bg-surface-raised overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--lobster-primary)] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-foreground/80 font-medium tabular-nums w-8 text-right">{pct}%</span>
                        </div>
                      )}
                    </td>

                    {/* 额度 */}
                    <td className="py-3.5 px-4 tabular-nums">
                      {m.isUnlimitedQuota ? (
                        <span className="text-xs font-medium text-secondary">无限制</span>
                      ) : (
                        <span className="text-xs font-medium text-foreground">
                          {total.toLocaleString()} 点
                        </span>
                      )}
                    </td>

                    {/* 状态 */}
                    <td className="py-3.5 px-4">
                      {isNearlyFull ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-[11px] font-medium bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)]">
                          快用满
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-[11px] font-medium bg-[#22C55E]/10 text-[#16A34A] dark:text-emerald-400">
                          使用中
                        </span>
                      )}
                    </td>

                    {/* 操作列 */}
                    <td className="py-3.5 pl-4 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleOpenQuotaModal(m)}
                          className="hc-btn hc-btn-coral-hover px-3 py-1 text-[11.5px]"
                          title="调整算力额度"
                        >
                          调额度
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeletingMember(m)}
                          className="text-[11.5px] font-medium text-secondary hover:text-destructive transition-colors cursor-pointer"
                          title="解绑并移除员工"
                        >
                          解绑
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                  });
                })()
              )}

              {/* 原型空席位占位行（当还有剩余席位时展示） */}
              {!loading && !isLimitReached && (
                <tr className="hover:bg-[var(--hc-surface-hover)]/35 transition-colors">
                  <td className="py-3.5 pr-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-surface-raised border border-[var(--hc-border-divider)] flex items-center justify-center text-secondary shrink-0">
                        <PlusIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-foreground">
                          空席位 {maxStaffLimit - currentCount} 个
                        </div>
                        <div className="text-[11px] text-secondary/80 mt-0.5">等你分配</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 rounded-full bg-surface-raised overflow-hidden" />
                      <span className="text-[11px] text-secondary/70 tabular-nums w-8 text-right">0%</span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-secondary">
                    待设
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-[11px] font-medium bg-surface-raised text-secondary">
                      未启用
                    </span>
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <button
                      type="button"
                      onClick={handleOpenAddModal}
                      className="hc-btn hc-btn-primary px-3.5 py-1.5 text-[11.5px]"
                    >
                      邀请同事
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 前端分页（每页 10 条） */}
        {!loading && members.length > 10 && (() => {
          const totalPages = Math.max(1, Math.ceil(members.length / 10));
          const safePage = Math.min(staffPage, totalPages);
          return (
            <div className="flex items-center justify-between pt-2 border-t border-[var(--hc-border-divider)] text-xs text-secondary tabular-nums">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setStaffPage((p) => Math.max(1, p - 1))}
                className="hc-btn hc-btn-coral-hover px-2.5 py-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                ‹ 上一页
              </button>
              <span>
                <b className="text-foreground">{safePage}</b> / {totalPages} 页（共 {members.length} 人）
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setStaffPage((p) => Math.min(totalPages, p + 1))}
                className="hc-btn hc-btn-coral-hover px-2.5 py-1 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                下一页 ›
              </button>
            </div>
          );
        })()}

        {/* 原型底部说明脚注 */}
        <p className="text-[11px] text-secondary/90 pt-1">
          算力额度由公司统一采购、分配 · 员工不付费 · 用到 100% 只停员工、不停你
        </p>
      </div>
      </div>
      </>
      )}

      {/* 1. 添加员工弹窗 Modal */}
      {isAddModalOpen && (
        <Modal
          isOpen
          onClose={handleCloseAddModal}
          className="w-[480px] max-w-[92vw] my-auto rounded-[16px] bg-surface border border-[var(--hc-border-card)] shadow-[var(--hc-shadow-modal)] p-5 space-y-4 animate-fade-in"
        >
          <div className="flex items-center justify-between border-b border-[var(--hc-border-divider)] pb-2.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <UserPlusIcon className="w-4 h-4 text-[var(--lobster-primary)]" />
              <span>添加新员工席位</span>
            </div>
            <button
              type="button"
              onClick={handleCloseAddModal}
              className="text-secondary hover:text-foreground cursor-pointer"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddStaff} className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-foreground">员工用户名 / 账号</label>
                <span className="text-[11px] text-secondary">
                  推荐命名：<span className="text-[var(--lobster-primary)] font-mono">{enterpriseName}-姓名</span>
                </span>
              </div>
              <input
                type="text"
                required
                autoFocus
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                  if (addErrorMessage) setAddErrorMessage(null);
                }}
                placeholder={suggestedPlaceholder}
                className={`w-full px-3 py-2 text-xs rounded-[9px] border bg-surface text-foreground focus:outline-none transition ${
                  addErrorMessage
                    ? 'border-destructive ring-1 ring-destructive/20'
                    : 'border-[var(--hc-border-control)] focus:border-primary focus:ring-2 focus:ring-primary/15'
                }`}
              />
              {addErrorMessage && (
                <div className="mt-1.5 text-xs font-medium text-destructive flex items-center gap-1">
                  <span>⚠️ {addErrorMessage}</span>
                </div>
              )}
              <p className="text-[11px] text-secondary mt-1.5">
                系统将为员工分配全新专属账号，初始密码为 <span className="font-mono text-foreground font-medium">12345678</span>
              </p>
            </div>

            <div>
              <label className="text-xs font-medium text-foreground block mb-1.5">岗位 / 描述（选填）</label>
              <input
                type="text"
                maxLength={120}
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                placeholder="例如：销售 · 最活跃 / 外部顾问"
                className="w-full px-3 py-2 text-xs rounded-[9px] border border-[var(--hc-border-control)] bg-surface text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
              />
            </div>

            {/* 额度分配设置 */}
            <div>
              <label className="text-xs font-medium text-foreground block mb-1.5">算力额度分配</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQuotaMode('unlimited')}
                  className={`px-3 py-2 text-xs rounded-[9px] border text-left transition flex items-center justify-between cursor-pointer ${
                    quotaMode === 'unlimited'
                      ? 'border-[var(--lobster-primary-muted)] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] font-semibold'
                      : 'border-[var(--hc-border-divider)] bg-surface hover:border-[var(--hc-border-control)] text-foreground'
                  }`}
                >
                  <span>无限制</span>
                  {quotaMode === 'unlimited' && <CheckIcon className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setQuotaMode('custom')}
                  className={`px-3 py-2 text-xs rounded-[9px] border text-left transition flex items-center justify-between cursor-pointer ${
                    quotaMode === 'custom'
                      ? 'border-[var(--lobster-primary-muted)] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] font-semibold'
                      : 'border-[var(--hc-border-divider)] bg-surface hover:border-[var(--hc-border-control)] text-foreground'
                  }`}
                >
                  <span>限制额度</span>
                  {quotaMode === 'custom' && <CheckIcon className="w-3.5 h-3.5" />}
                </button>
              </div>

              {quotaMode === 'custom' && (
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={customQuotaAmount}
                    onChange={(e) => setCustomQuotaAmount(e.target.value)}
                    placeholder="例如: 2000"
                    className="flex-1 px-3 py-1.5 text-xs rounded-[9px] border border-[var(--hc-border-control)] bg-surface text-foreground focus:outline-none focus:border-[var(--lobster-primary)]"
                  />
                  <span className="text-xs text-secondary shrink-0">点算力</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--hc-border-divider)]">
              <button
                type="button"
                onClick={handleCloseAddModal}
                className="hc-btn hc-btn-coral-hover px-3.5 py-1.5 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={adding || !newUsername.trim()}
                className="hc-btn hc-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
              >
                {adding ? '正在创建...' : '确认添加'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* 2. 调整额度弹窗 Modal */}
      {editingQuotaMember && (
        <Modal
          isOpen
          onClose={() => setEditingQuotaMember(null)}
          className="w-[420px] max-w-[92vw] my-auto rounded-[16px] bg-surface border border-[var(--hc-border-card)] shadow-[var(--hc-shadow-modal)] p-5 space-y-4 animate-fade-in"
        >
          <div className="flex items-center justify-between border-b border-[var(--hc-border-divider)] pb-2.5">
            <div className="flex items-center gap-2">
              <AdjustmentsHorizontalIcon className="w-4 h-4 text-[var(--lobster-primary)]" />
              <h4 className="text-sm font-semibold text-foreground">
                调整额度 - {editingQuotaMember.displayName || editingQuotaMember.username}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setEditingQuotaMember(null)}
              className="text-secondary hover:text-foreground cursor-pointer"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveQuota} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditQuotaMode('unlimited')}
                className={`px-3 py-2 text-xs rounded-[9px] border text-left transition flex items-center justify-between cursor-pointer ${
                  editQuotaMode === 'unlimited'
                    ? 'border-[var(--lobster-primary-muted)] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] font-semibold'
                    : 'border-[var(--hc-border-divider)] bg-surface hover:border-[var(--hc-border-control)] text-foreground'
                }`}
              >
                <span>无限制</span>
                {editQuotaMode === 'unlimited' && <CheckIcon className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setEditQuotaMode('custom')}
                className={`px-3 py-2 text-xs rounded-[9px] border text-left transition flex items-center justify-between cursor-pointer ${
                  editQuotaMode === 'custom'
                    ? 'border-[var(--lobster-primary-muted)] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] font-semibold'
                    : 'border-[var(--hc-border-divider)] bg-surface hover:border-[var(--hc-border-control)] text-foreground'
                }`}
              >
                <span>限制额度</span>
                {editQuotaMode === 'custom' && <CheckIcon className="w-3.5 h-3.5" />}
              </button>
            </div>

            {editQuotaMode === 'custom' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">设定剩余可用算力</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={editCustomAmount}
                    onChange={(e) => setEditCustomAmount(e.target.value)}
                    placeholder="例如: 2000"
                    className="flex-1 px-3 py-2 text-xs rounded-[9px] border border-[var(--hc-border-control)] bg-surface text-foreground focus:outline-none focus:border-[var(--lobster-primary)]"
                  />
                  <span className="text-xs text-secondary shrink-0">点算力</span>
                </div>
              </div>
            )}

            {quotaErrorMessage && (
              <div className="text-xs font-medium text-destructive">⚠️ {quotaErrorMessage}</div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--hc-border-divider)]">
              <button
                type="button"
                onClick={() => setEditingQuotaMember(null)}
                className="hc-btn hc-btn-coral-hover px-3.5 py-1.5 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingQuota}
                className="hc-btn hc-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
              >
                {savingQuota ? '保存中...' : '保存额度'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* 3. 解绑员工二次确认 Modal */}
      {deletingMember && (
        <Modal
          isOpen
          onClose={() => !deleting && setDeletingMember(null)}
          className="w-[400px] max-w-[92vw] my-auto rounded-[16px] bg-surface border border-[var(--hc-border-card)] shadow-[var(--hc-shadow-modal)] p-5 space-y-4 animate-fade-in"
        >
          <div className="flex items-center justify-between border-b border-[var(--hc-border-divider)] pb-2.5">
            <h4 className="text-sm font-semibold text-foreground">确认解绑员工</h4>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeletingMember(null)}
              className="text-secondary hover:text-foreground cursor-pointer"
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2 text-xs">
            <p className="text-foreground">
              确定要解绑员工 <span className="font-semibold text-[var(--lobster-primary)]">{deletingMember.displayName || deletingMember.username}</span> 吗？
            </p>
            <p className="text-secondary text-[11px] leading-relaxed">
              解绑后将立即作废该员工的专属访问凭据与 API Key，并释放回收席位供其他成员绑定。
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--hc-border-divider)]">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeletingMember(null)}
              className="hc-btn hc-btn-coral-hover px-3.5 py-1.5 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDeleteStaff}
              className="px-4 py-1.5 text-xs font-medium text-white bg-destructive hover:bg-destructive/90 rounded-[9px] transition disabled:opacity-50 cursor-pointer"
            >
              {deleting ? '解绑中...' : '确认解绑'}
            </button>
          </div>
        </Modal>
      )}
      </div>
    </div>
  );
};
