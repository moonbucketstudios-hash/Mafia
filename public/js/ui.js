// Reusable UI building blocks: icons, medallions, portraits, money, bars, chips, toasts, modals / bottom sheets,
// confirm dialogs. Builders return HTML strings; every dynamic text goes through esc().
import { formatMoney, formatPercent } from '/shared/format.js';
import { heatLevel } from '/shared/formulas.js';
import { portraitSVG, npcPortraitSVG, NPC_PORTRAIT_IDS } from './portraits.js';
import { esc, cls, prefersReducedMotion } from './util.js';
import { SPRITE } from './sprite.js';

// ───────────────────────────── icons & medallions ─────────────────────────────
// SPRITE carries a content hash (sprite.js, written by npm run build:icons), so a new icon never meets an old cached sprite.
export { SPRITE };

/** game-icons.net sprite icon (see /assets/icons.json for names). */
export const icon = (name, extra = '') =>
  `<svg class="${cls('icon', extra)}" aria-hidden="true" focusable="false"><use href="${SPRITE}#gi-${esc(name)}"></use></svg>`;

/** Circular medallion around an icon. size: xs | sm | md | lg | xl */
export const medal = (name, { size = 'md', tone = '', extra = '', label = '' } = {}) =>
  `<span class="${cls('medal', `medal--${size}`, tone && `medal--${tone}`, extra)}"${label ? ` role="img" aria-label="${esc(label)}"` : ''}>${icon(name)}</span>`;

// ───────────────────────────── portraits ─────────────────────────────
const pcache = new Map();
function portraitMarkup(key, make) {
  let svg = pcache.get(key);
  if (!svg) {
    svg = make();
    pcache.set(key, svg);
    if (pcache.size > 500) pcache.delete(pcache.keys().next().value);
  }
  return svg;
}

function personKey(who, size, mood, slot) {
  return `${Number(who.seed) || 0}.${who.gender === 'f' ? 'f' : 'm'}.${who.role || ''}.${size}.${mood || ''}.${slot}`;
}

const NPC_LOOK_IDS = new Set(NPC_PORTRAIT_IDS);

/**
 * Procedural portrait of a crew member or boss, wrapped for layout. who = { seed, gender, role, npc? }.
 * A story crew member (who.npc, e.g. Delia) wears that character's hand-tuned look instead, drawn at once.
 * opts.lazy defers drawing until it scrolls into view (long lists).
 */
export function portrait(who, { size = 120, mood, slot = '', extra = '', lazy = false, label = '' } = {}) {
  const aria = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
  if (who?.npc && NPC_LOOK_IDS.has(who.npc)) {
    const key = `npc.${who.npc}.${size}.${mood || ''}.${slot}`;
    const svg = portraitMarkup(key, () => npcPortraitSVG(who.npc, { size, mood }));
    return `<span class="${cls('portrait', extra)}" data-pk="${esc(key)}"${aria}>${svg}</span>`;
  }
  const w = { seed: Number(who?.seed) || 0, gender: who?.gender === 'f' ? 'f' : 'm', role: who?.role || undefined };
  const key = personKey(w, size, mood, slot);
  if (lazy) {
    return `<span class="${cls('portrait', extra)}" data-pk="${key}" data-lazy="${esc(JSON.stringify({ ...w, size, mood: mood || '' }))}"${aria}></span>`;
  }
  const svg = portraitMarkup(key, () => portraitSVG(w, { size, mood }));
  return `<span class="${cls('portrait', extra)}" data-pk="${key}"${aria}>${svg}</span>`;
}

// ───────────────────────────── hideout scenes ─────────────────────────────
// hideoutSceneSVG costs 4–20 ms and ~20–30 KB a scene, so each (level, mood, size, slot) is drawn once and the
// string reused. The wrapper carries a data-pk, so morph.js never walks into the SVG on a re-render: the live
// tick and the 10 s refresh leave a scene alone, and only a new level, mood or size swaps it. `slot` keeps
// scenes that can share a page (your hideout, the next one's thumbnail, a dossier photo) on separate strings, so
// their SVG ids never collide.
// The scene module (/js/hideouts.js, the largest script) is not part of the start-up graph: the title screen never
// shows a scene. preloadScenes() fetches it once the player is in; until it lands, hideoutScene() returns an empty
// placeholder (the frame's own dark gradient shows) that is filled in place when the module arrives.
const scache = new Map();
let sceneSVG = null;  // hideoutSceneSVG once the module has loaded
let sceneLoad = null; // the pending import
const sceneKey = (lv, md, width, height, slot) => `hs.${lv}.${md}.${width}x${height}.${slot}`;

function drawScene(key, lv, md, width, height) {
  let svg = scache.get(key);
  if (!svg) {
    svg = sceneSVG(lv, { width, height, mood: md });
    scache.set(key, svg);
    if (scache.size > 40) scache.delete(scache.keys().next().value);
  }
  return svg;
}

/** Starts loading the scene module (idempotent) and fills any placeholders already on the page when it lands. */
export function preloadScenes() {
  sceneLoad ||= import('./hideouts.js').then((m) => {
    sceneSVG = m.hideoutSceneSVG;
    for (const el of document.querySelectorAll('.scene-art[data-scene]')) {
      if (el.firstChild) continue;
      const [lv, md, width, height] = el.getAttribute('data-scene').split('.');
      el.innerHTML = drawScene(el.getAttribute('data-pk'), Number(lv), md, Number(width), Number(height));
    }
  }).catch((e) => {
    sceneLoad = null; // try again on the next render
    console.warn('[scenes] could not load', e);
  });
  return sceneLoad;
}

/** The hideout scene for `level` inside a <span class="scene-art">, sized by CSS (the SVG fills its box). */
export function hideoutScene(level, { mood = 'night', width = 640, height = 360, slot = '', extra = '' } = {}) {
  const lv = Math.max(1, Math.floor(Number(level)) || 1);
  const md = mood === 'raid' || mood === 'dawn' ? mood : 'night';
  const key = sceneKey(lv, md, width, height, slot);
  if (!sceneSVG) preloadScenes();
  const svg = sceneSVG ? drawScene(key, lv, md, width, height) : '';
  return `<span class="${cls('scene-art', extra)}" data-pk="${key}" data-scene="${lv}.${md}.${width}.${height}" aria-hidden="true">${svg}</span>`;
}

export function npcPortrait(npcId, { size = 200, mood, extra = '', label = '' } = {}) {
  const key = `npc.${npcId}.${size}.${mood || ''}`;
  const svg = portraitMarkup(key, () => npcPortraitSVG(npcId, { size, mood }));
  const aria = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
  return `<span class="${cls('portrait', extra)}" data-pk="${esc(key)}"${aria}>${svg}</span>`;
}

let lazyObserver = null;
/** Draws lazy portraits inside `root` when they approach the viewport. */
export function hydrateLazy(root = document) {
  if (!lazyObserver) {
    lazyObserver = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target;
        lazyObserver.unobserve(el);
        fillLazy(el);
      }
    }, { rootMargin: '300px 0px' });
  }
  for (const el of root.querySelectorAll('.portrait[data-lazy]')) {
    if (el.firstChild) continue;
    lazyObserver.observe(el);
  }
}
function fillLazy(el) {
  if (el.firstChild) return;
  try {
    const d = JSON.parse(el.getAttribute('data-lazy'));
    const key = el.getAttribute('data-pk');
    el.innerHTML = portraitMarkup(key, () => portraitSVG({ seed: d.seed, gender: d.gender, role: d.role }, { size: d.size, mood: d.mood || undefined }));
  } catch { /* ignore */ }
}

// ───────────────────────────── numbers ─────────────────────────────
export const fmt = (n, opts) => formatMoney(n, opts);
export const money = (n, opts = {}) => `<span class="${cls('money', opts.cls)}">${esc(formatMoney(n, opts))}</span>`;
export const pct = (p, d = 0) => formatPercent(p, d);

/** Plain progress bar, value 0..1. */
export function bar(p, { tone = '', extra = '', label = '', live = '' } = {}) {
  const v = Math.max(0, Math.min(1, Number(p) || 0));
  return `<span class="${cls('bar', tone && `bar--${tone}`, extra)}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}"${label ? ` aria-label="${esc(label)}"` : ''}${live}><i style="width:${(v * 100).toFixed(2)}%"></i></span>`;
}

/** Risk presentation: label + tone for a bust chance. */
export function riskBand(r) {
  if (r < 0.06) return { label: 'Low', tone: 'low' };
  if (r < 0.14) return { label: 'Moderate', tone: 'mid' };
  if (r < 0.3) return { label: 'High', tone: 'high' };
  return { label: 'Reckless', tone: 'extreme' };
}

/** 10-segment risk meter. */
export function riskMeter(r, { compact = false } = {}) {
  const band = riskBand(r);
  const lit = Math.max(1, Math.min(10, Math.ceil(r * 100 / 4))); // 4% per segment, 40%+ fills it
  let segs = '';
  for (let i = 0; i < 10; i++) segs += `<i class="${i < lit ? 'on' : ''}"></i>`;
  return `<span class="${cls('risk', `risk--${band.tone}`, compact && 'risk--compact')}" title="Bust chance ${pct(r, 1)}">
    <span class="risk__segs" aria-hidden="true">${segs}</span>
    <span class="risk__val"><b>${pct(r, r < 0.1 ? 1 : 0)}</b> ${compact ? '' : `<em>${band.label}</em>`}</span>
  </span>`;
}

/** Heat gauge (blood → crimson → ember → white-hot). live.js repaints it every frame. */
export function heatGauge(heat, { extra = '' } = {}) {
  const h = Math.max(0, Math.min(100, Number(heat) || 0));
  const lvl = heatLevel(Math.round(h));
  return `<span class="${cls('heat', `heat--${lvl.id}`, extra)}" data-heat-gauge data-band="${lvl.id}" style="--h:${h.toFixed(2)}%" role="meter" aria-label="Heat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(h)}">
    <span class="heat__track"></span><span class="heat__mask"></span><span class="heat__edge"></span>
    <span class="heat__ticks" aria-hidden="true"><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i><i style="left:90%"></i></span></span>`;
}

export const chip = (text, { icon: ic = '', tone = '', extra = '', title = '' } = {}) =>
  `<span class="${cls('chip', tone && `chip--${tone}`, extra)}"${title ? ` title="${esc(title)}"` : ''}>${ic ? icon(ic) : ''}<span>${esc(text)}</span></span>`;

/** Stat cell: small caps label over a value. valueHtml must already be escaped. */
export const stat = (label, valueHtml, { extra = '', sub = '' } = {}) =>
  `<div class="${cls('stat', extra)}"><span class="stat__label">${esc(label)}</span><span class="stat__value">${valueHtml}</span>${sub ? `<span class="stat__sub">${sub}</span>` : ''}</div>`;

export const sectionHead = (title, { sub = '', right = '', ic = '' } = {}) =>
  `<div class="section-head">${ic ? medal(ic, { size: 'sm' }) : ''}<div class="section-head__text"><h2>${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${right ? `<div class="section-head__right">${right}</div>` : ''}</div>`;

/**
 * A page's title block. Inside a phone app (`bare`) the app header already carries the title and the glyph, so only
 * the right-hand slot (slots meter, capacity, Collect all) is kept, full width; nothing at all when it is empty.
 */
export const pageHead = (title, { kicker = '', sub = '', right = '', ic = '', bare = false } = {}) => bare
  ? (right ? `<header class="page-head page-head--bare"><div class="page-head__right">${right}</div></header>` : '')
  : `<header class="page-head">${ic ? medal(ic, { size: 'lg', extra: 'page-head__medal' }) : ''}<div class="page-head__text">${kicker ? `<span class="kicker">${esc(kicker)}</span>` : ''}<h1>${esc(title)}</h1>${sub ? `<p class="page-head__sub">${sub}</p>` : ''}</div>${right ? `<div class="page-head__right">${right}</div>` : ''}</header>`;

export const empty = (ic, title, text, action = '') =>
  `<div class="empty">${medal(ic, { size: 'lg' })}<h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;

// ───────────────────────────── toasts ─────────────────────────────
const TOAST_ICONS = { error: 'hazard-sign', success: 'checked-shield', info: 'quill-ink', money: 'money-stack' };
/** Shows a toast for `ms`. → a function that takes it away early (a no-op once it has gone). */
export function toast(message, kind = 'info', { ic, ms = 3800 } = {}) {
  const host = document.getElementById('toasts');
  if (!host) return () => {};
  const el = document.createElement('div');
  el.className = `toast toast--${kind}`;
  el.innerHTML = `${medal(ic || TOAST_ICONS[kind] || 'quill-ink', { size: 'xs' })}<span class="toast__text">${esc(message)}</span>`;
  host.appendChild(el);
  while (host.children.length > 4) host.firstChild.remove();
  requestAnimationFrame(() => el.classList.add('is-in'));
  const kill = () => {
    el.classList.remove('is-in');
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 260);
  };
  const t = setTimeout(kill, ms);
  el.addEventListener('click', () => { clearTimeout(t); kill(); });
  return () => { clearTimeout(t); if (el.isConnected && !el.classList.contains('is-out')) kill(); };
}

// ───────────────────────────── modals & bottom sheets ─────────────────────────────
const stack = [];
const closeListeners = new Set();
export const modalOpen = () => stack.length > 0;
/** Called whenever a modal closes (the director uses it to show queued dialogue). */
export const onModalClosed = (fn) => closeListeners.add(fn);

// HTML controls only: a bare [href] would also match the <use href> inside every icon <svg>, which is not
// focusable and would break the wrap-around of the focus trap.
const FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keyboard-focusable controls inside `root`, in tab order (visible ones only). */
export function focusables(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('svg') && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0);
}

document.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === 'Escape' && top.dismissible) {
    e.preventDefault();
    top.close();
  } else if (e.key === 'Tab') {
    const items = focusables(top.panel);
    if (!items.length) { e.preventDefault(); top.panel.focus({ preventScroll: true }); return; }
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (!top.panel.contains(at) || at === top.panel) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
  }
});

/** Where focus goes when a modal closes and the element that opened it is gone. */
function restoreFocus(prev) {
  const top = stack[stack.length - 1];
  if (top) {
    if (prev && prev.isConnected && top.panel.contains(prev)) prev.focus({ preventScroll: true });
    else top.panel.focus({ preventScroll: true });
    return;
  }
  if (prev && prev.isConnected && prev !== document.body && typeof prev.focus === 'function' && !prev.closest('[hidden], [inert]') && prev.getClientRects().length) {
    prev.focus({ preventScroll: true });
    if (document.activeElement === prev) return;
  }
  // The page's main region (tabindex=-1): the next Tab continues from the top of the current view.
  document.getElementById('view')?.focus({ preventScroll: true });
}

/**
 * Opens a modal (a bottom sheet on phones). Returns a controller { root, panel, close(value), closed: Promise }.
 * opts: html, label, extra (class), dismissible, kind: 'modal' | 'sheet' (sheet = bottom sheet on mobile) | 'stage'
 *       (the play stage, play/stage.js: full height on phones, a centred card on a desk; a stray click beside it never
 *       closes it, only Esc and its X do), onClose(value) (once it has faded out), onClosing(value) (the moment a close
 *       is asked for, before the fade), focus (selector to focus first), host (where it lives: the
 *       page by default; the phone's handset screen on a desk, so a sheet rises from the bottom of the phone and an
 *       alert sits on its glass)
 */
export function openModal({ html, label = '', extra = '', dismissible = true, kind = 'sheet', onClose, onClosing, focus, host = null } = {}) {
  const root = document.createElement('div');
  root.className = cls('modal', `modal--${kind}`, host && 'modal--in-device', extra);
  root.style.zIndex = String(400 + stack.length * 10);
  // Hosted in a view (the handset's screen): the view's re-render must leave it alone.
  if (host) root.setAttribute('data-morph-skip', '');
  root.innerHTML = `<div class="modal__scrim"${dismissible && kind !== 'stage' ? ' data-modal-close' : ''}></div>
    <div class="modal__panel" role="dialog" aria-modal="true"${label ? ` aria-label="${esc(label)}"` : ''} tabindex="-1">
      ${kind === 'sheet' ? '<span class="modal__grip" aria-hidden="true"></span>' : ''}
      ${dismissible ? `<button class="modal__x" type="button" data-modal-close aria-label="Close"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg></button>` : ''}
      ${html}
    </div>`;
  const panel = root.querySelector('.modal__panel');
  const prevFocus = document.activeElement;
  let resolve;
  const closed = new Promise((r) => { resolve = r; });
  const ctl = {
    root, panel, dismissible, closed, open: true,
    close(value) {
      if (!ctl.open) return;
      ctl.open = false;
      const i = stack.indexOf(ctl);
      if (i >= 0) stack.splice(i, 1);
      root.classList.remove('is-open');
      root.classList.add('is-closing');
      // At once, before the fade: what must stop the moment a close is asked for (the play stage's input).
      try { onClosing?.(value); } catch (e) { console.warn('[modal] onClosing failed', e); }
      const done = () => {
        const hadFocus = root.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement;
        root.remove();
        if (!stack.length) document.documentElement.classList.remove('has-modal');
        if (hadFocus) restoreFocus(prevFocus);
        onClose?.(value);
        resolve(value);
        for (const fn of closeListeners) fn();
      };
      if (prefersReducedMotion()) done();
      else setTimeout(done, 220);
    }
  };
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]') && ctl.dismissible) ctl.close();
  });
  stack.push(ctl);
  (host && host.isConnected ? host : document.body).appendChild(root);
  document.documentElement.classList.add('has-modal');
  requestAnimationFrame(() => {
    root.classList.add('is-open');
    if (!ctl.open) return;
    // Keep a focus the content already placed inside the panel; otherwise go to the requested control.
    if (panel.contains(document.activeElement) && document.activeElement !== panel) return;
    const f = (focus && [...panel.querySelectorAll(focus)].find((el) => !el.disabled && el.getClientRects().length)) || panel;
    f.focus({ preventScroll: true });
  });
  return ctl;
}

/** Closes the modals hosted inside `el` (a sheet in the handset when the page moves on), and those matching `also`. */
export function closeModalsIn(el, also = '') {
  for (const m of [...stack].reverse()) {
    if ((el && el.contains(m.root)) || (also && m.root.matches(also))) { m.dismissible = true; m.close(); }
  }
}

/** Closes every open modal (sign-out, auth loss). */
export function closeAllModals() {
  for (const m of [...stack].reverse()) { m.dismissible = true; m.close(); }
}

/**
 * Confirm dialog. Resolves true/false.
 * opts: title, text, confirm (label; '' for no yes button, only the cancel), cancel (label), danger, ic, extra (markup
 * under the text, e.g. a play kind's row: its data-act buttons work as anywhere else)
 */
export function confirmDialog({ title, text = '', confirm = 'Confirm', cancel = 'Never mind', danger = false, ic = 'hazard-sign', host = null, extra = '' } = {}) {
  let answer = false;
  const m = openModal({
    kind: 'modal',
    host,
    extra: 'modal--confirm',
    label: title,
    focus: '[data-confirm-no]',
    html: `<div class="confirm">
      ${medal(ic, { size: 'lg', tone: danger ? 'ember' : '' })}
      <h2 class="confirm__title">${esc(title)}</h2>
      ${text ? `<p class="confirm__text">${esc(text)}</p>` : ''}
      ${extra}
      <div class="confirm__actions">
        <button class="btn btn--ghost" type="button" data-confirm-no>${esc(cancel)}</button>
        ${confirm ? `<button class="${cls('btn', danger ? 'btn--danger' : 'btn--primary')}" type="button" data-confirm-yes>${esc(confirm)}</button>` : ''}
      </div>
    </div>`
  });
  m.panel.querySelector('[data-confirm-yes]')?.addEventListener('click', () => { answer = true; m.close(); });
  m.panel.querySelector('[data-confirm-no]').addEventListener('click', () => m.close());
  return m.closed.then(() => answer);
}
