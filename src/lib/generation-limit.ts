/**
 * Nothing a campaign generates may take longer than this (owner,
 * 2026-10-15): a take, cut-out, hook clip or 1200×628 version still
 * unanswered after 10 minutes is cancelled at fal and marked failed.
 */
export const GENERATION_LIMIT_MS = 10 * 60 * 1000;

export const overdueReason = (what: string) =>
	`No ${what} after ${GENERATION_LIMIT_MS / 60000} minutes, so it was cancelled. Nothing may take longer than that; make it again.`;
