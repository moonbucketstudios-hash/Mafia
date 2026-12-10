// The Ledger (leaderboard) and The Wire (city news): two phone apps, drawn as native lists.
import { GAME } from '/shared/data.js';
import { formatMoney, timeAgo } from '/shared/format.js';
import { rankIcon } from '/shared/formulas.js';
import { esc, cls } from '../util.js';
import { icon, portrait } from '../ui.js';
import { store } from '../store.js';
import { remote, remoteError, fetchRemote } from '../remote.js';
import { registerActions } from '../actions.js';
import { WIRE_KIND_LABEL, wireHot, wireIcon } from './common.js';
import { row, group, glyph, face, notice, stats } from './phone-kit.js';

const PLACE = ['', 'gold', 'silver', 'bronze'];

/** One boss: their place, face, name and rank, and what the empire is worth (green); it opens their dossier. */
function bossRow(r) {
  const top = r.position <= 3;
  return row({
    key: `lr-${r.playerId}`, href: `#/phone/ledger/${encodeURIComponent(r.playerId)}`,
    extra: cls('prow--boss', r.isYou && 'is-you', top && `is-${PLACE[r.position]}`),
    lead: `<span class="lpos">${r.position}</span>${face(portrait({ ...r.avatar, role: 'boss' }, { size: 76, slot: 'ledger', lazy: r.position > 12 }))}`,
    title: `${esc(r.name)}${r.isYou ? ' <span class="jflag jflag--you">You</span>' : ''}`,
    sub: `${icon(rankIcon(r.rankIndex || 0))}${esc(r.rankTitle)} · ${r.crew} crew`,
    value: `<b class="lval">${esc(formatMoney(r.score, { compactFrom: 1_000_000 }))}</b>`
  });
}

export const ledgerView = {
  id: 'ledger',
  title: 'The Ledger',
  enter() { fetchRemote('ledger'); },
  render() {
    const data = remote('ledger', '', 15_000);
    const err = remoteError('ledger');
    let body;
    if (!data) body = err ? notice({ key: 'l-err', ic: 'hazard-sign', title: 'The Ledger is locked', text: 'Could not reach the city records. Try again in a moment.' }) : '<p class="pcaption pcaption--load">Opening the books…</p>';
    else if (!data.rows.length) body = notice({ key: 'l-empty', ic: 'black-book', title: 'An empty book', text: 'Nobody has made a name yet.' });
    else body = group(data.rows.map(bossRow), { head: `Every boss in ${esc(GAME.city)}`, key: 'g-ledger', extra: 'pgroup--ledger' });
    const you = data?.you;
    const seat = you ? stats([
      { value: `#${you.position}`, label: `of ${data.total.toLocaleString('en-US')} bosses` },
      { value: esc(formatMoney(you.score, { compactFrom: 1_000_000 })), label: 'Your empire', tone: 'cash' }
    ], { key: 'l-seat', extra: 'pstats--seat' }) : '';
    return `<div class="view view--ledger view--phone" data-focus="ledger">
      ${seat}
      <p class="pcaption">Empire value: dirty cash, clean money and what you paid for your crew, fronts, hideout and equipment, then +${Math.round(GAME.crewScoreBonus * 100)}% on the lot for every crew member on the books.</p>
      ${body}
    </div>`;
  }
};

/** A Wire item as a row: the headline, what kind of news and how long ago; a boss's news opens their dossier. */
function wireRow(it, now, meId) {
  const hot = wireHot(it.kind);
  return row({
    key: `w${it.id}`, href: it.playerId ? `#/phone/ledger/${encodeURIComponent(it.playerId)}` : '', chev: false,
    extra: cls('prow--wire', hot && 'is-hot'),
    lead: glyph(wireIcon(it.kind), hot ? 'ember' : ''),
    title: esc(it.text),
    sub: `<span class="${cls('wkind', hot && 'is-hot')}">${esc(WIRE_KIND_LABEL(it.kind))}</span>${it.playerId && it.playerId === meId ? ' · you' : ''} · <time data-ago="${it.t}">${esc(timeAgo(it.t, now))}</time>`
  });
}

export const wireView = {
  id: 'wire',
  title: 'The Wire',
  enter() { fetchRemote('wire'); },
  render({ now }) {
    const data = remote('wire', '', 15_000);
    const err = remoteError('wire');
    const meId = store.me?.playerId || '';
    let body;
    if (!data) body = err ? notice({ key: 'w-err', ic: 'hazard-sign', title: 'The line is dead', text: 'Could not reach The Wire. Try again in a moment.' }) : '<p class="pcaption pcaption--load">Tuning in…</p>';
    else if (!data.items.length) body = notice({ key: 'w-empty', ic: 'newspaper', title: 'Quiet night', text: 'Nothing on The Wire yet. Make some news.' });
    else body = group(data.items.map((it) => wireRow(it, now, meId)), { head: `${esc(GAME.city)} after dark`, key: 'g-wire', extra: 'pgroup--wire' });
    // The refresh button rides in the navigation bar (phone.js NAV_END).
    return `<div class="view view--wire view--phone" data-focus="wire">${body}</div>`;
  }
};

registerActions({
  'wire-refresh': (el) => {
    // the button spins while the line answers
    el?.classList.add('is-busy');
    return Promise.resolve(fetchRemote('wire')).finally(() => el?.classList.remove('is-busy'));
  }
});
