/**
 * 录音卡三栏工作台 - 右栏：AI 纪要与协同
 *
 * 严格完全参照原型 HTML/CSS (.rcw-sum, .rcs-h, .rcs-scroll, .rcs-card, .rcw-sf)
 */

import React, { useEffect, useState } from 'react';

import type {
  LocalRecordingItem,
  RecordingExtractedItem,
} from '../../../../shared/recordingCard/localRecording';
import { LocalRecordingStatus } from '../../../../shared/recordingCard/localRecording';
import { i18nService } from '../../../services/i18n';
import { vipService } from '../../../services/vipService';

interface RecordingSummaryColumnProps {
  item: LocalRecordingItem | null;
  isSummarizing: boolean;
  isTranscribing?: boolean;
  onRegenerateSummary: () => void;
  onSyncToSecondBrain: () => void;
  onSendToChat: () => void;
  onCopySummary: () => void;
  onExportMarkdown: () => void;
  onSaveEditedSummary?: (editedSummary: string) => void;
}

export const RecordingSummaryColumn: React.FC<RecordingSummaryColumnProps> = ({
  item,
  isSummarizing,
  isTranscribing = false,
  onRegenerateSummary,
  onSyncToSecondBrain,
  onSendToChat,
  onCopySummary,
  onExportMarkdown,
  onSaveEditedSummary,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [hasSecondBrain, setHasSecondBrain] = useState<boolean>(() =>
    vipService.hasSecondBrainPermission(),
  );

  useEffect(() => {
    return vipService.subscribe(() => {
      setHasSecondBrain(vipService.hasSecondBrainPermission());
    });
  }, []);

  if (!item) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-white p-8 text-center select-none">
        <div className="w-12 h-12 rounded-[14px] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] flex items-center justify-center mb-3">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
          </svg>
        </div>
        <b className="text-[14px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardSummaryEmptyTitle')}</b>
        <p className="text-[12px] text-[#8b8b90] mt-1">{i18nService.t('recordingCardSummaryEmptyDesc')}</p>
      </div>
    );
  }

  const handleStartEdit = () => {
    setEditText(item.summary || '');
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    onSaveEditedSummary?.(editText);
    setIsEditing(false);
  };

  const extractedItems: RecordingExtractedItem[] = item.items || [];
  const isBusy = isSummarizing || isTranscribing;
  const isSynced = item.status === LocalRecordingStatus.Synced;

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-white min-h-0 select-text">
      {/* 头部 (.rcs-h) */}
      <div className="flex items-center gap-2 p-[12px_16px] border-b border-[#ebebee] shrink-0">
        <div className="w-5 h-5 rounded-[6px] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] flex items-center justify-center shrink-0">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
          </svg>
        </div>
        <span className="text-[13.5px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardSummaryTitle')}</span>
        <span className="flex-1" />

        {item.summary && !isEditing && !isBusy && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRegenerateSummary}
              className="text-[11.5px] text-[#505055] border border-[#ebebee] bg-white rounded-[7px] px-2.5 py-1 hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors cursor-pointer"
            >
              {i18nService.t('recordingCardSummaryReSummarizeBtn')}
            </button>
            <button
              type="button"
              onClick={handleStartEdit}
              className="text-[11.5px] text-[#505055] border border-[#ebebee] bg-white rounded-[7px] px-2.5 py-1 hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors cursor-pointer"
            >
              {i18nService.t('edit')}
            </button>
            <button
              type="button"
              onClick={onCopySummary}
              className="text-[11.5px] text-[#505055] border border-[#ebebee] bg-white rounded-[7px] px-2.5 py-1 hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors cursor-pointer"
            >
              {i18nService.t('copy')}
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              className="text-[11.5px] text-[#505055] border border-[#ebebee] bg-white rounded-[7px] px-2.5 py-1 hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors cursor-pointer"
            >
              {i18nService.t('export')}
            </button>
          </div>
        )}
      </div>

      {/* 内容区域 (.rcs-scroll) */}
      <div className="flex-1 overflow-y-auto p-[14px_16px] min-h-0 [scrollbar-gutter:stable]">
        {isSummarizing ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[#8b8b90]">
            <div className="w-9 h-9 rounded-full border-2 border-[#f3c8ab] border-t-[var(--lobster-primary)] animate-spin mb-3" />
            <b className="text-[13.5px] text-[#1c1c1e]">{i18nService.t('recordingCardSummaryExtractingTitle')}</b>
            <p className="text-[12px] mt-1 text-[var(--lobster-primary-hover)]">{i18nService.t('recordingCardSummaryExtractingDesc')}</p>
          </div>
        ) : !item.summary ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#8b8b90]">
            <p className="text-[12.5px] mb-3">{i18nService.t('recordingCardSummaryIdleDesc')}</p>
            {item.transcriptText && !isTranscribing && (
              <button
                type="button"
                onClick={onRegenerateSummary}
                className="text-[12px] font-medium text-white bg-[var(--lobster-primary)] rounded-[8px] px-3.5 py-1.5 hover:bg-[var(--lobster-primary-hover)] transition-colors cursor-pointer shadow-xs"
              >
                {i18nService.t('recordingCardSummaryExtractBtn')}
              </button>
            )}
          </div>
        ) : isEditing ? (
          <div className="flex flex-col h-full gap-3">
            <textarea
              value={editText}
              onChange={e => setEditText(e.target.value)}
              className="flex-1 w-full p-3 text-[13px] leading-[1.8] border border-[#f3c8ab] rounded-[10px] outline-none resize-none font-sans"
              placeholder={i18nService.t('recordingCardSummaryEditPlaceholder')}
            />
            <div className="flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="text-[12px] px-3 py-1.5 rounded-[8px] border border-[#ebebee] hover:border-[#c6c6cc]"
              >
                {i18nService.t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="text-[12px] font-medium text-white bg-[var(--lobster-primary)] px-4 py-1.5 rounded-[8px] hover:bg-[var(--lobster-primary-hover)]"
              >
                {i18nService.t('save')}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* 会议纪要区块：标题在外，白底卡片在内，原生直接渲染 */}
            <div>
              <span className="block text-[11px] font-medium text-[#8b8b90] uppercase tracking-wider mb-2 px-1">
                {i18nService.t('recordingCardSummaryMeetingNotesSection')}
              </span>
              <div className="bg-white border border-[#ebebee] rounded-[12px] p-[18px_20px] shadow-[0_1px_3px_rgba(28,28,30,0.02)]">
                <h3 className="text-[16px] font-semibold text-[#1c1c1e] tracking-tight mb-3">
                  {item.title || item.name}
                </h3>
                <div className="text-[13px] leading-[1.85] text-[#505055] whitespace-pre-wrap">
                  {item.summary}
                </div>
              </div>
            </div>

            {/* 决策规则与认知点区块：标题在外，重构卡片布局 */}
            {extractedItems.length > 0 && (
              <div>
                <span className="block text-[11px] font-medium text-[#8b8b90] uppercase tracking-wider mb-2 px-1">
                  {i18nService.t('recordingCardSummaryDecisionsSection')}
                </span>
                <div className="space-y-3">
                  {extractedItems.map((pt, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-[12px] border border-[#ebebee] bg-white hover:border-[#f3c8ab] shadow-[0_1px_2px_rgba(28,28,30,0.02)] transition-all flex flex-col gap-2.5"
                    >
                      {/* 顶栏：分类小徽章与序号 */}
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-[5px] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] border border-[#f8d9c6] shrink-0">
                          {pt.kind || i18nService.t('recordingCardSummaryDefaultKind')}
                        </span>
                        <span className="text-[11px] text-[#aeaeae] tabular-nums font-medium">
                          #{idx + 1}
                        </span>
                      </div>

                      {/* 正文：字重自然、完整展开无挤压 */}
                      <div className="text-[13.5px] text-[#1c1c1e] font-normal leading-[1.7] break-words whitespace-pre-wrap">
                        {pt.text}
                      </div>

                      {/* 底部归入层级建议条 */}
                      {pt.suggestion && (
                        <div className="text-[11.5px] text-[#8b8b90] bg-[#fafafb] border border-[#f0f0f2] rounded-[7px] px-2.5 py-1.5 leading-[1.5]">
                          {pt.suggestion}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 底部协同操作栏 (.rcw-sf)：转写中或智能总结中不显示 */}
      {!isBusy && (
        <div className="flex flex-col gap-2.5 p-[12px_16px] border-t border-[#ebebee] bg-white shrink-0 select-none">
          <span className="text-[11.5px] text-[#8b8b90] leading-snug">
            {i18nService.t('recordingCardSummarySyncBrainNotice')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSyncToSecondBrain}
              disabled={!hasSecondBrain || !item.transcriptText}
              title={!hasSecondBrain ? i18nService.t('recordingCardSummaryBrainNotAuthorized') : undefined}
              className={`flex-1 text-[12px] font-medium rounded-[8px] py-1.5 transition-colors cursor-pointer text-center shadow-xs ${
                !hasSecondBrain || !item.transcriptText
                  ? 'bg-[#f4f4f5] text-[#a1a1aa] cursor-not-allowed border border-[#e4e4e7]'
                  : 'bg-[var(--lobster-primary)] text-white hover:bg-[var(--lobster-primary-hover)]'
              }`}
            >
              {!hasSecondBrain
                ? i18nService.t('recordingCardSummaryBrainNotAuthorized')
                : isSynced
                  ? i18nService.t('recordingCardSummarySyncBrainAgain')
                  : i18nService.t('recordingCardSummarySyncBrain')}
            </button>
            <button
              type="button"
              onClick={onSendToChat}
              disabled={!item.summary}
              className={`flex-1 text-[12px] rounded-[8px] py-1.5 transition-colors text-center ${
                !item.summary
                  ? 'text-[#a1a1aa] bg-[#fafafa] border border-[#e4e4e7] cursor-not-allowed'
                  : 'text-[#505055] border border-[#ebebee] bg-white hover:border-[#c6c6cc] hover:text-[#1c1c1e] cursor-pointer'
              }`}
            >
              {i18nService.t('recordingCardSummarySendToChatBtn')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
