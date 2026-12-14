/*
 * Size limits for a plan (ADR-0003 punt 6, B-19): a warning from 5 MB, a hard limit of 10 MB.
 *
 * Interpretation (see the build plan of #4, to be confirmed by a human):
 * - "MB" is decimal (1 MB = 1 000 000 bytes).
 * - The autosave measures the UTF-8 bytes of the whole .binnenzak file as it is written
 *   (spec docs/specs/bestandsformaat.md §6). Adding an image checks the plan JSON plus the image,
 *   which is a few hundred bytes smaller than the file (the envelope).
 * - The hard limit blocks *adding* images. An existing plan above it is still opened (with a
 *   warning): refusing to open it would be data loss.
 */

export const PLAN_WARN_BYTES = 5_000_000
export const PLAN_MAX_BYTES = 10_000_000

export type PlanSizeLevel = 'ok' | 'warn' | 'over'

/**
 * Number of UTF-8 bytes of `text`, without allocating an encoded copy: the autosave measures
 * plans of several MB every few seconds. Matches TextEncoder, also for lone surrogates (U+FFFD).
 */
export function planBytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

/** Bytes that `value` adds to the plan once it is serialized as JSON. */
export const jsonBytes = (value: unknown): number => planBytes(JSON.stringify(value) ?? '')

export const planSizeLevel = (bytes: number): PlanSizeLevel =>
  bytes > PLAN_MAX_BYTES ? 'over' : bytes >= PLAN_WARN_BYTES ? 'warn' : 'ok'

/** Whether `addedBytes` still fit in a plan that is `currentBytes` large now. */
export const fitsInPlan = (currentBytes: number, addedBytes: number): boolean => currentBytes + addedBytes <= PLAN_MAX_BYTES
