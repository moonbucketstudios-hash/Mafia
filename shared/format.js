// Number/time formatting shared by server log lines and the browser UI.
const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** 1234 → "1,234", 1234567 → "1.23M", 1e40 → "1.00e40". Negative values keep their sign. */
export function formatMoney(n, { sign = false, compactFrom = 100_000 } = {}) {
  if (!Number.isFinite(n)) return '$—';
  const neg = n < 0;
  const a = Math.abs(n);
  let body;
  if (a < compactFrom) body = Math.round(a).toLocaleString('en-US');
  else {
    const tier = Math.floor(Math.log10(a) / 3);
    if (tier >= SUFFIXES.length) body = a.toExponential(2).replace('+', '');
    else {
      const v = a / 10 ** (tier * 3);
      body = (v >= 100 ? v.toFixed(1) : v.toFixed(2)) + SUFFIXES[tier];
    }
  }
  return (neg ? '-' : sign ? '+' : '') + '$' + body;
}

export function formatNumber(n) {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) < 100_000) return Math.round(n).toLocaleString('en-US');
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
