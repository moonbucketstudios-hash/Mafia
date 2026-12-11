// The rolling 24 h ledger (docs/plays/README.md §11): hourly buckets of counters such as tips spawned, cash
// minted by plays and heat relief, so a daily or hourly cap can ask "how many in the last N hours".
// state.day = { b: [[hourIndex, { key: n, … }], …] }: at most DAY_BUCKETS buckets, oldest first, pruned in housekeeping.
const HOUR = 3_600_000;
export const DAY_BUCKETS = 24;
const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;

const hourOf = (now) => Math.floor(now / HOUR);
/** A bucket's own counter for `key` (0 when none): never a name the bucket inherits, like 'constructor'. */
const count = (counts, key) => (Object.hasOwn(counts, key) && Number.isFinite(counts[key]) ? counts[key] : 0);

/** A clean ledger from whatever was saved (bad buckets and counters are dropped). */
export function normalizeDay(d) {
  const list = d && typeof d === 'object' && Array.isArray(d.b) ? d.b : [];
  const b = [];
  for (const entry of list) {
    if (!Array.isArray(entry) || !Number.isSafeInteger(entry[0]) || !entry[1] || typeof entry[1] !== 'object') continue;
    const counts = {};
    for (const [k, n] of Object.entries(entry[1])) if (KEY_RE.test(k) && Number.isFinite(n)) counts[k] = n;
    b.push([entry[0], counts]);
  }
  b.sort((x, y) => x[0] - y[0]);
  return { b: b.slice(-DAY_BUCKETS) };
}

/** Drops buckets older than 24 hours (and keeps at most DAY_BUCKETS). Mutates s. */
export function dayPrune(s, now) {
  const h = hourOf(now);
  s.day.b = s.day.b.filter(([i]) => i > h - DAY_BUCKETS).slice(-DAY_BUCKETS);
}

/** Adds n (default 1) to this hour's `key` counter. Returns the new rolling 24 h total. Mutates s. */
export function dayAdd(s, now, key, n = 1) {
  if (!KEY_RE.test(String(key)) || !Number.isFinite(n)) throw new Error(`dayAdd: bad counter ${key}=${n}`);
  const h = hourOf(now);
  let bucket = s.day.b.find(([i]) => i === h);
  if (!bucket) {
    bucket = [h, {}];
    s.day.b.push(bucket);
    s.day.b.sort((x, y) => x[0] - y[0]);
  }
  bucket[1][key] = count(bucket[1], key) + n;
  dayPrune(s, now);
  return dayTotal(s, now, key);
}

/**
 * The `key` total over the last `windowHours` hours, this hour included (24 by default; 1 = this hour only). Buckets
 * stamped later than now (a clock that went back) still count, so a cap cannot be dodged that way.
 */
export function dayTotal(s, now, key, windowHours = DAY_BUCKETS) {
  const from = hourOf(now) - Math.max(1, Math.floor(windowHours));
  let sum = 0;
  for (const [i, counts] of s.day?.b || []) if (i > from) sum += count(counts, key);
  return sum;
}
