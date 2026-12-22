import './assistantMessageMeta.css';

import {
  ArrowPathIcon,
  PlusIcon,
} from '@heroicons/react/24/outline';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import { stripAssistantImageDiagnostic } from '../../../shared/cowork/assistantImageDiagnostic';
import {
  isContextOverflowNotice,
  isOutputTruncated,
  stripTruncationMarkers,
} from '../../../shared/cowork/constants';
import {
  type CoworkGoal,
  formatCoworkGoalCompletionDuration,
} from '../../../shared/cowork/goal';
import { ModelPresetId, parseModelPresetId } from '../../../shared/modelPresets/constants';
import { i18nService } from '../../services/i18n';
import { secondBrainApi } from '../../services/secondBrainApi';
import { vipService } from '../../services/vipService';
import type { RootState } from '../../store';
import type { CoworkMessage, CoworkMessageMetadata } from '../../types/cowork';
import { formatMessageDateTime, formatMessageShortDateTime } from '../../utils/tokenFormat';
import BalancedModelIcon from '../icons/BalancedModelIcon';
import BrainIcon from '../icons/BrainIcon';
import ExclamationTriangleIcon from '../icons/ExclamationTriangleIcon';
import GoalIcon from '../icons/GoalIcon';
import MessageForkIcon from '../icons/MessageForkIcon';
import MarkdownContent from '../MarkdownContent';
import { CoworkUiEvent } from './constants';
import { reportConversationMessageAction } from './conversationAnalytics';
import EvolveSkillButton from './EvolveSkillButton';
import ImagePreviewModal, { type ImagePreviewSource } from './ImagePreviewModal';
import { MessageActionButton, MessageCopyButton } from './MessageActionButton';
import {
  getMessageModelLabel,
  getMessageModelLabelParts,
  MEDIA_TOKEN_DISPLAY_RE,
} from './messageDisplayUtils';
import MessageSpeechButton from './messageSpeech/MessageSpeechButton';
import ProposedPlanBlock from './ProposedPlanBlock';
import { parseProposedPlanBlock } from './proposedPlanParser';

export { MessageCopyButton as CopyButton } from './MessageActionButton';

// Stays on one line: a narrow column shortens the date (assistantMessageMeta.css),
// then the model inside the parentheses gives way; nothing wraps.
// Every visible gap in the row is 12px: clickable items (usage chip, action
// buttons) cancel their hover padding with a matching negative margin, and the
// 26px action buttons around 14px icons leave the same 12px between icons.
const SECOND_BRAIN_REF_LINE_RE = /^>\s*第二大脑[：:]\s*(.+)$/;

function extractSecondBrainRef(content: string): { body: string; refText: string | null } {
  if (!content) {
    return { body: content, refText: null };
  }
  const lines = content.split('\n');
  let lastIdx = lines.length - 1;
  while (lastIdx >= 0 && lines[lastIdx].trim() === '') {
    lastIdx -= 1;
  }
  if (lastIdx < 0) {
    return { body: content, refText: null };
  }
  const match = lines[lastIdx].trim().match(SECOND_BRAIN_REF_LINE_RE);
  if (!match) {
    return { body: content, refText: null };
  }
  const refText = match[1].trim();
  if (!refText) {
    return { body: content, refText: null };
  }
  const remaining = lines.slice(0, lastIdx);
  while (remaining.length > 0 && remaining[remaining.length - 1].trim() === '') {
    remaining.pop();
  }
  return {
    body: remaining.join('\n'),
    refText,
  };
}

export const MESSAGE_META_CLASS_NAME = 'cowork-message-meta mt-1 flex min-w-0 items-center gap-3 whitespace-nowrap text-[12px] font-normal leading-5 text-secondary select-none';
const MESSAGE_META_ACTION_CLASS_NAME = 'inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5';

const ForkButton: React.FC<{
  message: CoworkMessage;
  onFork: () => void;
}> = ({ message, onFork }) => (
  <MessageActionButton
    label={i18nService.t('coworkForkFromMessage')}
    onClick={(event) => {
      event.stopPropagation();
      reportConversationMessageAction({
        actionType: 'fork_from_assistant_message',
        message,
      });
      onFork();
    }}
    className={MESSAGE_META_ACTION_CLASS_NAME}
  >
    <MessageForkIcon className="h-3.5 w-3.5 shrink-0" />
  </MessageActionButton>
);

const ReportSecondBrainButton: React.FC<{
  assistantContent: string;
  userMessage?: CoworkMessage | null;
  sessionId?: string;
  visible?: boolean;
}> = ({ assistantContent, userMessage, sessionId, visible = true }) => {
  const [hasSecondBrain, setHasSecondBrain] = useState<boolean>(() =>
    vipService.hasSecondBrainPermission(),
  );
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return vipService.subscribe(() => {
      setHasSecondBrain(vipService.hasSecondBrainPermission());
    });
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const userRole = useSelector((state: RootState) => state.auth.userRole);

  if (!hasSecondBrain || userRole === 'staff') {
    return null;
  }

  const handleReport = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (reporting || reported) return;

    const userText = userMessage?.content?.trim() || '';
    const assistantText = assistantContent?.trim() || '';
    if (!assistantText) return;

    const effectiveSessionId = sessionId || '';
    const chatId = effectiveSessionId ? `chat_${effectiveSessionId}` : 'chat_default';
    const name = Array.from(userText.replace(/\s+/g, ' ').trim()).slice(0, 50).join('').trim() || '对话';

    setReporting(true);
    try {
      await secondBrainApi.reportChat({
        chatId,
        name,
        messages: [{
          user: userText,
          assistant: assistantText,
        }],
      });
      setReported(true);
      window.dispatchEvent(
        new CustomEvent('app:showToast', {
          detail: i18nService.t('reportToSecondBrainSuccess'),
        }),
      );
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setReported(false), 2000);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      window.dispatchEvent(
        new CustomEvent('app:showToast', {
          detail: `${i18nService.t('reportToSecondBrainFailed')}: ${errMsg}`,
        }),
      );
    } finally {
      setReporting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleReport}
      disabled={reporting}
      className={`rounded-md p-1.5 text-secondary transition-all duration-200 hover:bg-surface-raised hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${MESSAGE_META_ACTION_CLASS_NAME} ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${reporting ? 'opacity-70 cursor-wait' : ''}`}
      tabIndex={visible ? 0 : -1}
      title={i18nService.t('reportToSecondBrain')}
      aria-label={i18nService.t('reportToSecondBrain')}
    >
      {reported ? (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3.5 w-3.5 text-success shrink-0"
          aria-hidden="true"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : reporting ? (
        <ArrowPathIcon className="h-3.5 w-3.5 text-secondary animate-spin shrink-0" />
      ) : (
        <BrainIcon className="h-3.5 w-3.5 text-secondary shrink-0" />
      )}
    </button>
  );
};

/** Time and model of a turn's meta row. */
export const MessageMetaDetails: React.FC<{
  timestamp: number;
  turnMetadata?: CoworkMessageMetadata | null;
}> = ({ timestamp, turnMetadata }) => {
  const modelLabel = getMessageModelLabelParts(turnMetadata);
  const isBalancedPreset = parseModelPresetId(turnMetadata?.modelPresetId) === ModelPresetId.Balanced;
  return (
    <>
      <span className="shrink-0 tabular-nums" title={formatMessageDateTime(timestamp)}>
        <span className="cowork-message-meta-full-date">{formatMessageDateTime(timestamp)}</span>
        <span className="cowork-message-meta-short-date">{formatMessageShortDateTime(timestamp)}</span>
      </span>
      {modelLabel && (
        <span className="inline-flex min-w-0 items-center gap-1 overflow-hidden" title={getMessageModelLabel(turnMetadata) ?? undefined}>
          {isBalancedPreset && <BalancedModelIcon className="h-3.5 w-3.5 shrink-0" />}
          {modelLabel.detail ? (
            <span className="flex min-w-0">
              <span className="shrink-0">{modelLabel.name}（</span>
              <span className="min-w-0 truncate">{modelLabel.detail}</span>
              <span className="shrink-0">）</span>
            </span>
          ) : (
            <span className="min-w-0 truncate">{modelLabel.name}</span>
          )}
        </span>
      )}
    </>
  );
};

/** Shared by a text reply and a stopped turn that has no final text reply. */
export const AssistantMessageMeta: React.FC<{
  message: CoworkMessage;
  copyContent: string;
  userMessage?: CoworkMessage | null;
  sessionId?: string;
  timestamp?: number;
  turnMetadata?: CoworkMessageMetadata | null;
  turnUsageSlot?: React.ReactNode;
  onFork?: (messageId: string) => void;
  enableMessageSpeech?: boolean;
  goalCompletionLabel?: string | null;
}> = ({ message, copyContent, userMessage, sessionId, timestamp = message.timestamp, turnMetadata, turnUsageSlot, onFork,
  enableMessageSpeech = false, goalCompletionLabel }) => (
  <div className={MESSAGE_META_CLASS_NAME} data-cowork-search-exclude="true">
    {goalCompletionLabel && (
      <span className="inline-flex shrink-0 items-center gap-1 text-secondary">
        <GoalIcon className="h-3.5 w-3.5" />
        <span>{goalCompletionLabel}</span>
      </span>
    )}
    <MessageMetaDetails timestamp={timestamp} turnMetadata={turnMetadata} />
    {turnUsageSlot}
    <div className="-ml-1.5 flex shrink-0 items-center">
      {onFork && <ForkButton message={message} onFork={() => onFork(message.id)} />}
      <EvolveSkillButton
        sessionId={sessionId}
        messageId={message.id}
        className={MESSAGE_META_ACTION_CLASS_NAME}
      />
      <ReportSecondBrainButton
        assistantContent={copyContent}
        userMessage={userMessage}
        sessionId={sessionId}
      />
      <MessageCopyButton
        className={MESSAGE_META_ACTION_CLASS_NAME}
        content={copyContent}
        disabled={!copyContent.trim()}
        onCopy={(result) => reportConversationMessageAction({
          actionType: 'copy_message',
          message,
          params: {
            result,
            copySource: 'assistant_message',
            copiedLength: copyContent.length,
          },
        })}
      />
      {enableMessageSpeech && <MessageSpeechButton messageId={message.id} content={copyContent} className={MESSAGE_META_ACTION_CLASS_NAME} />}
    </div>
  </div>
);

export const getAssistantMessageCopyContent = (content: string): string => {
  const proposedPlan = parseProposedPlanBlock(stripAssistantImageDiagnostic(content));
  return [proposedPlan.visibleText.replace(MEDIA_TOKEN_DISPLAY_RE, '').trimEnd(), proposedPlan.planText]
    .filter((part): part is string => Boolean(part)).join('\n\n');
};
// ── AssistantMessageItem ─────────────────────────────────────────────────────

const AssistantMessageItem: React.FC<{
  message: CoworkMessage;
  userMessage?: CoworkMessage | null;
  sessionId?: string;
  resolveLocalFilePath?: (href: string, text: string) => string | null;
  mapDisplayText?: (value: string) => string;
  showCopyButton?: boolean;
  enableMessageSpeech?: boolean;
  onFork?: (messageId: string) => void;
  turnMetadata?: CoworkMessageMetadata | null;
  completedGoal?: CoworkGoal | null;
  /** Finished turn's credit usage, shown in the meta row of its final reply. */
  turnUsageSlot?: React.ReactNode;
  planConfirmationMessageId?: string | null;
  onConfirmPlan?: (messageId: string) => void;
  onAdjustPlan?: (messageId: string) => void;
  forceSearchExpanded?: boolean;
}> = ({
  message,
  userMessage,
  sessionId,
  resolveLocalFilePath,
  mapDisplayText,
  showCopyButton = false,
  enableMessageSpeech = false,
  onFork,
  turnMetadata,
  completedGoal,
  turnUsageSlot,
  planConfirmationMessageId,
  onConfirmPlan,
  onAdjustPlan,
  forceSearchExpanded = false,
}) => {
  const [expandedImage, setExpandedImage] = useState<ImagePreviewSource | null>(null);
  const rawContent = mapDisplayText ? mapDisplayText(message.content) : message.content;
  const sanitizedRaw = stripAssistantImageDiagnostic(rawContent);
  const isTruncated = isOutputTruncated(message.metadata as { isTruncated?: boolean; stopReason?: string });
  const cleanedContent = isTruncated ? stripTruncationMarkers(sanitizedRaw) : sanitizedRaw;
  const proposedPlan = parseProposedPlanBlock(cleanedContent);
  const displayContent = proposedPlan.visibleText.replace(MEDIA_TOKEN_DISPLAY_RE, '').trimEnd();
  const copyContent = getAssistantMessageCopyContent(rawContent);
  const goalCompletionDuration = completedGoal
    ? formatCoworkGoalCompletionDuration(completedGoal)
    : null;
  const goalCompletionLabel = goalCompletionDuration
    ? i18nService.t('coworkGoalCompletedIn').replace('{duration}', goalCompletionDuration)
    : null;
  const showPlanConfirmationActions = planConfirmationMessageId === message.id;

  const handleContinueGenerating = useCallback(() => {
    window.dispatchEvent(new CustomEvent(CoworkUiEvent.FocusInput, {
      detail: {
        text: i18nService.t('continueGeneratingPrompt'),
        clear: false,
      },
    }));
  }, []);
  const handleImageClick = useCallback((image: ImagePreviewSource) => {
    reportConversationMessageAction({
      actionType: 'open_message_image',
      message,
      params: {
        messageRole: 'assistant',
      },
    });
    setExpandedImage(image);
  }, [message]);
  useEffect(() => {
    if (!proposedPlan.didNormalizePlanText) return;
    window.electron?.log?.fromRenderer?.(
      'debug',
      'AssistantMessageItem',
      `Normalized inline section labels in proposed plan ${message.id}.`,
    );
  }, [message.id, proposedPlan.didNormalizePlanText]);
  useEffect(() => {
    if (!proposedPlan.ignoredInlineOpenTagCount) return;
    window.electron?.log?.fromRenderer?.(
      'debug',
      'AssistantMessageItem',
      `Ignored ${proposedPlan.ignoredInlineOpenTagCount} inline proposed plan tag mention(s) before block in message ${message.id}.`,
    );
  }, [message.id, proposedPlan.ignoredInlineOpenTagCount]);
  const metaRow = showCopyButton ? (
    <AssistantMessageMeta
      message={message}
      copyContent={copyContent}
      userMessage={userMessage}
      sessionId={sessionId}
      turnMetadata={turnMetadata}
      turnUsageSlot={turnUsageSlot}
      onFork={onFork}
      enableMessageSpeech={enableMessageSpeech}
      goalCompletionLabel={goalCompletionLabel}
    />
  ) : null;
  const { body: bodyContent, refText: secondBrainRefText } = extractSecondBrainRef(displayContent);
  return (
    <div
      className="relative focus:outline-none"
      data-cowork-assistant-message-id={message.id}
      data-cowork-search-message-id={message.id}
      tabIndex={showCopyButton ? 0 : undefined}
    >
      <div className="text-foreground">
        {isContextOverflowNotice(displayContent) ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 shadow-subtle dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <div className="flex-1 space-y-3">
                <p className="font-medium leading-relaxed">
                  {i18nService.t('coworkContextOverflowDesktopNotice')}
                </p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent(CoworkUiEvent.ShortcutNewSession))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-amber-700 dark:bg-amber-500 dark:text-neutral-900 dark:hover:bg-amber-400"
                >
                  <PlusIcon className="h-4 w-4" />
                  <span>{i18nService.t('newChat')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : displayContent ? (
          <div>
            <MarkdownContent
              content={bodyContent}
              className="prose dark:prose-invert max-w-none"
              resolveLocalFilePath={resolveLocalFilePath}
              forceExpanded={forceSearchExpanded}
              onImageClick={handleImageClick}
            />
            {secondBrainRefText && (
              <div className="mt-3 border-l-2 border-orange-500/70 bg-orange-500/[0.06] dark:border-orange-400/70 dark:bg-orange-400/[0.08] rounded-r-lg px-3 py-2 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                <span className="font-medium text-orange-700 dark:text-orange-300">第二大脑：</span>
                <span>{secondBrainRefText}</span>
              </div>
            )}
            {isTruncated && (
              <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/5 dark:text-amber-300">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="font-medium truncate">{i18nService.t('coworkOutputTruncatedNotice')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleContinueGenerating}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors dark:text-amber-200 dark:hover:bg-amber-400/20"
                  >
                    <ArrowPathIcon className="h-3.5 w-3.5" />
                    <span>{i18nService.t('continueGenerating')}</span>
                  </button>
                </div>
              </div>
            )}
            {metaRow}
          </div>
        ) : null}
        {proposedPlan.planText && (
          <div className={displayContent ? 'mt-4' : undefined}>
            <ProposedPlanBlock
              content={proposedPlan.planText}
              resolveLocalFilePath={resolveLocalFilePath}
              onImageClick={handleImageClick}
              showConfirmationActions={showPlanConfirmationActions}
              onConfirmExecution={showPlanConfirmationActions ? () => onConfirmPlan?.(message.id) : undefined}
              onAdjustPlan={showPlanConfirmationActions ? () => onAdjustPlan?.(message.id) : undefined}
              forceExpanded={forceSearchExpanded}
            />
          </div>
        )}
      </div>
      {!displayContent && metaRow}
      <ImagePreviewModal image={expandedImage} onClose={() => setExpandedImage(null)} />
    </div>
  );
};

export default AssistantMessageItem;
