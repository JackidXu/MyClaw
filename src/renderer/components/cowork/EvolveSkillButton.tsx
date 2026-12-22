import {
  ArrowPathIcon,
  CheckIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { SkillEvolveErrorCode, SkillEvolveStatus } from '../../../shared/skills/constants';
import { i18nService } from '../../services/i18n';

const EVOLVE_ERROR_I18N_KEY: Record<SkillEvolveErrorCode, string> = {
  [SkillEvolveErrorCode.InvalidRequest]: 'coworkEvolveErrorInvalidRequest',
  [SkillEvolveErrorCode.RuntimeUnavailable]: 'coworkEvolveErrorRuntimeUnavailable',
  [SkillEvolveErrorCode.HistoryUnavailable]: 'coworkEvolveErrorHistoryUnavailable',
  [SkillEvolveErrorCode.EmptyModelResponse]: 'coworkEvolveErrorEmptyModelResponse',
  [SkillEvolveErrorCode.InvalidJson]: 'coworkEvolveErrorInvalidJson',
  [SkillEvolveErrorCode.InvalidFormat]: 'coworkEvolveErrorInvalidFormat',
  [SkillEvolveErrorCode.MissingFields]: 'coworkEvolveErrorMissingFields',
  [SkillEvolveErrorCode.InvalidFrontmatter]: 'coworkEvolveErrorInvalidFrontmatter',
};

const EVOLVE_SKIP_CONFIRM_KEY = 'heyclaw_evolve_skip_confirm';
const POPOVER_WIDTH_PX = 300;
const POPOVER_ESTIMATED_HEIGHT_PX = 160;
const POPOVER_GAP_PX = 8;
const POPOVER_VIEWPORT_PADDING_PX = 12;
const SUCCESS_RESET_MS = 2500;

function readSkipConfirmPreference(): boolean {
  try {
    return window.localStorage.getItem(EVOLVE_SKIP_CONFIRM_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSkipConfirmPreference(skip: boolean): void {
  try {
    if (skip) {
      window.localStorage.setItem(EVOLVE_SKIP_CONFIRM_KEY, '1');
    } else {
      window.localStorage.removeItem(EVOLVE_SKIP_CONFIRM_KEY);
    }
  } catch {
    // 忽略受限环境下的 localStorage 写入失败
  }
}

function showToast(message: string): void {
  window.dispatchEvent(
    new CustomEvent('app:showToast', {
      detail: message,
    }),
  );
}

interface EvolveSkillButtonProps {
  sessionId?: string;
  messageId: string;
  className?: string;
  visible?: boolean;
}

/** 对话回复操作栏中的「进化」按钮：将本轮执行过程提炼为可复用 Skill。 */
const EvolveSkillButton: React.FC<EvolveSkillButtonProps> = ({
  sessionId,
  messageId,
  className = '',
  visible = true,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [skipNextConfirm, setSkipNextConfirm] = useState(false);
  const [evolving, setEvolving] = useState(false);
  const [evolved, setEvolved] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const popoverId = useId();
  const checkboxId = useId();

  useEffect(() => () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
  }, []);

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popoverHeight = popoverRef.current?.offsetHeight || POPOVER_ESTIMATED_HEIGHT_PX;
    const placeAbove = rect.top >= popoverHeight + POPOVER_GAP_PX + POPOVER_VIEWPORT_PADDING_PX;
    const top = placeAbove
      ? rect.top - popoverHeight - POPOVER_GAP_PX
      : Math.min(window.innerHeight - popoverHeight - POPOVER_VIEWPORT_PADDING_PX, rect.bottom + POPOVER_GAP_PX);
    const left = Math.min(
      Math.max(POPOVER_VIEWPORT_PADDING_PX, rect.left),
      Math.max(POPOVER_VIEWPORT_PADDING_PX, window.innerWidth - POPOVER_WIDTH_PX - POPOVER_VIEWPORT_PADDING_PX),
    );
    setPopoverStyle({
      position: 'fixed',
      top: Math.max(POPOVER_VIEWPORT_PADDING_PX, top),
      left,
      width: POPOVER_WIDTH_PX,
      zIndex: 60,
    });
  }, []);

  useLayoutEffect(() => {
    if (!confirmOpen) return undefined;
    updatePopoverPosition();
    const handleViewportChange = () => updatePopoverPosition();
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [confirmOpen, updatePopoverPosition]);

  useEffect(() => {
    if (!confirmOpen) return undefined;
    popoverRef.current?.focus({ preventScroll: true });

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setConfirmOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setConfirmOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmOpen]);

  const runEvolve = useCallback(async () => {
    if (!sessionId || !messageId || evolving) return;
    setConfirmOpen(false);
    setEvolving(true);
    showToast(i18nService.t('coworkEvolveRunning'));
    try {
      const api = window.electron?.skills?.evolveFromMessage;
      if (!api) {
        showToast(i18nService.t('coworkEvolveFailed'));
        return;
      }
      const result = await api({ sessionId, messageId });
      if (result.success && result.status === SkillEvolveStatus.Success) {
        setEvolved(true);
        const skillLabel = result.skillName || result.skillId || '';
        showToast(
          i18nService.t('coworkEvolveSuccess').replace('{name}', skillLabel),
        );
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => setEvolved(false), SUCCESS_RESET_MS);
        return;
      }

      const fallbackMessage = result.status === SkillEvolveStatus.BlockedBySecurity
        ? i18nService.t('coworkEvolveBlocked')
        : result.status === SkillEvolveStatus.EmptyTurn
          ? i18nService.t('coworkEvolveEmpty')
          : i18nService.t('coworkEvolveFailed');
      const localizedDetail = result.errorCode
        ? i18nService.t(EVOLVE_ERROR_I18N_KEY[result.errorCode])
        : (result.status === SkillEvolveStatus.Failed ? result.error : undefined);
      showToast(localizedDetail ? `${fallbackMessage}: ${localizedDetail}` : fallbackMessage);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      showToast(`${i18nService.t('coworkEvolveFailed')}: ${detail}`);
    } finally {
      setEvolving(false);
    }
  }, [evolving, messageId, sessionId]);

  const handleTriggerClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!sessionId || evolving) return;
    if (readSkipConfirmPreference()) {
      void runEvolve();
      return;
    }
    setSkipNextConfirm(false);
    setConfirmOpen(prev => !prev);
  };

  const handleConfirm = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (skipNextConfirm) {
      writeSkipConfirmPreference(true);
    }
    void runEvolve();
  };

  const handleCancel = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    setConfirmOpen(false);
  };

  if (!sessionId) {
    return null;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTriggerClick}
        disabled={evolving}
        className={`inline-flex shrink-0 items-center justify-center rounded-md p-1.5 text-secondary transition-all duration-200 hover:bg-surface-raised hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${className} ${
          visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        } ${evolving ? 'opacity-70 cursor-wait' : ''} ${confirmOpen ? 'bg-primary/10 text-primary' : ''}`}
        tabIndex={visible ? 0 : -1}
        aria-haspopup="dialog"
        aria-expanded={confirmOpen}
        aria-controls={confirmOpen ? popoverId : undefined}
        title={i18nService.t('coworkEvolveAction')}
        aria-label={i18nService.t('coworkEvolveAction')}
      >
        {evolved ? (
          <CheckIcon className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
        ) : evolving ? (
          <ArrowPathIcon className="h-3.5 w-3.5 text-secondary animate-spin shrink-0" aria-hidden="true" />
        ) : (
          <SparklesIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
      </button>

      {confirmOpen && createPortal(
        <div
          id={popoverId}
          ref={popoverRef}
          role="dialog"
          aria-modal="false"
          aria-label={i18nService.t('coworkEvolveConfirmTitle')}
          tabIndex={-1}
          style={popoverStyle}
          onClick={event => event.stopPropagation()}
          className="rounded-xl border border-border bg-surface p-4 shadow-xl outline-none"
        >
          <div className="text-sm font-semibold text-foreground">
            {i18nService.t('coworkEvolveConfirmTitle')}
          </div>
          <p className="mt-1.5 text-xs leading-5 text-secondary">
            {i18nService.t('coworkEvolveConfirmDescription')}
          </p>
          <div className="mt-4 flex items-center justify-between gap-2">
            <label
              htmlFor={checkboxId}
              className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-secondary select-none"
            >
              <input
                id={checkboxId}
                type="checkbox"
                checked={skipNextConfirm}
                onChange={event => setSkipNextConfirm(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-border accent-primary"
              />
              <span>{i18nService.t('coworkEvolveDontRemindAgain')}</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-md px-2.5 py-1 text-xs text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
              >
                {i18nService.t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="rounded-md bg-primary/15 px-3 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/25"
              >
                {i18nService.t('coworkEvolveConfirmButton')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default EvolveSkillButton;
