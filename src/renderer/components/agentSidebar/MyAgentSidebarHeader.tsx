import { ChevronRightIcon, MagnifyingGlassIcon, PlusIcon } from '@heroicons/react/24/outline';
import React from 'react';

import { i18nService } from '../../services/i18n';
import Tooltip, { TooltipAlign, TooltipPosition } from '../ui/Tooltip';

interface MyAgentSidebarHeaderProps {
  onCreateChat?: () => void;
  onCreateAgent?: () => void;
  onSearchTasks?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const MyAgentSidebarHeader: React.FC<MyAgentSidebarHeaderProps> = ({
  onCreateChat,
  onCreateAgent,
  onSearchTasks,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const handleCreate = onCreateChat || onCreateAgent;
  return (
    <div
      onClick={onToggleCollapse}
      role={onToggleCollapse ? 'button' : undefined}
      tabIndex={onToggleCollapse ? 0 : undefined}
      aria-expanded={onToggleCollapse ? !isCollapsed : undefined}
      onKeyDown={onToggleCollapse ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggleCollapse();
        }
      } : undefined}
      className={`group sticky top-0 z-30 -ml-[6px] flex h-9 w-[calc(100%+12px)] items-center justify-between bg-surface-raised pl-3 pr-1 transition-colors hover:bg-[var(--hc-surface-hover)] ${onToggleCollapse ? 'cursor-pointer select-none' : ''}`}
    >
      <h2 className="min-w-0 truncate text-[12.5px] font-semibold text-foreground/90 tracking-[-0.01em]">
        {i18nService.t('myChats')}
      </h2>
      <div className="flex items-center gap-0.5">
        {onSearchTasks && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSearchTasks();
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-secondary/60 transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
            aria-label="搜索任务"
          >
            <MagnifyingGlassIcon className="h-3.5 w-3.5" />
          </button>
        )}
        {handleCreate && (
          <Tooltip
            content={i18nService.t('newChat')}
            position={TooltipPosition.Bottom}
            align={TooltipAlign.End}
            delay={300}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCreate();
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-secondary/60 transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
              aria-label={i18nService.t('newChat')}
            >
              <PlusIcon className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}
        {onToggleCollapse && (
          <span className="inline-flex h-6 w-5 items-center justify-center">
            <ChevronRightIcon
              className={`h-3 w-3 shrink-0 text-secondary/75 transition-transform duration-150 ${isCollapsed ? 'rotate-0' : 'rotate-90'}`}
            />
          </span>
        )}
      </div>
    </div>
  );
};

export default MyAgentSidebarHeader;
