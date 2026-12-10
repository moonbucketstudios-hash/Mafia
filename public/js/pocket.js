// The phone in your pocket (docs/PHONE.md 3.6): the burner drawn as a handset sticking out of a pocket, at the right
// end of the tab bar on phones and in the bottom-right corner on a desk. Its lit screen counts the unread texts (a
// chat glyph when there are none). A text that lands while the phone is away buzzes it (a shake in time with the
// buzz sound), lifts it out of the pocket and slides a bubble out beside it for 4 s: the sender's face and the first
// words, a link straight into the thread. Before the burner it is a dead handset with Two-Tone's $600 ticket on it,
// leading to his counter. On the phone route the pocket is empty: "Put away" goes back to the page underneath.
// shell.js draws it into #pocket (renderShell) and passes new texts to pocketRing.
import { hasPhone, upgradeCost } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls } from './util.js';
import { icon, npcPortrait } from './ui.js';
import { unreadCount } from './phonebook.js';
import { contactOf } from './views/messages.js';

/** How long the shake runs: the buzz sound's two pulses (sfx-synth.js buzz: 0-0.19 s and 0.28-0.47 s) and its tail. */
export const BUZZ_MS = 620;
/** How long the bubble stays out before it slides back into the phone. */
export const BUBBLE_MS = 4000;
const LEAVE_MS = 360;

let rerender = () => {};
let bubble = null; // { t: newest text, n: how many, from: how many senders, leaving }
let buzzUntil = 0; // ms: the handset shakes until then
let timers = [];

/** shell.js hands over how to redraw the pocket (the bubble's timers, the end of the shake). */
export const onPocketChange = (fn) => { rerender = fn; };

/** Whether the handset (and the rail's Phone entry) is shaking right now. */
export const isBuzzing = () => Date.now() < buzzUntil;

/** The first word of a contact's name: "Nico", "Matteo". */
const firstName = (name) => String(name || '').split(/\s+/)[0].replace(/["“”]/g, '') || 'Unknown';

/**
 * New texts landed while the phone is away: shake (in time with the buzz sound), lift, and the bubble for the newest
 * one. A second batch while the first is still out replaces it and starts the shake over.
 */
export function pocketRing(fresh) {
  const list = (Array.isArray(fresh) ? fresh : [fresh]).filter(Boolean);
  if (!list.length) return;
  for (const id of timers) clearTimeout(id);
  bubble = { t: list[list.length - 1], n: list.length, from: new Set(list.map((x) => x.from)).size, leaving: false };
  buzzUntil = Date.now() + BUZZ_MS;
  // A shake already running starts over: the class comes off here and back on with the render below.
  for (const el of document.querySelectorAll('.hs.is-buzzing, .rail__link.is-buzzing')) {
    el.classList.remove('is-buzzing');
    void el.offsetWidth;
  }
  rerender();
  timers = [
    setTimeout(rerender, BUZZ_MS + 30),
    setTimeout(() => { if (bubble) { bubble.leaving = true; rerender(); } }, BUBBLE_MS),
    setTimeout(() => { bubble = null; rerender(); }, BUBBLE_MS + LEAVE_MS)
  ];
}

/** The phone came out (the phone route): no bubble, no shake. */
export function pocketQuiet() {
  for (const id of timers) clearTimeout(id);
  timers = [];
  bubble = null;
  buzzUntil = 0;
}

/** The text bubble beside the handset: face, name, first words; it opens the thread (or Messages, for several). */
function bubbleHtml() {
  if (!bubble) return '';
  const { t, n, from, leaving } = bubble;
  const c = contactOf(t.from);
  const one = from <= 1;
  const href = one ? `#/phone/msgs/${encodeURIComponent(t.from)}` : '#/phone/msgs';
  const aria = n > 1 ? `${n} new texts. Newest from ${c.name}: ${t.text}. Open ${one ? 'the thread' : 'Messages'}` : `New text from ${c.name}: ${t.text}. Open the thread`;
  return `<a class="${cls('pkb', leaving && 'is-leaving')}" href="${href}" data-key="pkb-${esc(t.id)}" data-sfx="open" aria-label="${esc(aria)}">
    <span class="pkb__face" aria-hidden="true">${npcPortrait(c.npc, { size: 80 })}</span>
    <span class="pkb__main" aria-hidden="true">
      <span class="pkb__top"><b>${esc(one ? firstName(c.name) : `${n} new texts`)}</b>${one && n > 1 ? `<em>${n} new</em>` : ''}<time>now</time></span>
      <span class="pkb__text">${one ? '' : `<b>${esc(firstName(c.name))}:</b> `}${esc(t.text)}</span>
    </span>
  </a>`;
}

/** The handset's screen: the unread count, a chat glyph, or (before the burner) a padlock on dead glass. */
function screen(phone, unread) {
  if (!phone) return `<span class="hs__dead">${icon('padlock')}</span>`;
  if (unread) return `<b class="hs__n">${unread > 99 ? '99+' : unread}</b><span class="hs__new">${unread > 1 ? 'texts' : 'text'}</span>`;
  return icon('chat-bubble');
}

/** The handset itself: a body, side buttons, the lit screen with its camera and glare. Decorative: the link speaks. */
function device(phone, unread, cost) {
  return `<span class="hs__win" aria-hidden="true"><span class="hs__dev">
    <i class="hs__key hs__key--vol"></i><i class="hs__key hs__key--pwr"></i>
    <span class="hs__scr"><i class="hs__cam"></i>${screen(phone, unread)}<i class="hs__glare"></i></span>
    ${phone ? '' : `<span class="hs__tag">${esc(formatMoney(cost))}</span>`}
  </span></span>`;
}

const DOWN = '<svg class="hs__down" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The pocket's markup. `onPhone`: the phone is open (the pocket is empty, its slot puts the phone away and goes back
 * to `back` { href, label }). Before the burner the handset is dead and leads to Two-Tone's counter (#/phone).
 */
export function pocketHtml(v, { onPhone = false, back = { href: '#/hideout', label: 'Hideout' } } = {}) {
  const phone = hasPhone(v.state);
  if (onPhone) {
    return `<a class="hs hs--away" href="${esc(back.href)}" data-key="hs-away" data-sfx="close" aria-label="${esc(`${phone ? 'Put the phone away' : 'Leave the pawn shop'}: back to ${back.label}`)}">
      <span class="hs__face"><span class="hs__lip" aria-hidden="true"></span>${DOWN}</span><span class="hs__label">${phone ? 'Put away' : 'Back'}</span></a>`;
  }
  const unread = phone ? unreadCount(v) : 0;
  const cost = upgradeCost('burners', 0);
  const aria = !phone ? `Phone, locked: buy a burner for ${formatMoney(cost)}`
    : unread ? `Phone, ${unread} unread text${unread > 1 ? 's' : ''}` : 'Phone, no new texts';
  const ringing = !!bubble && !bubble.leaving;
  return `${bubbleHtml()}<a class="${cls('hs', !phone && 'is-locked', unread && 'has-news', isBuzzing() && 'is-buzzing', ringing && 'is-ringing')}" href="#/phone" data-key="hs" data-focus="phone" data-sfx="open" aria-label="${esc(aria)}">
    <span class="hs__face">${device(phone, unread, cost)}<span class="hs__lip" aria-hidden="true"></span></span><span class="hs__label" aria-hidden="true">Phone</span></a>`;
}
