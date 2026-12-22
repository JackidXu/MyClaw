import { CheckIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { catalogAnalyticsId, UsageAnalytics, UsageStage } from '@shared/analytics/usage';
import { canonicalizeMediaModelId, GPT_IMAGE_2_MODEL_ID, mediaModelDisplayName } from '@shared/mediaModelAliases';
import { ProviderName } from '@shared/providers';
import Lottie from 'lottie-react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';

import { type MediaSelection, MediaSelectionSource } from '../../../shared/media/defaultPolicy';
import { getProviderIcon, ProviderIconId } from '../../providers/uiRegistry';
import { i18nService } from '../../services/i18n';
import { LogReporterAction, reportYdAnalyzer } from '../../services/logReporter';
import { localStore } from '../../services/store';
import { getDraftAnalytics, getSessionUsageContext } from '../../services/usageAnalytics';
import { type AppDispatch, RootState, store } from '../../store';
import { setMediaModels, setMediaSelection } from '../../store/slices/coworkSlice';
import type { MediaModel } from '../../types/mediaGeneration';
import CardToggle from '../common/CardToggle';
import Modal from '../common/Modal';
import { PROMPT_MENU_ROW_CLASS, PROMPT_SUBMENU_POSITION_CLASS, type PromptMenuItemControl } from '../common/promptSubmenu';
import MagicIcon from '../icons/MagicIcon';
import mediaGenAnimation from '../icons/MediaGenIcon.json';
import { resolvePopoverPlacement } from './popoverPlacement';

interface SavedMediaSelection {
  image?: { modelId: string; modelName: string };
  video?: { modelId: string; modelName: string };
  watermark?: boolean;
}

const MEDIA_SELECTION_KV_KEY = 'media_selection';

const normalizeSavedMediaSelectionEntry = (
  entry: { modelId: string; modelName: string } | undefined,
): { modelId: string; modelName: string } | undefined => {
  if (!entry) return undefined;
  const modelId = canonicalizeMediaModelId(entry.modelId);
  return {
    modelId,
    modelName: mediaModelDisplayName(modelId, entry.modelName),
  };
};

const normalizeSavedMediaSelection = (saved: SavedMediaSelection | null | undefined): SavedMediaSelection => {
  const image = normalizeSavedMediaSelectionEntry(saved?.image);
  const video = normalizeSavedMediaSelectionEntry(saved?.video);
  return {
    ...(image ? { image } : {}),
    ...(video ? { video } : {}),
    ...(typeof saved?.watermark === 'boolean' ? { watermark: saved.watermark } : {}),
  };
};

const pendingSavedMediaSelectionLoads = new Map<
  string,
  Promise<SavedMediaSelection | null>
>();

const getMediaSelectionStoreKey = (ownerAccountKey: string): string => (
  `${MEDIA_SELECTION_KV_KEY}:${ownerAccountKey}`
);

const getDraftMediaSelectionStoreKey = (ownerAccountKey: string, draftKey: string): string => (
  `${MEDIA_SELECTION_KV_KEY}:${ownerAccountKey}:draft:${draftKey}`
);

export const persistDraftMediaSelection = (
  ownerAccountKey: string,
  draftKey: string,
  selection: MediaSelection | undefined,
): void => {
  if (!ownerAccountKey || !draftKey || draftKey === '__home__' || !selection) return;
  const saved: SavedMediaSelection = {
    ...(selection.imageModelId
      ? { image: { modelId: selection.imageModelId, modelName: mediaModelDisplayName(selection.imageModelId, selection.modelName) } }
      : selection.mode === 'image' && selection.modelId
        ? { image: { modelId: selection.modelId, modelName: mediaModelDisplayName(selection.modelId, selection.modelName) } }
        : {}),
    ...(selection.videoModelId
      ? { video: { modelId: selection.videoModelId, modelName: mediaModelDisplayName(selection.videoModelId, selection.modelName) } }
      : selection.mode === 'video' && selection.modelId
        ? { video: { modelId: selection.modelId, modelName: mediaModelDisplayName(selection.modelId, selection.modelName) } }
        : {}),
    ...(typeof selection.watermark === 'boolean' ? { watermark: selection.watermark } : {}),
  };
  void localStore.setItem(getDraftMediaSelectionStoreKey(ownerAccountKey, draftKey), saved).catch((error) => {
    logMediaModelPickerDiagnostic('warn', 'failed to persist draft media selection', error);
  });
};

const loadDraftMediaSelection = async (
  ownerAccountKey: string,
  draftKey: string,
): Promise<SavedMediaSelection | null> => {
  if (draftKey === '__home__') {
    return loadSavedMediaSelection(ownerAccountKey);
  }
  return localStore.getItem<SavedMediaSelection>(
    getDraftMediaSelectionStoreKey(ownerAccountKey, draftKey),
  );
};

const loadSavedMediaSelection = (
  ownerAccountKey: string,
): Promise<SavedMediaSelection | null> => {
  const pending = pendingSavedMediaSelectionLoads.get(ownerAccountKey);
  if (pending) return pending;

  const selectionStoreKey = getMediaSelectionStoreKey(ownerAccountKey);
  const load = (async () => {
    const scopedSelection = await localStore.getItem<SavedMediaSelection>(selectionStoreKey);
    if (scopedSelection !== null) return scopedSelection;

    const legacySelection = await localStore.getItem<SavedMediaSelection>(MEDIA_SELECTION_KV_KEY);
    if (legacySelection === null) return null;

    const normalizedSelection = normalizeSavedMediaSelection(legacySelection);
    try {
      await localStore.setItem(selectionStoreKey, normalizedSelection);
      await localStore.removeItem(MEDIA_SELECTION_KV_KEY);
      logMediaModelPickerDiagnostic('debug', 'migrated legacy media selection to the current account');
    } catch (error) {
      logMediaModelPickerDiagnostic('warn', 'failed to persist account-scoped media selection', error);
    }
    return normalizedSelection;
  })().finally(() => {
    if (pendingSavedMediaSelectionLoads.get(ownerAccountKey) === load) {
      pendingSavedMediaSelectionLoads.delete(ownerAccountKey);
    }
  });
  pendingSavedMediaSelectionLoads.set(ownerAccountKey, load);
  return load;
};

// The model list needs room for the longest name next to a price such as
// "x30-60 积分/张输出图"; the login/subscribe prompt cards keep a compact width.
const MEDIA_MODEL_LIST_PANEL_WIDTH = 260;
const MEDIA_PROMPT_PANEL_WIDTH = 240;
const MEDIA_PANEL_ESTIMATED_HEIGHT = 380;
const EMPTY_MEDIA_MODELS: { image: MediaModel[]; video: MediaModel[] } = {
  image: [],
  video: [],
};

const logMediaModelPickerDiagnostic = (
  level: 'debug' | 'warn',
  message: string,
  error?: unknown,
): void => {
  const errorMessage = error === undefined
    ? ''
    : `: ${error instanceof Error ? error.message : String(error)}`;
  const resolvedMessage = `${message}${errorMessage}`.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (level === 'warn') {
    console.warn(`[MediaModelPicker] ${resolvedMessage}`);
  } else {
    console.debug(`[MediaModelPicker] ${resolvedMessage}`);
  }
  try {
    window.electron?.log?.fromRenderer?.(level, 'MediaModelPicker', resolvedMessage);
  } catch {
    // Diagnostics must not interrupt model selection or local persistence.
  }
};

type MediaIconKey = ProviderName | ProviderIconId;

const normalizeMediaModel = (model: MediaModel): MediaModel => {
  const modelId = canonicalizeMediaModelId(model.modelId);
  const displayName = mediaModelDisplayName(modelId, model.displayName);
  if (modelId === model.modelId && displayName === model.displayName) {
    return model;
  }
  return { ...model, modelId, displayName };
};

const MEDIA_ICON_HINTS: Array<{ pattern: RegExp; iconKey: MediaIconKey }> = [
  { pattern: /gpt[\s-]*image[\s-]*2|canvas[\s-]*20/i, iconKey: ProviderName.OpenAI },
  { pattern: /nano[\s-]*banana[\s-]*(?:2|pro)|nano[\s-]*banan[\s-]*(?:2|pro)|banana[\s-]*(?:2|pro)/i, iconKey: ProviderIconId.Banana },
  { pattern: /doubao|seedream|豆包/i, iconKey: ProviderIconId.Doubao },
  { pattern: /minimax/i, iconKey: ProviderName.Minimax },
  { pattern: /qwen|qwq|wan2\.7|z-image/i, iconKey: ProviderName.Qwen },
  { pattern: /kling/i, iconKey: ProviderIconId.Kling },
  { pattern: /happyhorse|happy.horse/i, iconKey: ProviderIconId.HappyHorse },
];

interface MediaPricingTierConfig {
  label?: string;
  resolution?: string;
  duration?: number;
  audio?: boolean;
  hasVideoInput?: boolean;
  outputPixelsMin?: number | string;
  outputPixelsMax?: number | string;
  costYuan?: number | string;
  outputCostYuan?: number | string;
  credits?: number | string;
  outputCredits?: number | string;
  pricePerMillionTokens?: number | string;
}

interface MediaPricingConfig {
  billingUnit?: string;
  adapterType?: string;
  currency?: string;
  pricingModel?: string;
  usdToCny?: number | string;
  unitLabel?: string;
  upstreamModelId?: string;
  inputCostYuan?: number | string;
  inputCredits?: number | string;
  freeInputImageCount?: number | string;
  inputFreeCount?: number | string;
  freeInputImages?: number | string;
  outputCostYuan?: number | string;
  outputCredits?: number | string;
  usagePricing?: TokenUsagePricing;
  estimatedUsage?: EstimatedTokenUsage;
  defaultParams?: Record<string, unknown>;
  tiers?: MediaPricingTierConfig[];
}

interface TokenUsagePricing {
  textInputUsdPerMillion?: number;
  imageInputUsdPerMillion?: number;
  cachedInputUsdPerMillion?: number;
  cachedImageInputUsdPerMillion?: number;
  textOutputUsdPerMillion?: number;
  imageOutputUsdPerMillion?: number;
  thinkingOutputUsdPerMillion?: number;
}

interface EstimatedTokenUsage {
  textInputTokens?: number;
  imageInputTokensPerImage?: number;
  cachedInputTokens?: number;
  cachedImageInputTokens?: number;
  textOutputTokens?: number;
  imageOutputTokensPerImage?: number;
  thinkingOutputTokens?: number;
}

const CREDITS_PER_CNY = 100;
const DEFAULT_USD_TO_CNY = 7;
const BANANA_2_MODEL_ID = 'banana-2';
const BANANA_PRO_MODEL_ID = 'banana-pro';
const BANANA_2_ESTIMATE_KEYS = new Set([
  BANANA_2_MODEL_ID,
  'banana2',
  'banana 2',
  'nano banana 2',
  'g3.1-flash-image-preview',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-image-preview',
]);
const BANANA_PRO_ESTIMATE_KEYS = new Set([
  BANANA_PRO_MODEL_ID,
  'banana pro',
  'nanobanana pro',
  'nano banana pro',
  'gemini3proimage',
  'g3-pro-image-preview',
  'gemini-3-pro-image',
  'gemini-3-pro-image-preview',
]);

interface ClientEstimateUsagePart {
  tokens: number;
  creditsPerMillion: number;
  zhLabel: string;
  enLabel: string;
}

interface ClientEstimateConfig {
  credits: number;
  discountLabel?: string;
  inputImageCount: number;
  outputImageCount: number;
  usageParts: ClientEstimateUsagePart[];
}

const CLIENT_ESTIMATE_CONFIGS: Record<string, ClientEstimateConfig> = {
  [GPT_IMAGE_2_MODEL_ID]: {
    credits: 30,
    discountLabel: '6折',
    inputImageCount: 1,
    outputImageCount: 1,
    usageParts: [
      { tokens: 83, creditsPerMillion: 2100, zhLabel: '文本 token', enLabel: 'text tokens' },
      { tokens: 1050, creditsPerMillion: 5600, zhLabel: '图片输入 token', enLabel: 'image-input tokens' },
      { tokens: 1900, creditsPerMillion: 12600, zhLabel: '图片输出 token', enLabel: 'image-output tokens' },
    ],
  },
  [BANANA_2_MODEL_ID]: {
    credits: 49,
    inputImageCount: 0,
    outputImageCount: 1,
    usageParts: [
      { tokens: 60, creditsPerMillion: 350, zhLabel: '文本 token', enLabel: 'text tokens' },
      { tokens: 1120, creditsPerMillion: 42000, zhLabel: '图片输出 token', enLabel: 'image-output tokens' },
      { tokens: 922, creditsPerMillion: 2100, zhLabel: '思考输出 token', enLabel: 'thinking-output tokens' },
    ],
  },
  [BANANA_PRO_MODEL_ID]: {
    credits: 94,
    inputImageCount: 0,
    outputImageCount: 1,
    usageParts: [
      { tokens: 60, creditsPerMillion: 1400, zhLabel: '文本 token', enLabel: 'text tokens' },
      { tokens: 1120, creditsPerMillion: 84000, zhLabel: '图片输出 token', enLabel: 'image-output tokens' },
    ],
  },
};

const TOKEN_PRICING_FIELDS: Array<{ key: keyof TokenUsagePricing; labelKey: string }> = [
  { key: 'textInputUsdPerMillion', labelKey: 'mediaTokenPricingTextInput' },
  { key: 'imageInputUsdPerMillion', labelKey: 'mediaTokenPricingImageInput' },
  { key: 'cachedInputUsdPerMillion', labelKey: 'mediaTokenPricingCachedInput' },
  { key: 'cachedImageInputUsdPerMillion', labelKey: 'mediaTokenPricingCachedImageInput' },
  { key: 'textOutputUsdPerMillion', labelKey: 'mediaTokenPricingTextOutput' },
  { key: 'imageOutputUsdPerMillion', labelKey: 'mediaTokenPricingImageOutput' },
  { key: 'thinkingOutputUsdPerMillion', labelKey: 'mediaTokenPricingThinkingOutput' },
];

const toFiniteNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

const countArrayParam = (value: unknown): number => Array.isArray(value) ? value.length : 0;

const getPricingConfig = (model: MediaModel): MediaPricingConfig | undefined => {
  if (!model.pricing || typeof model.pricing !== 'object') return undefined;
  return model.pricing as MediaPricingConfig;
};

const isTokenBillingModel = (model: MediaModel): boolean => {
  return getPricingConfig(model)?.billingUnit === 'per_token';
};

const isImageIoBillingModel = (model: MediaModel): boolean => {
  return getPricingConfig(model)?.billingUnit === 'per_image_io';
};

const getNormalizedClientEstimateKeys = (model: MediaModel): string[] => {
  const pricing = getPricingConfig(model);
  return [
    model.modelId,
    canonicalizeMediaModelId(model.modelId),
    model.displayName,
    pricing?.adapterType,
    pricing?.pricingModel,
    pricing?.upstreamModelId,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map(value => value.trim().toLowerCase());
};

const getClientEstimateConfig = (model: MediaModel): ClientEstimateConfig | undefined => {
  const estimateKeys = getNormalizedClientEstimateKeys(model);
  if (estimateKeys.includes(GPT_IMAGE_2_MODEL_ID)) return CLIENT_ESTIMATE_CONFIGS[GPT_IMAGE_2_MODEL_ID];
  if (estimateKeys.some(key => BANANA_2_ESTIMATE_KEYS.has(key))) return CLIENT_ESTIMATE_CONFIGS[BANANA_2_MODEL_ID];
  if (estimateKeys.some(key => BANANA_PRO_ESTIMATE_KEYS.has(key))) return CLIENT_ESTIMATE_CONFIGS[BANANA_PRO_MODEL_ID];
  return undefined;
};

const getCreditsPerUsd = (pricing?: MediaPricingConfig): number => {
  const usdToCny = toFiniteNumber(pricing?.usdToCny) ?? DEFAULT_USD_TO_CNY;
  return usdToCny * CREDITS_PER_CNY;
};

const usageCostCredits = (tokens: number | undefined, usdPerMillion: number | undefined, creditsPerUsd: number): number => {
  if (!tokens || !usdPerMillion) return 0;
  return tokens * usdPerMillion / 1_000_000 * creditsPerUsd;
};

const getDefaultOutputImageCount = (defaultParams?: Record<string, unknown>): number => {
  const count = toFiniteNumber(defaultParams?.n) ?? toFiniteNumber(defaultParams?.count) ?? 1;
  return Math.max(1, Math.floor(count));
};

const getDefaultInputImageCount = (defaultParams?: Record<string, unknown>): number => {
  if (!defaultParams) return 0;
  return countArrayParam(defaultParams.images)
    + countArrayParam(defaultParams.referenceImages)
    + countArrayParam(defaultParams.imageUrls);
};

const calculateEstimatedTokenCredits = (model: MediaModel): number | undefined => {
  const pricing = getPricingConfig(model);
  const usagePricing = pricing?.usagePricing;
  const estimatedUsage = pricing?.estimatedUsage;
  if (!usagePricing || !estimatedUsage) return undefined;

  const defaultParams = pricing?.defaultParams;
  const creditsPerUsd = getCreditsPerUsd(pricing);
  const outputImages = getDefaultOutputImageCount(defaultParams);
  const inputImages = getDefaultInputImageCount(defaultParams);

  const credits =
    usageCostCredits(estimatedUsage.textInputTokens, usagePricing.textInputUsdPerMillion, creditsPerUsd)
    + usageCostCredits(
      inputImages * (estimatedUsage.imageInputTokensPerImage ?? 0),
      usagePricing.imageInputUsdPerMillion,
      creditsPerUsd,
    )
    + usageCostCredits(estimatedUsage.cachedInputTokens, usagePricing.cachedInputUsdPerMillion, creditsPerUsd)
    + usageCostCredits(
      estimatedUsage.cachedImageInputTokens,
      usagePricing.cachedImageInputUsdPerMillion,
      creditsPerUsd,
    )
    + usageCostCredits(estimatedUsage.textOutputTokens, usagePricing.textOutputUsdPerMillion, creditsPerUsd)
    + usageCostCredits(
      outputImages * (estimatedUsage.imageOutputTokensPerImage ?? 0),
      usagePricing.imageOutputUsdPerMillion,
      creditsPerUsd,
    )
    + usageCostCredits(estimatedUsage.thinkingOutputTokens, usagePricing.thinkingOutputUsdPerMillion, creditsPerUsd);

  return credits > 0 ? credits : undefined;
};

const getEstimatedRequestCredits = (model: MediaModel): number | undefined => {
  const clientEstimate = getClientEstimateConfig(model);
  if (clientEstimate) return clientEstimate.credits;
  if (!isTokenBillingModel(model)) return undefined;
  const unitCredits = toFiniteNumber(model.unitCredits);
  if (unitCredits && unitCredits > 0) return unitCredits;
  return calculateEstimatedTokenCredits(model);
};

const formatCreditAmount = (credits: number): string => {
  if (Number.isInteger(credits)) return credits.toString();
  return credits.toFixed(2).replace(/\.?0+$/, '');
};

const formatEstimatedCredits = (credits: number): string => {
  return Math.max(1, Math.round(credits)).toString();
};

const pricingCredits = (creditsValue: unknown, costYuanValue: unknown): number | undefined => {
  const directCredits = toFiniteNumber(creditsValue);
  if (directCredits != null) return directCredits;
  const costYuan = toFiniteNumber(costYuanValue);
  if (costYuan != null) return costYuan * CREDITS_PER_CNY;
  return undefined;
};

const tierCredits = (tier: MediaPricingTierConfig): number => {
  const credits = pricingCredits(tier.outputCredits ?? tier.credits, tier.outputCostYuan ?? tier.costYuan);
  if (credits != null) return credits;
  const pricePerMillionTokens = toFiniteNumber(tier.pricePerMillionTokens);
  if (pricePerMillionTokens != null) return pricePerMillionTokens * CREDITS_PER_CNY;
  return 0;
};

const formatPixelCount = (pixels: number): string => {
  if (i18nService.getLanguage() === 'zh') {
    if (pixels >= 10_000) return i18nService.t('mediaPixelTenThousand', { amount: formatCreditAmount(pixels / 10_000) });
    return formatCreditAmount(pixels);
  }
  if (pixels >= 1_000_000) return `${formatCreditAmount(pixels / 1_000_000)}M`;
  if (pixels >= 1_000) return `${formatCreditAmount(pixels / 1_000)}K`;
  return formatCreditAmount(pixels);
};

const formatOutputPixelTierLabel = (tier: MediaPricingTierConfig): string => {
  if (tier.label) return tier.label;
  const min = toFiniteNumber(tier.outputPixelsMin);
  const max = toFiniteNumber(tier.outputPixelsMax);
  if (min != null && max != null) {
    return i18nService.t('mediaOutputPixelRange', {
      min: formatPixelCount(min),
      max: formatPixelCount(max),
    });
  }
  if (max != null) {
    return i18nService.t('mediaOutputPixelMax', {
      max: formatPixelCount(max),
    });
  }
  if (min != null) {
    return i18nService.t('mediaOutputPixelMin', {
      min: formatPixelCount(min - 1),
    });
  }
  return i18nService.t('mediaOutputImage');
};

const getImageIoOutputTierCredits = (pricing?: MediaPricingConfig): number[] => {
  const tierCreditsList = pricing?.tiers
    ?.map(tier => tierCredits(tier))
    .filter(credits => credits > 0) ?? [];
  if (tierCreditsList.length > 0) return tierCreditsList;
  const outputCredits = pricingCredits(pricing?.outputCredits, pricing?.outputCostYuan);
  return outputCredits != null && outputCredits > 0 ? [outputCredits] : [];
};

const getFreeInputImageCount = (pricing?: MediaPricingConfig): number => {
  const freeCount = toFiniteNumber(
    pricing?.freeInputImageCount ?? pricing?.inputFreeCount ?? pricing?.freeInputImages,
  );
  if (freeCount == null || freeCount <= 0) return 0;
  return Math.floor(freeCount);
};

const getModelPriceLabel = (model: MediaModel): string | null => {
  if (model.mediaType !== 'image') return null;
  if (isTokenBillingModel(model)) {
    const estimatedCredits = getEstimatedRequestCredits(model);
    if (!estimatedCredits) return null;
    return `≈${formatEstimatedCredits(estimatedCredits)} ${i18nService.t('authCreditsUnit')}/${model.unitLabel || i18nService.t('mediaUnitPerTimes')}`;
  }
  if (isImageIoBillingModel(model)) {
    const outputTierCredits = getImageIoOutputTierCredits(getPricingConfig(model));
    if (outputTierCredits.length === 0) return null;
    const minCredits = Math.min(...outputTierCredits);
    const maxCredits = Math.max(...outputTierCredits);
    const creditRange = minCredits === maxCredits
      ? formatCreditAmount(minCredits)
      : `${formatCreditAmount(minCredits)}-${formatCreditAmount(maxCredits)}`;
    return `x${creditRange} ${i18nService.t('authCreditsUnit')}/${model.unitLabel || i18nService.t('mediaUnitPerOutputImage')}`;
  }
  const unitCredits = toFiniteNumber(model.unitCredits);
  if (!unitCredits || unitCredits <= 0) return null;
  return `x${formatCreditAmount(unitCredits)} ${i18nService.t('authCreditsUnit')}/${model.unitLabel || i18nService.t('mediaUnitPerPiece')}`;
};

const getModelDiscountLabel = (model: MediaModel): string | null => {
  return getClientEstimateConfig(model)?.discountLabel ?? null;
};

const normalizeModelDescription = (description?: string): string | undefined => {
  if (!description) return undefined;
  const normalized = description.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').trim();
  return normalized || undefined;
};

const getTokenPricingRows = (model: MediaModel): Array<{ label: string; creditsPerMillion: number }> => {
  const pricing = getPricingConfig(model);
  if (pricing?.billingUnit !== 'per_token' || !pricing.usagePricing) return [];
  const creditsPerUsd = getCreditsPerUsd(pricing);
  return TOKEN_PRICING_FIELDS
    .map(({ key, labelKey }) => {
      const usdPerMillion = toFiniteNumber(pricing.usagePricing?.[key]);
      if (!usdPerMillion || usdPerMillion <= 0) return null;
      return {
        label: i18nService.t(labelKey),
        creditsPerMillion: usdPerMillion * creditsPerUsd,
      };
    })
    .filter((row): row is { label: string; creditsPerMillion: number } => row !== null);
};

const getImageIoPricingRows = (model: MediaModel): Array<{ label: string; credits: number; unitLabel: string }> => {
  const pricing = getPricingConfig(model);
  if (pricing?.billingUnit !== 'per_image_io') return [];
  const rows: Array<{ label: string; credits: number; unitLabel: string }> = [];
  const inputCredits = pricingCredits(pricing.inputCredits, pricing.inputCostYuan);
  if (inputCredits != null && inputCredits > 0) {
    const freeInputImageCount = getFreeInputImageCount(pricing);
    rows.push({
      label: (() => {
        if (freeInputImageCount === 1) return i18nService.t('mediaInputImageFirstFree');
        if (freeInputImageCount > 1) return i18nService.t('mediaInputImageNFree', { count: freeInputImageCount });
        return i18nService.t('mediaInputImage');
      })(),
      credits: inputCredits,
      unitLabel: i18nService.t('mediaUnitPerInputImage'),
    });
  }

  const outputUnitLabel = model.unitLabel || pricing.unitLabel || i18nService.t('mediaUnitPerOutputImage');
  pricing.tiers?.forEach((tier) => {
    const credits = tierCredits(tier);
    if (credits <= 0) return;
    rows.push({
      label: formatOutputPixelTierLabel(tier),
      credits,
      unitLabel: outputUnitLabel,
    });
  });

  if (!pricing.tiers || pricing.tiers.length === 0) {
    const outputCredits = pricingCredits(pricing.outputCredits, pricing.outputCostYuan);
    if (outputCredits != null && outputCredits > 0) {
      rows.push({
        label: i18nService.t('mediaOutputImage'),
        credits: outputCredits,
        unitLabel: outputUnitLabel,
      });
    }
  }
  return rows;
};

const formatEstimateScope = (config: ClientEstimateConfig): string => {
  const isZh = i18nService.getLanguage() === 'zh';
  const parts: string[] = [];
  if (config.inputImageCount > 0) {
    parts.push(
      isZh
        ? `${config.inputImageCount} ${i18nService.t('mediaUnitPerInputImage')}`
        : `${config.inputImageCount} input image${config.inputImageCount === 1 ? '' : 's'}`
    );
  }
  if (config.outputImageCount > 0) {
    parts.push(
      isZh
        ? `${config.outputImageCount} ${i18nService.t('mediaUnitPerOutputImage')}`
        : `${config.outputImageCount} output image${config.outputImageCount === 1 ? '' : 's'}`
    );
  }
  return parts.length > 0
    ? i18nService.t('mediaEstimateByParts', { parts: parts.join(i18nService.t('mediaAndSeparator')) })
    : i18nService.t('mediaEstimateByDefault');
};

const getTokenBillingEstimateNotes = (model: MediaModel): string[] => {
  const clientEstimate = getClientEstimateConfig(model);
  if (!clientEstimate) {
    return [i18nService.t('mediaTokenBillingEstimateNote')];
  }

  const creditsUnit = i18nService.t('authCreditsUnit');
  const formula = clientEstimate.usageParts
    .map(part => `${formatCreditAmount(part.tokens)}×${formatCreditAmount(part.creditsPerMillion)}/1M`)
    .join(' + ');

  const isZh = i18nService.getLanguage() === 'zh';
  const usage = clientEstimate.usageParts
    .map(part => `${formatCreditAmount(part.tokens)} ${isZh ? part.zhLabel : part.enLabel}`)
    .join(isZh ? '、' : ', ');

  return [
    i18nService.t('mediaEstimateTitle', {
      scope: formatEstimateScope(clientEstimate),
      usage,
      formula,
      credits: formatEstimatedCredits(clientEstimate.credits),
      creditsUnit,
    }),
    i18nService.t('mediaEstimateActualDeductionNote'),
  ];
};

const resolveMediaModelIcon = (model: MediaModel): React.ReactNode => {
  const text = `${model.displayName} ${model.modelId}`;
  const hint = MEDIA_ICON_HINTS.find(({ pattern }) => pattern.test(text));
  return getProviderIcon(hint?.iconKey ?? ProviderName.Custom);
};

interface MediaModelPickerProps {
  draftKey: string;
  disabled?: boolean;
  /** Shows the picker as a row of the prompt's add menu, with the model list as its submenu. */
  menuItem?: PromptMenuItemControl;
}

const MediaModelPicker: React.FC<MediaModelPickerProps> = ({ draftKey, disabled, menuItem }) => {
  const dispatch = useDispatch<AppDispatch>();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = menuItem ? menuItem.open : uncontrolledOpen;
  const onMenuOpenChange = menuItem?.onOpenChange;
  const setIsOpen = useCallback((open: boolean) => {
    if (onMenuOpenChange) onMenuOpenChange(open);
    else setUncontrolledOpen(open);
  }, [onMenuOpenChange]);
  const [activeTab, setActiveTab] = useState<'image' | 'video'>('image');
  const [showWatermarkConfirm, setShowWatermarkConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [hoveredModel, setHoveredModel] = useState<MediaModel | null>(null);
  const [hoverCardStyle, setHoverCardStyle] = useState<React.CSSProperties>({});
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchRequestIdRef = useRef(0);

  const isLoggedIn = useSelector((state: RootState) => state.auth.isLoggedIn);
  const ownerAccountKey = useSelector((state: RootState) => state.auth.ownerAccountKey) || 'heyclaw-default';
  const accountGeneration = useSelector((state: RootState) => state.auth.accountGeneration) || 0;
  const effectiveLoggedIn = isLoggedIn;
  const canUseMediaGeneration = true;
  const mediaExposureRef = useRef<string>();
  const reportMedia = useCallback((stage: string, params: Record<string, string | number | boolean | undefined> = {}) => {
    const state = store.getState();
    void reportYdAnalyzer({ action: LogReporterAction.MediaLifecycle, schemaVersion: UsageAnalytics.SchemaVersion,
      ...getDraftAnalytics(state.agent.currentAgentId),
      ...(draftKey !== '__home__' ? getSessionUsageContext(draftKey) : {}),
      stage, entry: 'model_picker', mediaType: activeTab, accessAllowed: true,
      ...params });
  }, [draftKey, activeTab]);
  useEffect(() => {
    if (!isOpen) { mediaExposureRef.current = undefined; return; }
    const key = activeTab + ':allowed:true';
    if (mediaExposureRef.current === key) return;
    mediaExposureRef.current = key;
    reportMedia(UsageStage.View);
  }, [isOpen, activeTab, reportMedia]);
  const showsModelList = effectiveLoggedIn && canUseMediaGeneration;
  const desiredPanelWidth = showsModelList ? MEDIA_MODEL_LIST_PANEL_WIDTH : MEDIA_PROMPT_PANEL_WIDTH;
  const containerRef = useRef<HTMLDivElement>(null);
  const [panelPlacement, setPanelPlacement] = useState(() => ({
    alignEnd: false,
    width: desiredPanelWidth,
  }));

  const cachedMediaModels = useSelector((state: RootState) => state.cowork.mediaModels);
  const mediaModelsOwnerAccountKey = useSelector(
    (state: RootState) => state.cowork.mediaModelsOwnerAccountKey,
  );
  const mediaModels = ownerAccountKey === mediaModelsOwnerAccountKey
    ? cachedMediaModels
    : EMPTY_MEDIA_MODELS;
  const mediaModelsRef = useRef(mediaModels);
  mediaModelsRef.current = mediaModels;
  const selection = useSelector((state: RootState) => state.cowork.mediaSelection[draftKey]);

  const mediaWatermark = selection?.watermark ?? true;

  const updateMediaWatermark = useCallback((enabled: boolean) => {
    const nextSelection = {
      ...(selection ?? { mode: 'none' as const }),
      watermark: enabled,
    };
    dispatch(setMediaSelection({
      draftKey,
      selection: nextSelection,
    }));
    if (!ownerAccountKey || draftKey === '__home__') return;
    persistDraftMediaSelection(ownerAccountKey, draftKey, nextSelection);
  }, [dispatch, draftKey, ownerAccountKey, selection]);

  const handleToggleWatermark = useCallback(() => {
    if (mediaWatermark) {
      setShowWatermarkConfirm(true);
    } else {
      updateMediaWatermark(true);
    }
  }, [mediaWatermark, updateMediaWatermark]);

  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const isAccountScopeCurrent = useCallback((
    expectedOwnerAccountKey: string,
    expectedGeneration: number,
  ): boolean => {
    const currentAuthState = store.getState().auth;
    const currentOwnerAccountKey = currentAuthState.ownerAccountKey || 'heyclaw-default';
    const currentGeneration = currentAuthState.accountGeneration || 0;
    return (
      currentOwnerAccountKey === expectedOwnerAccountKey
      && currentGeneration === expectedGeneration
    );
  }, []);

  const fetchModels = useCallback(async () => {
    if (!ownerAccountKey) return;
    const requestOwnerAccountKey = ownerAccountKey;
    const requestGeneration = accountGeneration;
    const requestId = ++fetchRequestIdRef.current;
    const currentMediaModels = mediaModelsRef.current;
    const hasCachedModels = currentMediaModels.image.length > 0
      || currentMediaModels.video.length > 0;
    if (!hasCachedModels) {
      setIsLoading(true);
    }
    try {
      const result = await window.electron.media.getModels();
      if (
        fetchRequestIdRef.current !== requestId
        || !isAccountScopeCurrent(requestOwnerAccountKey, requestGeneration)
      ) return;
      if (!result.success) {
        logMediaModelPickerDiagnostic('warn', 'media models fetch failed', result.error);
      }
      const rawData = (result.models || {}) as any;
      const rawImages: MediaModel[] = Array.isArray(rawData)
        ? rawData.filter((m: any) => m.mediaType === 'image')
        : (Array.isArray(rawData.image) ? rawData.image : []);
      const rawVideos: MediaModel[] = Array.isArray(rawData)
        ? rawData.filter((m: any) => m.mediaType === 'video')
        : (Array.isArray(rawData.video) ? rawData.video : []);

      const imageModels = rawImages.map(normalizeMediaModel);
      const videoModels = rawVideos.map(normalizeMediaModel);
      dispatch(setMediaModels({
        image: imageModels,
        video: videoModels,
        ownerAccountKey: requestOwnerAccountKey,
      }));
      const currentSelection = selectionRef.current;
      const isSelectionValid = currentSelection && currentSelection.mode !== 'none'
        && (currentSelection.mode !== 'image' || imageModels.some(m => m.modelId === currentSelection.modelId))
        && (currentSelection.mode !== 'video' || videoModels.some(m => m.modelId === currentSelection.modelId))
        && (currentSelection.mode !== 'auto' || (
          imageModels.some(m => m.modelId === currentSelection.imageModelId)
          && videoModels.some(m => m.modelId === currentSelection.videoModelId)
        ));

      if (!isSelectionValid) {
        const rawSaved = await loadDraftMediaSelection(requestOwnerAccountKey, draftKey);
        if (
          fetchRequestIdRef.current !== requestId
          || !isAccountScopeCurrent(requestOwnerAccountKey, requestGeneration)
        ) return;
        const saved = normalizeSavedMediaSelection(rawSaved);
        const imageEntry = saved?.image;
        const videoEntry = saved?.video;
        const imageValid = imageEntry && imageModels.some(m => m.modelId === imageEntry.modelId);
        const videoValid = videoEntry && videoModels.some(m => m.modelId === videoEntry.modelId);

        // 如果用户未选择或已保存的模型已失效，则回退启用带有 isDefault 标记的默认推荐模型
        const defaultImageModel = !imageValid ? imageModels.find(m => m.isDefault) : undefined;
        const defaultVideoModel = !videoValid ? videoModels.find(m => m.isDefault) : undefined;

        const effectiveImage = imageValid ? imageEntry : (defaultImageModel ? { modelId: defaultImageModel.modelId, modelName: defaultImageModel.displayName } : undefined);
        const effectiveVideo = videoValid ? videoEntry : (defaultVideoModel ? { modelId: defaultVideoModel.modelId, modelName: defaultVideoModel.displayName } : undefined);
        const imageSource = imageValid ? MediaSelectionSource.User : (defaultImageModel ? MediaSelectionSource.Default : undefined);
        const videoSource = videoValid ? MediaSelectionSource.User : (defaultVideoModel ? MediaSelectionSource.Default : undefined);
        const watermark = typeof saved.watermark === 'boolean' ? saved.watermark : currentSelection?.watermark;

        if (effectiveImage && effectiveVideo) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'auto',
              modelId: effectiveImage.modelId,
              modelName: effectiveImage.modelName,
              imageModelId: effectiveImage.modelId,
              videoModelId: effectiveVideo.modelId,
              ...(imageSource ? { imageSource } : {}),
              ...(videoSource ? { videoSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
        } else if (effectiveImage) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'image',
              modelId: effectiveImage.modelId,
              modelName: effectiveImage.modelName,
              ...(imageSource ? { imageSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
        } else if (effectiveVideo) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'video',
              modelId: effectiveVideo.modelId,
              modelName: effectiveVideo.modelName,
              ...(videoSource ? { videoSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
          setActiveTab('video');
        }
      }
    } catch (err) {
      logMediaModelPickerDiagnostic('warn', 'failed to fetch models', err);
    } finally {
      if (
        fetchRequestIdRef.current === requestId
        && isAccountScopeCurrent(requestOwnerAccountKey, requestGeneration)
      ) {
        setIsLoading(false);
      }
    }
  }, [
    accountGeneration,
    dispatch,
    draftKey,
    isAccountScopeCurrent,
    ownerAccountKey,
  ]);

  useEffect(() => {
    fetchRequestIdRef.current += 1;
    setIsLoading(false);
  }, [accountGeneration, ownerAccountKey]);

  useEffect(() => {
    if (canUseMediaGeneration) {
      const currentMediaModels = mediaModelsRef.current;
      const hasCachedModels = (currentMediaModels.image && currentMediaModels.image.length > 0)
        || (currentMediaModels.video && currentMediaModels.video.length > 0);
      if (!hasCachedModels) {
        fetchModels();
      }
    }
  }, [canUseMediaGeneration, fetchModels]);

  // In the add menu, the prompt's badges name the chosen models; a remembered
  // image and video pair needs the model list for the second name.
  const inMenu = !!menuItem;
  const needsModelNames = inMenu
    && selection?.mode === 'auto'
    && mediaModels.image.length === 0
    && mediaModels.video.length === 0;
  useEffect(() => {
    if (needsModelNames && canUseMediaGeneration) void fetchModels();
  }, [canUseMediaGeneration, fetchModels, needsModelNames]);

  useLayoutEffect(() => {
    // A submenu's side is set by the add menu.
    if (!isOpen || inMenu) return;
    // The panel grows rightward from the trigger; flip it (or cap its width)
    // when a clipping ancestor such as a narrow chat pane cannot fit it.
    const updatePlacement = () => {
      const container = containerRef.current;
      if (!container) return;
      const placement = resolvePopoverPlacement(container, {
        preferredAlign: 'left',
        estimatedHeight: MEDIA_PANEL_ESTIMATED_HEIGHT,
        desiredWidth: desiredPanelWidth,
      });
      const next = {
        alignEnd: placement.alignSide === 'right',
        width: placement.maxWidth ?? desiredPanelWidth,
      };
      setPanelPlacement(current => (
        current.alignEnd === next.alignEnd && current.width === next.width ? current : next
      ));
    };
    updatePlacement();
    window.addEventListener('resize', updatePlacement);
    return () => window.removeEventListener('resize', updatePlacement);
  }, [inMenu, isOpen, desiredPanelWidth]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node) &&
          buttonRef.current && !buttonRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen, setIsOpen]);

  useEffect(() => {
    if (
      !ownerAccountKey
      || !canUseMediaGeneration
      || (selection && selection.mode !== 'none')
    ) {
      return;
    }

    let cancelled = false;
    const restoreOwnerAccountKey = ownerAccountKey;
    const restoreGeneration = accountGeneration;
    void (async () => {
      try {
        const rawSaved = await loadDraftMediaSelection(restoreOwnerAccountKey, draftKey);
        const saved = normalizeSavedMediaSelection(rawSaved);
        if (
          cancelled
          || !isAccountScopeCurrent(restoreOwnerAccountKey, restoreGeneration)
        ) {
          return;
        }
        const imageEntry = saved.image;
        const videoEntry = saved.video;

        const currentMediaModels = mediaModelsRef.current;
        const imageModels = currentMediaModels.image || [];
        const videoModels = currentMediaModels.video || [];

        const imageValid = imageEntry && (imageModels.length === 0 || imageModels.some(m => m.modelId === imageEntry.modelId));
        const videoValid = videoEntry && (videoModels.length === 0 || videoModels.some(m => m.modelId === videoEntry.modelId));

        const defaultImageModel = !imageValid && imageModels.length > 0 ? imageModels.find(m => m.isDefault) : undefined;
        const defaultVideoModel = !videoValid && videoModels.length > 0 ? videoModels.find(m => m.isDefault) : undefined;

        const effectiveImage = imageValid ? imageEntry : (defaultImageModel ? { modelId: defaultImageModel.modelId, modelName: defaultImageModel.displayName } : undefined);
        const effectiveVideo = videoValid ? videoEntry : (defaultVideoModel ? { modelId: defaultVideoModel.modelId, modelName: defaultVideoModel.displayName } : undefined);
        const imageSource = imageValid ? MediaSelectionSource.User : (defaultImageModel ? MediaSelectionSource.Default : undefined);
        const videoSource = videoValid ? MediaSelectionSource.User : (defaultVideoModel ? MediaSelectionSource.Default : undefined);
        const watermark = typeof saved.watermark === 'boolean' ? saved.watermark : undefined;

        if (effectiveImage && effectiveVideo) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'auto',
              modelId: effectiveImage.modelId,
              modelName: effectiveImage.modelName,
              imageModelId: effectiveImage.modelId,
              videoModelId: effectiveVideo.modelId,
              ...(imageSource ? { imageSource } : {}),
              ...(videoSource ? { videoSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
        } else if (effectiveImage) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'image',
              modelId: effectiveImage.modelId,
              modelName: effectiveImage.modelName,
              ...(imageSource ? { imageSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
        } else if (effectiveVideo) {
          dispatch(setMediaSelection({
            draftKey,
            selection: {
              mode: 'video',
              modelId: effectiveVideo.modelId,
              modelName: effectiveVideo.modelName,
              ...(videoSource ? { videoSource } : {}),
              ...(watermark !== undefined ? { watermark } : {}),
            },
          }));
          setActiveTab('video');
        }
      } catch (error) {
        logMediaModelPickerDiagnostic('warn', 'failed to restore saved media selection', error);
      }
    })();
    return () => { cancelled = true; };
  }, [
    accountGeneration,
    canUseMediaGeneration,
    dispatch,
    draftKey,
    isAccountScopeCurrent,
    ownerAccountKey,
    selection,
  ]);

  const handleSelect = async (mode: 'image' | 'video', model: MediaModel) => {
    reportMedia(UsageStage.Select, { mediaType: mode, modelId: catalogAnalyticsId(model.modelId) });
    if (!ownerAccountKey) return;
    const selectionOwnerAccountKey = ownerAccountKey;
    const selectionGeneration = accountGeneration;
    const selectionStoreKey = getMediaSelectionStoreKey(selectionOwnerAccountKey);
    const draftStoreKey = getDraftMediaSelectionStoreKey(selectionOwnerAccountKey, draftKey);
    let saved: SavedMediaSelection;
    try {
      saved = normalizeSavedMediaSelection(
        await loadDraftMediaSelection(selectionOwnerAccountKey, draftKey),
      );
    } catch (error) {
      logMediaModelPickerDiagnostic('warn', 'failed to load saved media selection', error);
      saved = {};
    }
    if (!isAccountScopeCurrent(selectionOwnerAccountKey, selectionGeneration)) return;
    const currentModelId = mode === 'image'
      ? canonicalizeMediaModelId(selection?.imageModelId ?? (selection?.mode === 'image' ? selection?.modelId : undefined))
      : canonicalizeMediaModelId(selection?.videoModelId ?? (selection?.mode === 'video' ? selection?.modelId : undefined));
    const isDeselect = model && currentModelId === model.modelId;

    if (isDeselect) {
      delete saved[mode];
    } else if (model) {
      saved[mode] = { modelId: model.modelId, modelName: model.displayName };
    }
    if (typeof selection?.watermark === 'boolean') {
      saved.watermark = selection.watermark;
    }
    try {
      if (draftKey === '__home__') {
        const { watermark: _watermark, ...accountSaved } = saved;
        await localStore.setItem(selectionStoreKey, accountSaved);
      } else {
        await localStore.setItem(draftStoreKey, saved);
      }
    } catch (error) {
      logMediaModelPickerDiagnostic('warn', 'failed to save media selection', error);
    }
    if (!isAccountScopeCurrent(selectionOwnerAccountKey, selectionGeneration)) return;

    const hasImage = !!saved.image;
    const hasVideo = !!saved.video;
    const nextWatermark = typeof selection?.watermark === 'boolean' ? selection.watermark : saved.watermark;
    const imageSource = hasImage
      ? (mode === 'image' ? MediaSelectionSource.User : selection?.imageSource)
      : undefined;
    const videoSource = hasVideo
      ? (mode === 'video' ? MediaSelectionSource.User : selection?.videoSource)
      : undefined;

    if (hasImage && hasVideo) {
      dispatch(setMediaSelection({
        draftKey,
        selection: {
          mode: 'auto',
          modelId: saved[mode]?.modelId,
          modelName: saved[mode]?.modelName,
          imageModelId: saved.image!.modelId,
          videoModelId: saved.video!.modelId,
          ...(imageSource ? { imageSource } : {}),
          ...(videoSource ? { videoSource } : {}),
          ...(nextWatermark !== undefined ? { watermark: nextWatermark } : {}),
        },
      }));
    } else if (hasImage) {
      dispatch(setMediaSelection({
        draftKey,
        selection: {
          mode: 'image',
          modelId: saved.image!.modelId,
          modelName: saved.image!.modelName,
          ...(imageSource ? { imageSource } : {}),
          ...(nextWatermark !== undefined ? { watermark: nextWatermark } : {}),
        },
      }));
    } else if (hasVideo) {
      dispatch(setMediaSelection({
        draftKey,
        selection: {
          mode: 'video',
          modelId: saved.video!.modelId,
          modelName: saved.video!.modelName,
          ...(videoSource ? { videoSource } : {}),
          ...(nextWatermark !== undefined ? { watermark: nextWatermark } : {}),
        },
      }));
    } else {
      dispatch(setMediaSelection({
        draftKey,
        selection: {
          mode: 'none',
          ...(nextWatermark !== undefined ? { watermark: nextWatermark } : {}),
        },
      }));
    }
  };

  const handleLogin = async () => {
    reportMedia(UsageStage.Login);
    setIsOpen(false);
    window.dispatchEvent(new CustomEvent('app:unauthorized'));
  };

  const handleSubscribe = async () => {
    reportMedia(UsageStage.Subscribe);
    setIsOpen(false);
    const { getPortalPricingUrl } = await import('../../services/endpoints');
    await window.electron.shell.openExternal(getPortalPricingUrl());
  };

  const handleModelHover = (model: MediaModel, event: React.MouseEvent<HTMLButtonElement>) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    const itemRect = event.currentTarget.getBoundingClientRect();
    hoverTimerRef.current = setTimeout(() => {
      const desc = normalizeModelDescription(model.description || model.capabilities || model.pricingDescription);
      const hasPricingDetails = Boolean(getModelPriceLabel(model)) || getTokenPricingRows(model).length > 0;
      if (!desc && !hasPricingDetails) {
        setHoveredModel(null);
        return;
      }
      const dropdownEl = dropdownRef.current;
      if (!dropdownEl) return;
      const dropdownRect = dropdownEl.getBoundingClientRect();
      const spaceRight = window.innerWidth - dropdownRect.right;
      const cardWidth = 280;
      const cardEstimatedHeight = 260;
      const margin = 8;

      // 垂直定位：优先与被悬浮模型行的顶部对齐，若下方空间不足则贴合视口边界向上微调，保证卡片并排跟随在模型旁且完整展示
      const maxTop = Math.max(margin, window.innerHeight - cardEstimatedHeight - margin);
      const top = Math.min(Math.max(margin, itemRect.top), maxTop);
      const left = spaceRight >= cardWidth + margin
        ? dropdownRect.right + margin
        : Math.max(margin, dropdownRect.left - cardWidth - margin);

      setHoverCardStyle({
        position: 'fixed',
        left,
        top,
        zIndex: 10001,
      });
      setHoveredModel(model);
    }, 200);
  };

  const handleModelHoverEnd = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredModel(null);
  };

  useEffect(() => {
    if (!isOpen) setHoveredModel(null);
  }, [isOpen]);

  useEffect(() => {
    return () => {
      fetchRequestIdRef.current += 1;
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const renderHoverCard = () => {
    if (!hoveredModel) return null;
    const desc = normalizeModelDescription(hoveredModel.description || hoveredModel.capabilities || hoveredModel.pricingDescription);
    const unitLabel = hoveredModel.unitLabel || (hoveredModel.mediaType === 'image' ? i18nService.t('mediaUnitPerPiece') : i18nService.t('mediaUnitPerItem'));
    const pricing = getPricingConfig(hoveredModel);
    const discountLabel = getModelDiscountLabel(hoveredModel);
    const tiers = pricing?.tiers;
    const billingUnit = pricing?.billingUnit;
    const tokenPricingRows = getTokenPricingRows(hoveredModel);
    const imageIoPricingRows = getImageIoPricingRows(hoveredModel);
    const tokenBillingEstimateNotes = getTokenBillingEstimateNotes(hoveredModel);

    const formatTierLabel = (tier: MediaPricingTierConfig) => {
      if (tier.label) return tier.label;
      if (tier.outputPixelsMin != null || tier.outputPixelsMax != null) return formatOutputPixelTierLabel(tier);
      const parts: string[] = [];
      if (tier.resolution) parts.push(tier.resolution);
      if (tier.duration) parts.push(`${tier.duration}${i18nService.t('mediaUnitSeconds')}`);
      if (tier.audio) parts.push(i18nService.t('mediaAudioWithSound'));
      if (tier.hasVideoInput === true) parts.push(i18nService.t('mediaHasVideoInput'));
      if (tier.hasVideoInput === false) parts.push(i18nService.t('mediaNoVideoInput'));
      return parts.join(' ') || '-';
    };

    const tierUnitSuffix = billingUnit === 'per_second' ? i18nService.t('mediaUnitPerSecond')
      : billingUnit === 'per_video' ? i18nService.t('mediaUnitPerVideo')
      : billingUnit === 'per_token' ? i18nService.t('mediaUnitPerMillionTokens')
      : unitLabel;

    const hasVideoInputTiers = tiers && tiers.some(t => t.hasVideoInput !== undefined);
    const tierRows = (() => {
      if (!tiers || tiers.length <= 1) return null;
      if (!hasVideoInputTiers) return null;
      const resolutions = [...new Set(tiers.map(t => t.resolution).filter(Boolean))] as string[];
      return resolutions.map(res => {
        const withVideo = tiers.find(t => t.resolution === res && t.hasVideoInput === true);
        const withoutVideo = tiers.find(t => t.resolution === res && t.hasVideoInput === false);
        return { resolution: res, withVideo, withoutVideo };
      });
    })();

    const card = (
      <div style={hoverCardStyle} className="w-[280px] rounded-xl border border-border bg-surface shadow-popover p-3 pointer-events-none">
        <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-foreground leading-5">
          <span className="min-w-0 truncate">{hoveredModel.displayName}</span>
          {discountLabel && (
            <span className="shrink-0 rounded bg-red-500/10 px-1 py-0.5 text-[9px] font-medium leading-3 text-red-500">
              {discountLabel}
            </span>
          )}
        </div>
        {desc && (
          <div className="mt-1 whitespace-pre-line text-[11px] text-secondary leading-4">
            {desc}
          </div>
        )}
        {imageIoPricingRows.length > 0 ? (
          <>
            <table className="mt-2 w-full text-[10px] text-secondary border-collapse">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left font-medium py-0.5 pr-2">{i18nService.t('mediaTierSpecLabel')}</th>
                  <th className="text-right font-medium py-0.5">{i18nService.t('authCreditsUnit')}</th>
                </tr>
              </thead>
              <tbody>
                {imageIoPricingRows.map((row) => (
                  <tr key={`${row.label}-${row.unitLabel}`}>
                    <td className="py-0.5 pr-2">{row.label}</td>
                    <td className="text-right py-0.5">
                      {formatCreditAmount(row.credits)}/{row.unitLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-1.5 text-[9px] leading-3 text-tertiary">
              {i18nService.t('mediaOutputTierBySizeNote')}
            </div>
          </>
        ) : tokenPricingRows.length > 0 ? (
          <>
            <table className="mt-2 w-full text-[10px] text-secondary border-collapse">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left font-medium py-0.5 pr-2">{i18nService.t('mediaTierSpecLabel')}</th>
                  <th className="text-right font-medium py-0.5">
                    {i18nService.t('authCreditsUnit')}/{i18nService.t('mediaMillionTokensUnit')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {tokenPricingRows.map((row) => (
                  <tr key={row.label}>
                    <td className="py-0.5 pr-2">{row.label}</td>
                    <td className="text-right py-0.5">{formatCreditAmount(row.creditsPerMillion)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-1.5 space-y-1 text-[9px] leading-3 text-tertiary">
              {tokenBillingEstimateNotes.map((note, index) => (
                <div key={index}>{note}</div>
              ))}
            </div>
          </>
        ) : tiers && tiers.length > 1 ? (
          tierRows ? (
            <table className="mt-2 w-full text-[10px] text-secondary border-collapse">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left font-medium py-0.5 pr-1"></th>
                  <th className="text-right font-medium py-0.5 px-1">{i18nService.t('mediaHasVideoInput')}</th>
                  <th className="text-right font-medium py-0.5">{i18nService.t('mediaNoVideoInput')}</th>
                </tr>
              </thead>
              <tbody>
                {tierRows.map((row) => (
                  <tr key={row.resolution}>
                    <td className="py-0.5 pr-1">{row.resolution}</td>
                    <td className="text-right py-0.5 px-1">{row.withVideo ? tierCredits(row.withVideo) : '-'}</td>
                    <td className="text-right py-0.5">{row.withoutVideo ? tierCredits(row.withoutVideo) : '-'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border/50">
                  <td colSpan={3} className="text-right pt-0.5 text-[9px] text-tertiary">
                    {i18nService.t('authCreditsUnit')}/{tierUnitSuffix}
                  </td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <table className="mt-2 w-full text-[10px] text-secondary border-collapse">
              <thead>
                <tr className="border-b border-border/50">
                  <th className="text-left font-medium py-0.5 pr-2">{i18nService.t('mediaTierSpecLabel')}</th>
                  <th className="text-right font-medium py-0.5">{i18nService.t('authCreditsUnit')}/{tierUnitSuffix}</th>
                </tr>
              </thead>
              <tbody>
                {tiers.map((tier, i) => (
                  <tr key={i}>
                    <td className="py-0.5 pr-2">{formatTierLabel(tier)}</td>
                    <td className="text-right py-0.5">{tierCredits(tier)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : hoveredModel.unitCredits != null && hoveredModel.unitCredits > 0 ? (
          <div className="mt-2 text-[11px] text-secondary">
            ({i18nService.t('modelCostMultiplierLabel')} {hoveredModel.unitCredits} {i18nService.t('authCreditsUnit')}/{unitLabel})
          </div>
        ) : null}
      </div>
    );
    return createPortal(card, document.body);
  };

  const currentModels = activeTab === 'image' ? mediaModels.image : mediaModels.video;

  const triggerIcon = (
    <MagicIcon className="h-5 w-5" />
  );

  const renderPromptPanel = (title: string, desc: string, btnLabel: string, onBtn: () => void, secondaryLabel?: string, onSecondary?: () => void) => (
    <div className="px-4 py-5">
      <div className="flex justify-center mb-3">
        <Lottie
          animationData={mediaGenAnimation}
          loop={false}
          autoplay={true}
          style={{ width: 80, height: 80 }}
          key={Date.now()}
        />
      </div>
      <div className="text-[13px] font-medium text-foreground text-center">{title}</div>
      <div className="text-[12px] text-secondary mt-1 text-center">{desc}</div>
      <button
        type="button"
        onClick={onBtn}
        className="mt-3 w-full rounded-lg bg-primary px-3 py-1.5 text-[12px] font-medium text-white hover:bg-primary/90 transition-colors"
      >
        {btnLabel}
      </button>
      {secondaryLabel && onSecondary && (
        <div
          onClick={onSecondary}
          className="mt-2 text-center text-[12px] text-secondary hover:text-foreground cursor-pointer transition-colors"
        >
          {secondaryLabel}
        </div>
      )}
    </div>
  );

  const renderDropdownContent = () => {
    if (!effectiveLoggedIn) {
      return renderPromptPanel(
        i18nService.t('mediaLoginTitle'),
        i18nService.t('mediaLoginDesc'),
        i18nService.t('mediaLoginBtn'),
        handleLogin,
        i18nService.t('mediaLearnMore'),
        handleSubscribe,
      );
    }

    if (!canUseMediaGeneration) {
      return renderPromptPanel(
        i18nService.t('mediaSubscribeTitle'),
        i18nService.t('mediaSubscribeDesc'),
        i18nService.t('mediaSubscribeBtn'),
        handleSubscribe,
      );
    }

  const handleTabSwitch = (tab: 'image' | 'video') => {
    setActiveTab(tab);
  };

    return (
      <>
        {/* Tabs */}
        <div className="border-b border-border/60 p-2">
          <div className="flex rounded-lg bg-surface-raised p-0.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'image'}
              onClick={() => handleTabSwitch('image')}
              className={`min-w-0 flex-1 rounded-md px-2 py-1.5 text-center text-[12px] font-medium leading-4 transition-colors ${
                activeTab === 'image'
                  ? 'bg-surface text-foreground shadow-sm'
                  : 'text-secondary hover:text-foreground'
              }`}
            >
              <span className="truncate">{i18nService.t('mediaImage')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'video'}
              onClick={() => handleTabSwitch('video')}
              className={`min-w-0 flex-1 rounded-md px-2 py-1.5 text-center text-[12px] font-medium leading-4 transition-colors ${
                activeTab === 'video'
                  ? 'bg-surface text-foreground shadow-sm'
                  : 'text-secondary hover:text-foreground'
              }`}
            >
              <span className="truncate">{i18nService.t('mediaVideo')}</span>
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-xs font-medium text-foreground">{i18nService.t('mediaWatermarkLabel')}</span>
          <CardToggle
            isOn={mediaWatermark}
            label={i18nService.t('mediaWatermarkLabel')}
            onToggle={handleToggleWatermark}
          />
        </div>
        {/* Model List: max-h-80 fits eight rows, so a typical list needs no scrollbar. */}
        <div className="max-h-80 overflow-y-auto px-1.5 py-1">
          {isLoading ? (
            <div className="px-2 py-3 text-center text-xs text-secondary">
              {i18nService.t('mediaLoadingModels')}
            </div>
          ) : currentModels.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-secondary">
              {i18nService.t('mediaNoModels')}
            </div>
          ) : (
            currentModels.map((model) => {
              const isSelected = activeTab === 'image'
                ? (canonicalizeMediaModelId(selection?.imageModelId) === model.modelId
                  || (selection?.mode === 'image' && canonicalizeMediaModelId(selection?.modelId) === model.modelId))
                : (canonicalizeMediaModelId(selection?.videoModelId) === model.modelId
                  || (selection?.mode === 'video' && canonicalizeMediaModelId(selection?.modelId) === model.modelId));
              const priceLabel = activeTab === 'image' ? getModelPriceLabel(model) : null;
              const discountLabel = activeTab === 'image' ? getModelDiscountLabel(model) : null;
              // Name and discount tag take the remaining width; the price sits in
              // a right-aligned column next to a fixed check slot.
              return (
                <button
                  key={model.modelId}
                  type="button"
                  onClick={() => handleSelect(activeTab, model)}
                  onMouseEnter={(e) => handleModelHover(model, e)}
                  onMouseLeave={handleModelHoverEnd}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-foreground transition-colors ${
                    isSelected ? 'bg-surface-raised' : 'hover:bg-surface-raised'
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center [&_svg]:h-[18px] [&_svg]:w-[18px]">
                    {resolveMediaModelIcon(model)}
                  </span>
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className={`min-w-0 truncate text-[13px] leading-5 ${isSelected ? 'font-medium' : 'font-normal'}`}>
                      {model.displayName}
                    </span>
                    {discountLabel && (
                      <span className="shrink-0 rounded bg-red-500/10 px-1 py-0.5 text-[10px] font-medium leading-3 text-red-500">
                        {discountLabel}
                      </span>
                    )}
                  </span>
                  {priceLabel && (
                    <span className="shrink-0 whitespace-nowrap text-[11px] leading-4 text-secondary tabular-nums">
                      {priceLabel}
                    </span>
                  )}
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {isSelected && <CheckIcon className="h-4 w-4 text-primary" strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </>
    );
  };

  if (menuItem) {
    const openSubmenu = () => { if (!disabled) setIsOpen(true); };
    // No positioned wrapper: the model list hangs off the add menu itself.
    return (
      <>
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          onClick={openSubmenu}
          onMouseEnter={openSubmenu}
          onFocus={openSubmenu}
          className={`${PROMPT_MENU_ROW_CLASS} ${isOpen ? 'bg-surface-raised' : 'hover:bg-surface-raised'}`}
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={isOpen}
        >
          <MagicIcon className="h-5 w-5 shrink-0 text-secondary" />
          <span className="min-w-0 flex-1 truncate">{i18nService.t('mediaGenerationMenuItem')}</span>
          <ChevronRightIcon className="h-4 w-4 shrink-0 text-secondary" />
        </button>
        {isOpen && (
          <div
            ref={dropdownRef}
            style={{ width: desiredPanelWidth }}
            className={`${PROMPT_SUBMENU_POSITION_CLASS[menuItem.side]} z-[60] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-popover`}
            role="menu"
          >
            {renderDropdownContent()}
          </div>
        )}
        {renderHoverCard()}
      </>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className={`flex h-[34px] w-[34px] items-center justify-center rounded-lg transition-colors ${
          selection && selection.mode !== 'none'
            ? 'text-foreground hover:bg-surface-raised'
            : 'text-secondary hover:bg-surface-raised hover:text-foreground/80'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        {triggerIcon}
      </button>

      {isOpen && (
        <div
          ref={dropdownRef}
          style={{ width: panelPlacement.width }}
          className={`absolute bottom-full ${panelPlacement.alignEnd ? 'right-0' : 'left-0'} z-50 mb-1 rounded-xl border border-border bg-surface shadow-popover overflow-hidden`}
        >
          {renderDropdownContent()}
        </div>
      )}
      {renderHoverCard()}
      {showWatermarkConfirm && (
        <Modal
          onClose={() => setShowWatermarkConfirm(false)}
          className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-xl"
        >
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              {i18nService.t('mediaWatermarkConfirmTitle')}
            </h3>
            <p className="text-xs leading-5 text-secondary">
              {i18nService.t('mediaWatermarkConfirmDesc')}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowWatermarkConfirm(false)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-raised"
              >
                {i18nService.t('mediaWatermarkConfirmCancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  updateMediaWatermark(false);
                  setShowWatermarkConfirm(false);
                }}
                className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
              >
                {i18nService.t('mediaWatermarkConfirmOk')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default MediaModelPicker;
