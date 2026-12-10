// Messages (a phone app): the burner's texts from the Consigliere and from Two-Tone. The list of threads, and a
// thread with incoming bubbles only (the burner receives; you answer with what you do). Texts come from
// phonebook.js; a thread's new texts are marked read after 1.5 s on screen or when you leave it, and keep their ember
// edge for the rest of the visit.
import { NPCS, PHONE_CONTACTS } from '/shared/content.js';
import { esc, cls } from '../util.js';
import { icon, npcPortrait } from '../ui.js';
import { notice } from './phone-kit.js';
import { inbox, markRead } from '../phonebook.js';
import { phoneTime } from '../live.js';
import { textHref } from '../routes.js';

/** A text's button: the glyph and default label of where it leads (routes.js textHref says where that is). */
const CTA = {
  ops: ['pistol-gun', 'Open Operations'],
  jobs: ['pistol-gun', 'Open Operations'],
  crew: ['fedora-crew', 'Open the crew'],
  recruits: ['fedora-crew', 'Find recruits'],
  market: ['swap-bag', 'Open the Black Market'],
  fronts: ['shop', 'Open Fronts'],
  contacts: ['id-card', 'Open Contacts'],
  ledger: ['black-book', 'Open The Ledger'],
  wire: ['newspaper', 'Open The Wire']
};

export const contactOf = (from) => {
  const npc = PHONE_CONTACTS?.[from]?.npc;
  const n = (npc && NPCS[npc]) || {};
  return { id: from, npc, name: n.name || 'Unknown number', title: n.title || '' };
};
export const threadIds = () => Object.keys(PHONE_CONTACTS || {});

const DAY = 86_400_000;
function dayLabel(t) {
  const d = new Date(t);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (t >= today) return d.getHours() >= 18 || d.getHours() < 5 ? 'Tonight' : 'Today';
  if (t >= today - DAY) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

let openThread = '';
let fresh = new Set(); // texts that were unread when this visit to the thread began
let readTimer = 0;
let onChange = () => {};

/** The phone re-renders (badges, the tab) when texts are marked read. */
export const onMessagesChange = (fn) => { onChange = fn; };

function readOpenThread() {
  clearTimeout(readTimer);
  readTimer = 0;
  if (!openThread) return;
  const ids = inbox(undefined, openThread).filter((t) => t.unread).map((t) => t.id);
  if (ids.length && markRead(ids)) onChange();
}

function bubble(t, showTime) {
  const cta = t.app && CTA[t.app];
  const href = cta ? textHref(t.app, t.cat) : '';
  // the last bubble of a run (the one that shows the time) gets the tail
  return `<div class="${cls('bubble', showTime && 'has-tail', fresh.has(t.id) && 'is-new')}" data-key="bubble-${esc(t.id)}">
    <p>${esc(t.text)}</p>
    ${href ? `<a class="bubble__act" href="${href}">${icon(cta[0])}${esc(t.label || cta[1])}</a>` : ''}
    ${showTime ? `<time>${esc(phoneTime(new Date(t.at)))}</time>` : ''}
  </div>`;
}

function threadHtml(id, v) {
  const c = contactOf(id);
  const texts = inbox(v, id);
  let day = '';
  const rows = [];
  texts.forEach((t, i) => {
    const label = dayLabel(t.at);
    if (label !== day) { day = label; rows.push(`<span class="thread__day" data-key="day-${esc(label)}">${esc(label)}</span>`); }
    const next = texts[i + 1];
    rows.push(bubble(t, !next || next.at - t.at > 5 * 60_000 || dayLabel(next.at) !== label));
  });
  return `<div class="view view--msgs">
    <div class="contact">
      <span class="contact__face">${c.npc ? npcPortrait(c.npc, { size: 112 }) : icon('person')}</span>
      <span class="contact__text"><b>${esc(c.name)}</b><em>${esc(c.title)}</em></span>
    </div>
    ${texts.length
      ? `<div class="thread" role="log" aria-label="${esc(`Texts from ${c.name}`)}">${rows.join('')}</div>
         <p class="thread__end">${icon('padlock')}A burner only receives. Answer with what you do.</p>`
      : `<p class="muted pad">No texts from ${esc(c.name)} yet.</p>`}
  </div>`;
}

function listHtml(v) {
  const rows = threadIds().map((id) => {
    const texts = inbox(v, id);
    if (!texts.length) return '';
    const c = contactOf(id);
    const last = texts[texts.length - 1];
    const unread = texts.filter((t) => t.unread).length;
    return `<li data-key="th-${id}"><a class="${cls('threadrow', unread && 'is-unread')}" href="#/phone/msgs/${id}" aria-label="${esc(`${c.name}${unread ? `, ${unread} unread` : ''}`)}">
      <span class="threadrow__face">${npcPortrait(c.npc, { size: 96 })}</span>
      <span class="threadrow__body">
        <span class="threadrow__top"><b>${esc(c.name)}</b><time>${esc(dayLabel(last.at) === 'Yesterday' ? 'Yesterday' : phoneTime(new Date(last.at)))}</time></span>
        <span class="threadrow__prev">${esc(last.text)}</span>
      </span>
      ${unread ? '<i class="threadrow__dot" aria-hidden="true"></i>' : ''}
    </a></li>`;
  }).join('');
  return `<div class="view view--msgs">
    ${rows ? `<ul class="threads">${rows}</ul>` : notice({ key: 'msgs-none', ic: 'chat-bubble', title: 'No messages', text: 'Nobody has this number yet. Give it time.' })}
  </div>`;
}

export const messagesApp = {
  id: 'msgs',
  title: 'Messages',
  /** Entering a thread (or the list): the thread you leave has its texts marked read. */
  enter(params = []) {
    const id = threadIds().includes(params[0]) ? params[0] : '';
    if (id === openThread) return;
    readOpenThread();
    openThread = id;
    fresh = new Set(id ? inbox(undefined, id).filter((t) => t.unread).map((t) => t.id) : []);
  },
  /** Leaving Messages altogether. */
  leave() {
    readOpenThread();
    openThread = '';
    fresh = new Set();
  },
  /** The open thread, if any (the phone skips the banner for a text that lands in front of you). */
  get thread() { return openThread; },
  render({ view: v, params = [] }) {
    const id = threadIds().includes(params[0]) ? params[0] : '';
    if (!id) return listHtml(v);
    // Texts that arrive while the thread is open count as new for this visit too.
    for (const t of inbox(v, id)) if (t.unread) fresh.add(t.id);
    return threadHtml(id, v);
  },
  afterRender() {
    if (!openThread || readTimer) return;
    if (!inbox(undefined, openThread).some((t) => t.unread)) return;
    readTimer = setTimeout(() => { readTimer = 0; readOpenThread(); }, 1500);
  }
};
