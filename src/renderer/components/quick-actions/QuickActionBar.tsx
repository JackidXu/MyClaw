import { ArrowPathIcon, MagnifyingGlassIcon, UserIcon } from '@heroicons/react/24/outline';
import React, { useMemo, useState } from 'react';

import type { LocalizedPrompt, LocalizedQuickAction } from '../../types/quickAction';
import AcademicCapIcon from '../icons/AcademicCapIcon';
import ChartBarIcon from '../icons/ChartBarIcon';
import DevicePhoneMobileIcon from '../icons/DevicePhoneMobileIcon';
import DocumentTextIcon from '../icons/DocumentTextIcon';
import GlobeAltIcon from '../icons/GlobeAltIcon';
import PresentationChartBarIcon from '../icons/PresentationChartBarIcon';

interface QuickActionBarProps {
  actions: LocalizedQuickAction[];
  selectedActionId?: string | null;
  selectedPromptId?: string | null;
  onActionSelect?: (actionId: string) => void;
  onPromptSelect?: (prompt: string, promptId: string, actionId: string) => void;
  onClearSelection?: () => void;
  children?: React.ReactNode;
}

// 图标映射
const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  PresentationChartBarIcon,
  GlobeAltIcon,
  DevicePhoneMobileIcon,
  DocumentTextIcon,
  ChartBarIcon,
  AcademicCapIcon,
  MagnifyingGlassIcon,
  UserIcon,
  ArrowPathIcon,
};

interface PromptItem {
  prompt: LocalizedPrompt;
  action: LocalizedQuickAction;
}

const QuickActionBar: React.FC<QuickActionBarProps> = ({
  actions,
  selectedActionId,
  selectedPromptId,
  onActionSelect,
  onPromptSelect,
  onClearSelection,
}) => {
  const [internalActionId, setInternalActionId] = useState<string | null>(null);
  const activeActionId = selectedActionId ?? internalActionId ?? actions[0]?.id ?? null;

  const activeAction = useMemo(
    () => actions.find((a) => a.id === activeActionId) || actions[0] || null,
    [actions, activeActionId],
  );

  // 当前选中分类下的推荐卡片（最多展示 4 张对齐原型 4 列布局）
  const visibleItems = useMemo<PromptItem[]>(() => {
    if (!activeAction) return [];
    return (activeAction.prompts || []).slice(0, 4).map((prompt) => ({
      prompt,
      action: activeAction,
    }));
  }, [activeAction]);

  if (actions.length === 0) {
    return null;
  }

  const handleActionTabClick = (actionId: string) => {
    setInternalActionId(actionId);
    onActionSelect?.(actionId);
  };

  const handleCardClick = (item: PromptItem) => {
    const isSelected = selectedPromptId === item.prompt.id;
    if (isSelected && onClearSelection) {
      onClearSelection();
      return;
    }
    onPromptSelect?.(item.prompt.prompt, item.prompt.id, item.action.id);
  };

  return (
    <div data-skin-quick-actions="true" className="w-full space-y-5">
      {/* 顶部居中分类胶囊栏 */}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {actions.slice(0, 6).map((action) => {
          const isTabActive = activeAction?.id === action.id;
          const IconComponent = iconMap[action.icon];

          return (
            <button
              key={action.id}
              type="button"
              onClick={() => handleActionTabClick(action.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-medium border transition-all cursor-pointer select-none ${
                isTabActive
                  ? 'bg-primary text-white border-primary shadow-[0_3px_10px_rgba(59,130,246,0.25)]'
                  : 'bg-surface text-foreground/80 border-[var(--hc-border-card)] hover:border-[var(--hc-border-control)] hover:bg-[var(--hc-surface-hover)]'
              }`}
            >
              {IconComponent && (
                <IconComponent className={`w-3.5 h-3.5 shrink-0 ${isTabActive ? 'text-white' : 'text-secondary'}`} />
              )}
              <span>{action.label}</span>
            </button>
          );
        })}
      </div>

      {/* 下方 4 列场景卡片 */}
      {visibleItems.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {visibleItems.map((item) => {
            const isSelected = selectedPromptId === item.prompt.id;
            const IconComponent = iconMap[item.action.icon];

            return (
              <div
                key={`${item.action.id}-${item.prompt.id}`}
                onClick={() => handleCardClick(item)}
                className={`group rounded-[14px] border bg-surface p-4 cursor-pointer transition-all duration-150 flex flex-col gap-2.5 relative select-none hover:shadow-[var(--hc-shadow-hover)] ${
                  isSelected
                    ? 'border-primary bg-primary/[0.04] ring-1 ring-primary/30'
                    : 'border-[var(--hc-border-card)] hover:border-primary/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-8 h-8 rounded-[9px] flex items-center justify-center text-base shrink-0 transition-transform group-hover:scale-105"
                    style={{
                      backgroundColor: item.action.color
                        ? `color-mix(in srgb, ${item.action.color} 12%, transparent)`
                        : 'var(--lobster-primary-muted)',
                      color: item.action.color || 'var(--lobster-primary)',
                    }}
                  >
                    {item.prompt.icon ? (
                      <span>{item.prompt.icon}</span>
                    ) : IconComponent ? (
                      <IconComponent className="w-4 h-4" />
                    ) : (
                      <span>🧩</span>
                    )}
                  </div>
                  {isSelected && (
                    <span className="w-4 h-4 rounded-full bg-primary text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                      ✓
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="text-[13.5px] font-semibold text-foreground leading-snug line-clamp-1 group-hover:text-primary transition-colors">
                    {item.prompt.label}
                  </div>
                  <div className="text-[12px] text-secondary leading-relaxed line-clamp-2">
                    {item.prompt.description || item.prompt.prompt}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default QuickActionBar;

