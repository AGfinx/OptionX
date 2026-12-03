export function formatUsd(value: number, compact = false): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (compact && abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (compact && abs >= 10_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedUsd(value: number, compact = false): string {
  if (value > 0) return `+${formatUsd(value, compact)}`;
  return formatUsd(value, compact);
}

export function formatPct(value: number, decimals = 2): string {
  return `${(value * 100).toFixed(decimals)}%`;
}

export function formatSignedPct(value: number, decimals = 2): string {
  const pct = (value * 100).toFixed(decimals);
  return value > 0 ? `+${pct}%` : `${pct}%`;
}

export function formatVolPts(value: number, decimals = 2): string {
  return `${(value * 100).toFixed(decimals)}v`;
}

export function formatSignedVolPts(value: number, decimals = 2): string {
  const v = (value * 100).toFixed(decimals);
  return value > 0 ? `+${v}v` : `${v}v`;
}

export function formatTimestampTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().slice(11, 19) + 'Z';
}

export function formatNumber(value: number, decimals = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatLatencyMs(ms: number): string {
  return `${ms.toFixed(2)} ms`;
}

export function formatLatencyUs(us: number): string {
  return `${Math.round(us)} us`;
}
