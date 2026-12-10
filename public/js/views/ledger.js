// The Ledger (#/ledger, Rankings) and The Wire (#/wire, city news): the two pages under the Ledger tab. The burner
// carries The Wire too, as a native list (phoneWireView). A boss opens their dossier at #/player/<id>.
import { GAME } from '/shared/data.js';
import { formatMoney, timeAgo } from '/shared/format.js';
import { rankIcon } from '/shared/formulas.js';
import { esc, cls } from '../util.js';
import { icon, portrait, pageHead, empty } from '../ui.js';
import { store } from '../store.js';
import { remote, remoteError, fetchRemote } from '../remote.js';
import { registerActions } from '../actions.js';
import { wireItem, WIRE_KIND_LABEL, wireHot, wireIcon } from './common.js';
import { row as prow, group, glyph, notice } from './phone-kit.js';

const PLACE = ['', 'gold', 'silver', 'bronze'];

function row(r) {
  const top = r.position <= 3;
  return `<li data-key="lr-${esc(r.playerId)}">
    <a class="${cls('lrow', r.isYou && 'is-you', top && `is-top is-${PLACE[r.position]}`)}" href="#/player/${encodeURIComponent(r.playerId)}">
      <span class="lrow__pos">${top ? `${icon('laurels-trophy')}<b>${r.position}</b>` : `<b>${r.position}</b>`}</span>
      ${portrait({ ...r.avatar, role: 'boss' }, { size: 56, slot: 'ledger', lazy: r.position > 12, extra: 'lrow__face' })}
      <span class="lrow__who"><b class="lrow__name">${esc(r.name)}${r.isYou ? ' <em class="you">You</em>' : ''}</b>
        <span class="lrow__rank">${icon(rankIcon(r.rankIndex || 0))}${esc(r.rankTitle)}</span></span>
      <span class="lrow__crew" title="Crew">${icon('fedora-crew')}<b>${r.crew}</b></span>
      <span class="lrow__score"><small>Empire</small><b>${esc(formatMoney(r.score))}</b></span>
    </a>
  </li>`;
}

export const ledgerView = {
  id: 'ledger',
  title: 'The Ledger',
  enter() { fetchRemote('ledger'); },
  render() {
    const data = remote('ledger', '', 15_000);
    const err = remoteError('ledger');
    let body;
    if (!data) body = err ? empty('hazard-sign', 'The Ledger is locked', 'Could not reach the city records. Try again in a moment.') : '<div class="loading">Opening the books…</div>';
    else if (!data.rows.length) body = empty('black-book', 'An empty book', 'Nobody has made a name yet.');
    else {
      const youIn = data.rows.some((r) => r.isYou);
      const you = data.you;
      body = `<ol class="ledger">${data.rows.map(row).join('')}</ol>
        ${!youIn && you ? `<div class="ledger__you">${icon('person')}<span>You are <b>#${you.position}</b> with ${esc(formatMoney(you.score))}. Keep climbing.</span></div>` : ''}`;
    }
    const you = data?.you;
    return `<div class="view view--ledger" data-focus="ledger">
      ${pageHead('The Ledger', {
        kicker: `Every boss in ${GAME.city}, by what their empire is worth`,
        ic: 'black-book',
        sub: `Empire value = dirty cash + clean money + what you paid for your crew, fronts, hideout and equipment, then +${Math.round(GAME.crewScoreBonus * 100)}% on the lot for every crew member on the books.`,
        right: you ? `<div class="mypos">${icon('laurels-trophy')}<span>Your seat</span><b>#${you.position}</b><em>of ${data.total.toLocaleString('en-US')}</em></div>` : ''
      })}
      <div class="ledger-head" aria-hidden="true"><span>#</span><span></span><span>Boss</span><span>Crew</span><span>Empire value</span></div>
      ${body}
    </div>`;
  }
};

export const wireView = {
  id: 'wire',
  title: 'The Wire',
  enter() { fetchRemote('wire'); },
  render({ now }) {
    const data = remote('wire', '', 15_000);
    const err = remoteError('wire');
    const meId = store.me?.playerId || '';
    let body;
    if (!data) body = err ? empty('hazard-sign', 'The line is dead', 'Could not reach The Wire. Try again in a moment.') : '<div class="loading">Tuning in…</div>';
    else if (!data.items.length) body = empty('newspaper', 'Quiet night', 'Nothing on The Wire yet. Make some news.');
    else body = `<ul class="wires wires--page">${data.items.map((it) => wireItem(it, now, { meId })).join('')}</ul>`;
    const head = pageHead('The Wire', {
      kicker: `${GAME.city} after dark`,
      ic: 'newspaper',
      sub: 'Arrivals, promotions, heists, nightlife and bloodshed, busts and raids, as the street tells it.',
      right: `<button class="btn btn--ghost btn--sm" type="button" data-act="wire-refresh">${icon('radio-tower')}Refresh</button>`
    });
    return `<div class="view view--wire" data-focus="wire">
      ${head}
      <div class="newsprint">${body}</div>
    </div>`;
  }
};

/** A Wire item as a row: the headline, what kind of news and how long ago; a boss's news opens their dossier. */
function wireRow(it, now, meId) {
  const hot = wireHot(it.kind);
  return prow({
    key: `w${it.id}`, href: it.playerId ? `#/player/${encodeURIComponent(it.playerId)}` : '', chev: false,
    extra: cls('prow--wire', hot && 'is-hot'),
    lead: glyph(wireIcon(it.kind), hot ? 'ember' : ''),
    title: esc(it.text),
    sub: `<span class="${cls('wkind', hot && 'is-hot')}">${esc(WIRE_KIND_LABEL(it.kind))}</span>${it.playerId && it.playerId === meId ? ' · you' : ''} · <time data-ago="${it.t}">${esc(timeAgo(it.t, now))}</time>`
  });
}

/** The Wire in the burner: the same news as a native list; the refresh rides in the navigation bar (phone.js). */
export const phoneWireView = {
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
