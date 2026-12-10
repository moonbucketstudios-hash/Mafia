// Number/time formatting shared by server log lines and the browser UI.
const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Compact body for a ≥ 1: "1.23M", "999.9K", "1.00e40". Rounding never shows 1000 of a tier ("1000.0K" → "1.00M"). */
function compact(a) {
  let tier = Math.max(0, Math.floor(Math.log10(a) / 3));
  while (tier < SUFFIXES.length) {
    const v = a / 10 ** (tier * 3);
    const s = v >= 100 ? v.toFixed(1) : v.toFixed(2);
    if (Number(s) < 1000) return s + SUFFIXES[tier];
    tier += 1; // rounded up into the next tier (999.96K → 1000.0K): format it there instead
  }
  return a.toExponential(2).replace('+', '');
}

/**
 * 1234 → "1,234", 1234567 → "1.23M", 999999 → "1.00M", 1e40 → "1.00e40". Negative values keep their sign; an
 * amount that rounds to zero is shown unsigned ("$0", never "-$0").
 */
export function formatMoney(n, { sign = false, compactFrom = 100_000 } = {}) {
  if (!Number.isFinite(n)) return '$—';
  const a = Math.abs(n);
  const body = a < compactFrom ? Math.round(a).toLocaleString('en-US') : compact(a);
  const zero = /^0(\.0+)?$/.test(body);
  return (zero ? '' : n < 0 ? '-' : sign ? '+' : '') + '$' + body;
}

export function formatNumber(n) {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) < 100_000) return (Math.round(n) || 0).toLocaleString('en-US'); // `|| 0`: never "-0"
  return formatMoney(n).replace('$', '');
}

/** 75 → "1m 15s", 3700 → "1h 1m", 90000 → "1d 1h". Seconds in. */
export function formatDuration(sec) {
  sec = Math.max(0, Math.ceil(sec));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60), mm = m % 60;
  if (h < 24) return mm ? `${h}h ${mm}m` : `${h}h`;
  const d = Math.floor(h / 24), hh = h % 24;
  return hh ? `${d}d ${hh}h` : `${d}d`;
}

export function formatPercent(p, digits = 0) {
  return `${(p * 100).toFixed(digits)}%`;
}

/** "3 minutes ago" style, for The Wire and logs. */
export function timeAgo(ts, now) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Ends a sentence after a name without doubling its period: "a new Construction Co." keeps one dot. */
export function endSentence(text) {
  const t = String(text);
  return /[.!?]$/.test(t) ? t : `${t}.`;
}
