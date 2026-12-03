import type { UTCTimestamp } from 'lightweight-charts';

export type NormalizedSeriesResult<T extends { time: UTCTimestamp }> = {
  points: T[];
  duplicateCount: number;
  rejectedCount: number;
};

/**
 * Normalize an epoch-ms number, epoch-seconds number, or ISO timestamp string
 * into an integer UTC Unix timestamp in seconds (lightweight-charts UTCTimestamp).
 * Returns null for invalid, NaN, or non-positive inputs.
 */
export function toUtcTimestamp(input: number | string | null | undefined): UTCTimestamp | null {
  if (input === null || input === undefined) return null;
  let ms: number;
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    ms = input > 1e11 ? input : input * 1000;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && asNum > 0) {
      ms = asNum > 1e11 ? asNum : asNum * 1000;
    } else {
      ms = Date.parse(trimmed);
    }
  } else {
    return null;
  }

  if (!Number.isFinite(ms) || ms <= 0) return null;
  const sec = Math.floor(ms / 1000);
  if (sec <= 0) return null;
  return sec as UTCTimestamp;
}

/**
 * Validate, sort ascending by UTC time, and deduplicate timestamps using
 * an explicit last-write-wins policy. Never fabricates missing intervals.
 */
export function normalizeSortedUniqueSeries<T extends { time: UTCTimestamp }>(
  rawPoints: T[],
  isValid: (pt: T) => boolean
): NormalizedSeriesResult<T> {
  let rejectedCount = 0;
  const valid: T[] = [];

  for (const pt of rawPoints) {
    if (!Number.isFinite(pt.time) || pt.time <= 0 || !isValid(pt)) {
      rejectedCount += 1;
      continue;
    }
    valid.push(pt);
  }

  valid.sort((a, b) => a.time - b.time);

  let duplicateCount = 0;
  const deduped: T[] = [];
  for (const pt of valid) {
    const last = deduped[deduped.length - 1];
    if (last && last.time === pt.time) {
      // Explicit policy: last-write-wins for identical UTC second timestamps
      deduped[deduped.length - 1] = pt;
      duplicateCount += 1;
    } else {
      deduped.push(pt);
    }
  }

  return {
    points: deduped,
    duplicateCount,
    rejectedCount,
  };
}

/**
 * Format a UTC timestamp (seconds) for display in the user's local/configured timezone.
 */
export function formatDisplayTime(
  utcSeconds: number,
  timeZone?: string
): string {
  if (!Number.isFinite(utcSeconds) || utcSeconds <= 0) return '--';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(new Date(utcSeconds * 1000));
  } catch {
    return new Date(utcSeconds * 1000).toISOString().slice(0, 16).replace('T', ' ') + 'Z';
  }
}
