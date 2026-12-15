import React, { useEffect, useState } from 'react';

import { httpClient } from '../../services/httpClient';
import { i18nService } from '../../services/i18n';
import {
  type CallLogItem,
  fetchFmpCallLogs,
} from '../../services/secondBrainApi';

interface UsageCallLogSectionProps {
  userRole?: string;
  embedded?: boolean;
  showToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const UsageCallLogSection: React.FC<UsageCallLogSectionProps> = ({
  userRole,
  embedded = false,
}) => {
  const [logs, setLogs] = useState<CallLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [openLogIds, setOpenLogIds] = useState<Set<number>>(new Set());
  const [memberNameMap, setMemberNameMap] = useState<Record<number, string>>({});

  const isOwner = userRole === 'owner';

  const loadLogs = (targetPage: number) => {
    setLoading(true);
    fetchFmpCallLogs({
      page: targetPage,
      pageSize: 15,
    })
      .then((res) => {
        setLogs(res.data || []);
        setTotal(Number(res.total) || 0);
        setPage(Number(res.current_page) || 1);
      })
      .catch((err) => {
        console.warn('[UsageCallLogSection] 获取调用日志失败:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadLogs(1);
  }, []);

  // 老板端拉取企业成员列表，用于将 caller_uid 映射为员工姓名
  useEffect(() => {
    if (!isOwner) return;
    let cancelled = false;
    httpClient.admin
      .get<{
        success: boolean;
        data?: Array<{ userId: number; displayName?: string; username?: string }>;
      }>('/api/client/enterprise/members')
      .then((res) => {
        if (cancelled || !res.ok || !res.data?.success || !Array.isArray(res.data.data)) {
          return;
        }
        const map: Record<number, string> = {};
        for (const member of res.data.data) {
          const name = member.displayName || member.username;
          if (member.userId && name) {
            map[member.userId] = name;
          }
        }
        setMemberNameMap(map);
      })
      .catch((err) => {
        console.warn('[UsageCallLogSection] 获取企业成员列表失败:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner]);

  const toggleOpenLog = (logId: number) => {
    setOpenLogIds((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) next.delete(logId);
      else next.add(logId);
      return next;
    });
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-3.5 pt-4 border-t border-[var(--hc-border-divider)]'
          : 'hc-card p-5 md:p-6 space-y-4'
      }
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hc-border-divider)] pb-3">
        <div className="text-xs font-semibold text-foreground">
          {isOwner ? '调用明细 · 点击展开' : '个人调用明细'}
        </div>
        <div className="text-xs text-secondary font-medium tabular-nums">
          共 <b className="text-foreground">{total}</b> 条记录
        </div>
      </div>

      {loading && logs.length === 0 && (
        <div className="py-8 text-center text-xs text-secondary">
          {i18nService.t('secondBrainTrendsLoading')}
        </div>
      )}

      {!loading && logs.length === 0 && (
        <div className="py-8 text-center text-xs text-secondary">
          {i18nService.t('secondBrainCallLogEmpty')}
        </div>
      )}

      <div className="divide-y divide-[var(--hc-border-divider)]">
        {logs.map((log) => {
          const isOpen = openLogIds.has(log.log_id);
          const isOwnerCall = Number(log.is_owner) === 1;
          const callerName = isOwnerCall
            ? '自己'
            : memberNameMap[log.caller_uid] || '员工';

          return (
            <div
              key={log.log_id}
              className="overflow-hidden transition-colors"
            >
              <div
                onClick={() => toggleOpenLog(log.log_id)}
                className="flex items-center justify-between px-1.5 py-3 cursor-pointer select-none hover:bg-[var(--hc-surface-hover)] rounded-lg transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 pr-2">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 ${
                      isOwnerCall
                        ? 'bg-[#6e6e76]/12 text-[#6e6e76] dark:text-secondary'
                        : 'bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)]'
                    }`}
                  >
                    {isOwnerCall ? '自' : callerName.slice(0, 1)}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {callerName}
                      </span>
                      <span className="text-[10.5px] text-secondary/70 tabular-nums">
                        {log.create_time}
                      </span>
                    </div>
                    <p className="text-[11px] text-secondary truncate mt-0.5">
                      触发意图：{log.query || '任务执行'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 text-xs">
                  <span className="text-[var(--lobster-primary)] font-semibold text-[11px] tabular-nums">
                    {i18nService.t('secondBrainCallLogHitCount', { count: log.hit_count })}
                  </span>
                  <svg
                    className={`w-4 h-4 text-secondary/70 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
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

              {isOpen && (
                <div className="mb-2.5 ml-10 rounded-[10px] border border-[var(--hc-border-card)] px-3.5 py-3 bg-surface-raised/45 text-xs space-y-2">
                  <div className="text-[11px] font-semibold text-secondary">
                    {i18nService.t('secondBrainCallLogHitNodes')}：
                  </div>
                  {log.nodes && log.nodes.length > 0 ? (
                    <div className="space-y-1.5 pl-2.5 border-l-2 border-[var(--lobster-primary)]/45">
                      {log.nodes.map((node) => (
                        <div
                          key={node.node_id}
                          className="text-xs text-foreground font-medium leading-relaxed"
                        >
                          「{node.proposition || `认知 #${node.node_id}`}」
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-secondary/60 text-[11px]">
                      根据指令直接推理，未命中独立命题节点
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {total > 15 && (
        <div className="flex items-center justify-between pt-3 border-t border-[var(--hc-border-divider)] text-xs text-secondary tabular-nums">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => loadLogs(page - 1)}
            className="hc-btn hc-btn-coral-hover px-3 py-1 text-xs disabled:opacity-40"
          >
            ‹ 上一页
          </button>
          <span>第 {page} 页</span>
          <button
            type="button"
            disabled={logs.length < 15 || loading}
            onClick={() => loadLogs(page + 1)}
            className="hc-btn hc-btn-coral-hover px-3 py-1 text-xs disabled:opacity-40"
          >
            下一页 ›
          </button>
        </div>
      )}
    </div>
  );
};
