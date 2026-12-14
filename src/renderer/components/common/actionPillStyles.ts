import { MANAGEMENT_BODY_TEXT, MANAGEMENT_META_TEXT } from './managementTypography';

// One capsule per card, its label carrying the state (Install / Use / Upgrade).
// A grid where every card shouts a filled primary button reads as a wall of ads
// and stops being browsable, so the capsule stays quiet at rest and only fills
// in under the cursor.
export const CARD_ACTION_PILL_CLASS =
  'inline-flex h-[26px] flex-shrink-0 items-center gap-1 rounded-lg border border-[var(--hc-border-control)] bg-surface px-3 '
  + `${MANAGEMENT_META_TEXT} font-medium text-foreground/80 transition-colors hover:border-[var(--hc-border-control-hover)] hover:bg-surface-raised hover:text-foreground `
  + 'disabled:cursor-not-allowed disabled:opacity-50';

/** Same capsule, sized for a detail header where it is the one loud action. */
export const DETAIL_ACTION_PILL_CLASS =
  'inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg bg-[var(--hc-accent)] px-4 '
  + `${MANAGEMENT_BODY_TEXT} font-semibold text-white transition-colors hover:bg-[var(--hc-accent-hover)] `
  + 'disabled:cursor-not-allowed disabled:opacity-50';

// Secondary capsules for the slot while its primary action is running (e.g.
// Cancel during a sign-in): same footprint, so nothing shifts, but no accent.
export const CARD_SECONDARY_PILL_CLASS =
  'inline-flex h-[26px] flex-shrink-0 items-center gap-1 rounded-lg border border-[var(--hc-border-control)] bg-surface px-3 '
  + `${MANAGEMENT_META_TEXT} font-medium text-secondary transition-colors hover:text-foreground hover:bg-surface-raised`;

export const DETAIL_SECONDARY_PILL_CLASS =
  'inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg border border-[var(--hc-border-control)] bg-surface px-4 '
  + `${MANAGEMENT_BODY_TEXT} font-medium text-secondary transition-colors hover:text-foreground hover:bg-surface-raised`;
