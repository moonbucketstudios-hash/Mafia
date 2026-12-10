// The Ledger (leaderboard) and The Wire (city news): two phone apps.
import { GAME } from '/shared/data.js';
import { formatMoney } from '/shared/format.js';
import { rankIcon } from '/shared/formulas.js';
import { esc, cls } from '../util.js';
import { icon, portrait, pageHead, empty } from '../ui.js';
import { store } from '../store.js';
import { remote, remoteError, fetchRemote } from '../remote.js';
import { registerActions } from '../actions.js';
import { wireItem } from './common.js';

const PLACE = ['', 'gold', 'silver', 'bronze'];

function row(r) {
  const top = r.position <= 3;
  return `<li data-key="lr-${esc(r.playerId)}">
    <a class="${cls('lrow', r.isYou && 'is-you', top && `is-top is-${PLACE[r.position]}`)}" href="#/phone/ledger/${encodeURIComponent(r.playerId)}">
      <span class="lrow__pos">${top ? `${icon('laurels-trophy')}<b>${r.position}</b>` : `<b>${r.position}</b>`}</span>
      ${portrait({ ...r.avatar, role: 'boss' }, { size: 56, slot: 'ledger', lazy: r.position > 12, extra: 'lrow__face' })}
      <span class="lrow__who"><b class="lrow__name">${esc(r.name)}${r.isYou ? ' <em class="you">You</em>' : ''}</b>
        <span class="lrow__rank">${icon(rankIcon(r.rankIndex || 0))}${esc(r.rankTitle)}</span></span>
      <span class="lrow__crew" title="Crew">${icon('meeple-group')}<b>${r.crew}</b></span>
      <span class="lrow__score"><small>Empire</small><b>${esc(formatMoney(r.score))}</b></span>
    </a>
  </li>`;
}

export const ledgerView = {
  id: 'ledger',
  title: 'The Ledger',
  enter() { fetchRemote('ledger'); },
  render({ frame = '' } = {}) {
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
        right: you ? `<div class="mypos">${icon('laurels-trophy')}<span>Your seat</span><b>#${you.position}</b><em>of ${data.total.toLocaleString('en-US')}</em></div>` : '',
        bare: frame === 'phone'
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
  render({ now, frame = '' }) {
    const data = remote('wire', '', 15_000);
    const err = remoteError('wire');
    const meId = store.me?.playerId || '';
    let body;
    if (!data) body = err ? empty('hazard-sign', 'The line is dead', 'Could not reach The Wire. Try again in a moment.') : '<div class="loading">Tuning in…</div>';
    else if (!data.items.length) body = empty('newspaper', 'Quiet night', 'Nothing on The Wire yet. Make some news.');
    else body = `<ul class="wires wires--page">${data.items.map((it) => wireItem(it, now, { meId })).join('')}</ul>`;
    // In the phone the app header carries the title: the refresh is a small icon at the end of the kicker line.
    const head = frame === 'phone'
      ? `<div class="wire__bar"><p class="kicker">Port Carmine after dark</p>
          <button class="btn btn--ghost btn--sm btn--icon" type="button" data-act="wire-refresh" aria-label="Refresh The Wire" title="Refresh">${icon('radio-tower')}</button></div>`
      : pageHead('The Wire', {
        kicker: 'Port Carmine after dark',
        ic: 'newspaper',
        sub: 'Arrivals, promotions, heists, vice and bloodshed, busts and raids, as the street tells it.',
        right: `<button class="btn btn--ghost btn--sm" type="button" data-act="wire-refresh">${icon('radio-tower')}Refresh</button>`
      });
    return `<div class="view view--wire" data-focus="wire">
      ${head}
      <div class="newsprint">${body}</div>
    </div>`;
  }
};

registerActions({
  'wire-refresh': () => fetchRemote('wire')
});

