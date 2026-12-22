import React from 'react';

import type { ImportConflictStrategy } from '../../../shared/skills/constants';
import { i18nService } from '../../services/i18n';
import Modal from './Modal';

interface ImportConflictModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  allowOverwrite?: boolean;
  onSelect: (strategy: ImportConflictStrategy) => void;
  onClose: () => void;
}

/**
 * 导入自定义专家/技能遇到同名或同 ID 冲突时的选择弹窗。
 */
const ImportConflictModal: React.FC<ImportConflictModalProps> = ({
  isOpen,
  title,
  description,
  allowOverwrite = true,
  onSelect,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="w-[420px] max-w-[92vw] bg-surface border border-[var(--hc-border-card)] p-5 rounded-[16px] shadow-[var(--hc-shadow-modal)]"
    >
      <div className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <p className="text-xs text-secondary mt-2 leading-relaxed">{description}</p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => onSelect('skip')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-border text-secondary hover:bg-surface-raised transition-colors"
          >
            {i18nService.t('importConflictSkip')}
          </button>
          <button
            type="button"
            onClick={() => onSelect('copy')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-primary/40 text-primary hover:bg-primary/10 transition-colors"
          >
            {i18nService.t('importConflictCopy')}
          </button>
          {allowOverwrite && (
            <button
              type="button"
              onClick={() => onSelect('overwrite')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-primary text-white hover:opacity-90 transition-opacity"
            >
              {i18nService.t('importConflictOverwrite')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default ImportConflictModal;
