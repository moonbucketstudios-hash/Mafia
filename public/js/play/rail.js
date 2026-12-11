// "Right now" (PLAN §4.8): a scroll-snap strip under On the clock on Operations and the Hideout, for what wants your
// hands this minute (a round ready to work, a street tip with a burning fuse, a call to make from County). Cards come
// from the play kinds (kinds/index.js railCards); with none, nothing is drawn at all.
import { esc, cls } from '../util.js';
import { icon } from '../ui.js';
import { serverNow } from '../store.js';
import { railCards } from './kinds/index.js';

/**
 * A burning fuse ring around `inner` (a medal, an icon): live.js burns it down from `start` to `end` (server ms) with
 * data-fuse; the last 10 s flicker (.is-low), and an empty one is .is-out. `size` in px. `now` is on the server's
 * clock, as live.js burns it, so a device whose clock is off still draws the ring at the fill it keeps.
 */
export function fuseRing(start, end, inner = '', { size = 56, extra = '', now = serverNow() } = {}) {
  const left = end > start ? Math.max(0, Math.min(1, (end - now) / (end - start))) : 0;
  return `<span class="${cls('fuse', extra)}" data-fuse="${Math.round(start)}:${Math.round(end)}" style="--fuse:${left.toFixed(4)};--fuse-s:${size}px">${inner}</span>`;
}

/** The rail, or '' when no kind has a card. A single card spans the whole width; ready cards glow ember. */
export function nowRail(v, now) {
  const cards = railCards(v, now);
  if (!cards.length) return '';
  return `<section class="${cls('nowrail', cards.length === 1 && 'nowrail--one')}" data-key="nowrail" aria-label="Right now">
    <h3 class="nowrail__head">${icon('stopwatch')}<span>Right now</span></h3>
    <div class="nowrail__strip">${cards.map((c) => `<div class="${cls('nowcard', c.ready && 'is-ready')}" data-key="now-${esc(c.key)}">${c.html}</div>`).join('')}</div>
  </section>`;
}
