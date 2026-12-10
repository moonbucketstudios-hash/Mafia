// The phone's native building blocks (docs/PHONE.md, "Inside an app"): inset grouped lists of rows, pill buttons, a
// segmented control, small cards and the sheet a row opens. Every app is drawn from these, so the phone reads as one
// system: one level of grouping, hairline separators, Inter for content, red only on the primary action.
// Builders return HTML strings; text that is not already markup goes through esc().
import { esc, cls } from '../util.js';
import { icon, openModal } from '../ui.js';
import { morph } from '../morph.js';
import { subscribe } from '../store.js';

/** A glyph in a small rounded square, leading a row. tone: '' (bone) | 'ember' | 'cash' | 'dim' | 'hot'. */
export const glyph = (name, tone = '') => `<span class="${cls('pglyph', tone && `pglyph--${tone}`)}" aria-hidden="true">${icon(name)}</span>`;

/** A round face leading a row (a portrait's markup). */
export const face = (html, extra = '') => `<span class="${cls('pface', extra)}">${html}</span>`;

const CHEVRON = '<svg class="prow__chev" viewBox="0 0 8 14" aria-hidden="true"><path d="M1.5 1.5 7 7l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const chevron = () => CHEVRON;

const dataAttrs = (data = {}) => Object.entries(data)
  .filter(([, v]) => v !== undefined && v !== null && v !== false)
  .map(([k, v]) => ` data-${k}="${esc(String(v))}"`).join('');

/**
 * A pill button. tone: 'primary' (red: the action this row exists for) | 'ghost' | 'quiet' | 'danger'.
 * `label` is markup (a price can sit in an <em>). With `href` it is a link; otherwise a <button> with data-act.
 * `cost` adds data-cost, so live.js greys it out while you are short; `block` keeps it disabled for another reason.
 * `stretch` lets the pill's hit area cover its whole row (one tab stop per row).
 */
export function pill(label, { act = '', href = '', tone = 'primary', ic = '', data = {}, cost, block = false, disabled = false, aria = '', title = '', key = '', extra = '', stretch = false } = {}) {
  const c = cls('pbtn', `pbtn--${tone}`, stretch && 'pbtn--stretch', extra);
  const a = `${aria ? ` aria-label="${esc(aria)}"` : ''}${title ? ` title="${esc(title)}"` : ''}${key ? ` data-key="${esc(key)}"` : ''}`;
  const inner = `${ic ? icon(ic) : ''}<span class="pbtn__t">${label}</span>`;
  if (href) return `<a class="${c}" href="${href}"${a}>${inner}</a>`;
  const off = disabled || block;
  return `<button class="${c}" type="button"${act ? ` data-act="${act}"` : ''}${dataAttrs(data)}${cost !== undefined && !disabled ? ` data-cost="${cost}"` : ''}${block ? ' data-block="1"' : ''}${off ? ' disabled' : ''}${a}>${inner}</button>`;
}

/**
 * One row of a list. The main part (lead, title, sub, a second dimmer line sub2, value) is a link (`href`), a button
 * (`act`, `data`) or plain;
 * `trail` sits beside it, outside, so a pill there is never nested in another control.
 */
export function row({ key, lead = '', title = '', sub = '', sub2 = '', value = '', trail = '', href = '', act = '', data = {}, chev, aria = '', extra = '', dim = false }) {
  const showChev = chev ?? !!(href || act);
  const body = `${lead}<span class="prow__text"><span class="prow__title">${title}</span>${sub ? `<span class="prow__sub">${sub}</span>` : ''}${sub2 ? `<span class="prow__sub prow__sub--2">${sub2}</span>` : ''}</span>${value ? `<span class="prow__value">${value}</span>` : ''}${showChev ? CHEVRON : ''}`;
  const a = aria ? ` aria-label="${esc(aria)}"` : '';
  const main = href ? `<a class="prow__main" href="${href}"${a}>${body}</a>`
    : act ? `<button class="prow__main" type="button" data-act="${act}"${dataAttrs(data)}${a}>${body}</button>`
    : `<div class="prow__main"${a}>${body}</div>`;
  return `<li class="${cls('prow', lead && 'has-lead', dim && 'is-dim', extra)}"${key ? ` data-key="${esc(key)}"` : ''}>${main}${trail ? `<div class="prow__trail">${trail}</div>` : ''}</li>`;
}

/** An inset group of rows with an optional heading (sentence case), a right-hand slot and a footnote. */
export function group(rows, { head = '', right = '', foot = '', key = '', extra = '', label = '' } = {}) {
  const items = Array.isArray(rows) ? rows.join('') : rows;
  if (!items) return '';
  const top = head || right ? `<header class="pgroup__head">${head ? `<h2>${head}</h2>` : ''}${right ? `<div class="pgroup__right">${right}</div>` : ''}</header>` : '';
  return `<section class="${cls('pgroup', extra)}"${key ? ` data-key="${esc(key)}"` : ''}${label ? ` aria-label="${esc(label)}"` : ''}>${top}<ul class="plist">${items}</ul>${foot ? `<p class="pgroup__foot">${foot}</p>` : ''}</section>`;
}

/** A small card (one level: no boxes inside it). */
export const card = (html, { extra = '', key = '', label = '' } = {}) =>
  `<section class="${cls('pcard', extra)}"${key ? ` data-key="${esc(key)}"` : ''}${label ? ` aria-label="${esc(label)}"` : ''}>${html}</section>`;

/** A notice: glyph, a bold line, one more line, an optional action (jail, laying low, a full house…). */
export const notice = ({ ic, tone = '', title, text = '', action = '', key = '' }) =>
  `<div class="${cls('pnote', tone && `pnote--${tone}`)}"${key ? ` data-key="${esc(key)}"` : ''}>${glyph(ic, tone === 'bad' ? 'ember' : '')}<div class="pnote__text"><b>${title}</b>${text ? `<span>${text}</span>` : ''}</div>${action ? `<div class="pnote__act">${action}</div>` : ''}</div>`;

/**
 * A segmented control (links): `items` = [{ href, label, active, locked, key, aria }]. The active segment is a raised
 * neutral thumb; a locked one is dimmed with a padlock.
 */
export function segmented(items, { label = '', key = '', focus = '' } = {}) {
  const segs = items.map((it) => `<a class="${cls('seg__i', it.active && 'is-active', it.locked && 'is-locked')}" href="${it.href}"${it.key ? ` data-key="${esc(it.key)}"` : ''}${it.active ? ' aria-current="page"' : ''}${it.aria ? ` aria-label="${esc(it.aria)}"` : ''}>${it.locked ? icon('padlock') : ''}<span>${it.label}</span></a>`).join('');
  return `<nav class="seg" style="--n:${items.length}"${label ? ` aria-label="${esc(label)}"` : ''}${key ? ` data-key="${esc(key)}"` : ''}${focus ? ` data-focus="${esc(focus)}"` : ''}>${segs}</nav>`;
}

/** A thin bar (0..1) for a row: loyalty, progress. */
export const minibar = (p, { tone = '', label = '' } = {}) => {
  const v = Math.max(0, Math.min(1, Number(p) || 0));
  return `<span class="${cls('pbar', tone && `pbar--${tone}`)}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}"${label ? ` aria-label="${esc(label)}"` : ''}><i style="width:${(v * 100).toFixed(1)}%"></i></span>`;
};

/** Level pips (equipment, fronts). */
export const pips = (level, max) => `<span class="ppips" title="Level ${level} of ${max}" aria-label="Level ${level} of ${max}">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</span>`;

/**
 * Where a sheet or an alert opened from inside the phone appears: in the handset's screen on a desk (so it rises from
 * the bottom of the phone), page-level on a phone (where the phone is the page).
 */
export function phoneHost(el) {
  const screen = el?.closest?.('.device__screen') || null;
  return screen && window.matchMedia('(min-width: 760px)').matches ? screen : null;
}

/** A native-style bottom sheet with a grabber. Returns the openModal controller. */
export function sheet({ html, label, from = null, extra = '', focus } = {}) {
  return openModal({ kind: 'sheet', label, html, extra: cls('modal--phone', extra), host: phoneHost(from), focus });
}

/**
 * A sheet that follows the game: `draw()` returns its markup and is called again on every state change (morphed in
 * place, so focus and countdowns survive); when it returns null (the person was fired, the candidate hired) the sheet
 * closes itself.
 */
export function liveSheet({ draw, label, from = null, extra = '', focus } = {}) {
  const first = draw();
  if (first == null) return null;
  const m = sheet({ html: `<div class="psheet" data-sheet>${first}</div>`, label, from, extra, focus });
  const host = m.panel.querySelector('[data-sheet]');
  const unsub = subscribe(() => {
    if (!m.open) return;
    const html = draw();
    if (html == null) m.close();
    else morph(host, html);
  });
  m.closed.then(unsub);
  return m;
}

/** A row of small figures (a number over a label), on one card: the Crew's beds and payday, the Fronts' wash. */
export const stats = (items, { key = '', extra = '' } = {}) =>
  `<div class="${cls('pstats', extra)}"${key ? ` data-key="${esc(key)}"` : ''} style="--n:${items.length}">${items.map((it) => `<div class="pstat${it.tone ? ` pstat--${it.tone}` : ''}"><b${it.live ? ` data-live="${it.live}"` : ''}>${it.value}</b><span>${it.label}</span></div>`).join('')}</div>`;
