import { XMarkIcon } from '@heroicons/react/24/outline';
import React from 'react';

import { i18nService } from '../../services/i18n';
import Modal from '../common/Modal';
import { type ScheduledTaskTemplate } from './taskTemplates';

interface ScheduledTaskTemplatePickerModalProps {
  templates: readonly ScheduledTaskTemplate[];
  onClose: () => void;
  onNew: () => void;
  onSelect: (template: ScheduledTaskTemplate) => void;
}

const ScheduledTaskTemplatePickerModal: React.FC<ScheduledTaskTemplatePickerModalProps> = ({
  templates,
  onClose,
  onNew,
  onSelect,
}) => {
  return (
    <Modal
      isOpen
      onClose={onClose}
      overlayClassName="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[2px]"
      className="w-[calc(100vw-56px)] max-w-[860px] max-h-[86vh] rounded-[16px] border border-[var(--hc-border-card)] bg-surface shadow-[var(--hc-shadow-modal)] overflow-hidden flex flex-col"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-6 py-4 border-b border-border">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground">
            {i18nService.t('scheduledTasksTemplateTitle')}
          </h2>
          <p className="mt-0.5 truncate text-xs text-secondary">
            {i18nService.t('scheduledTasksTemplateSubtitle')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onNew}
            className="h-8 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground hover:bg-surface-raised transition-colors"
          >
            {i18nService.t('scheduledTasksTemplateNew')}
          </button>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-surface-raised transition-colors">
            <XMarkIcon className="h-5 w-5 text-secondary" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {templates.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-secondary">
            {i18nService.t('scheduledTasksTemplateEmpty')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((template) => {
              return (
                <div
                  key={template.id}
                  onClick={() => onSelect(template)}
                  className="group flex flex-col gap-2 rounded-[12px] border border-[var(--hc-border-divider)] bg-surface p-4 text-left transition-all hover:border-[var(--hc-border-control)] hover:shadow-[var(--hc-shadow-hover)] cursor-pointer"
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="truncate text-sm font-bold text-foreground">
                      {i18nService.t(template.titleKey)}
                    </div>
                    {template.scheduleLabelKey && (
                      <div className="shrink-0 truncate text-xs text-secondary">
                        {i18nService.t(template.scheduleLabelKey)}
                      </div>
                    )}
                  </div>
                  <div>
                    <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {i18nService.t(template.scheduleBadgeKey)}
                    </span>
                  </div>
                  <div className="text-xs leading-relaxed text-secondary line-clamp-2">
                    {i18nService.t(template.teamKey)}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(template);
                    }}
                    className="hc-btn hc-btn-dark mt-auto w-full py-1.5 text-xs"
                  >
                    {i18nService.t('scheduledTasksTemplateAdoptBtn')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};

export default ScheduledTaskTemplatePickerModal;
