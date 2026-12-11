// Dossier (your own file, opened from your portrait: stats, sound, log, credits, sign out) and public dossiers of
// other bosses (#/player/<id>, under the Ledger tab). The Settings panel is shared with the phone's Settings app
// (settingsPanel).
import { GAME, ROLES, ROLE_ORDER, FRONTS } from '/shared/data.js';
import { rankIcon, hideoutInfo, roleCount, theHideout, hasPhone } from '/shared/formulas.js';
import { formatMoney, formatNumber, formatDuration, timeAgo } from '/shared/format.js';
import { esc, cls } from '../util.js';
import { icon, medal, portrait, pageHead, sectionHead, empty, bar, hideoutScene } from '../ui.js';
import { store } from '../store.js';
import { remote, remoteError, fetchRemote } from '../remote.js';
import { registerActions } from '../actions.js';
import { musicControls } from '../music.js';
import { sfxControls } from '../sfx.js';
import { tipsQuietToggle } from '../play/tips-quiet.js';
import { logItem, sceneMood } from './common.js';

const FRONT_BY_ID = Object.fromEntries(FRONTS.map((f) => [f.id, f]));

/**
 * Empire value split. Shares are of the base (cash + crew + fronts + property); the total on top also carries the
 * crew multiplier (every member on the books adds GAME.crewScoreBonus to the whole empire), shown as its own row.
 */
function breakdown(b) {
  const parts = [
    ['Cash', 'money-stack', b.cash || 0],
    ['Crew', 'fedora-crew', b.crew || 0],
    ['Fronts', 'shop', b.fronts || 0],
    ['Property', 'family-house', b.property || 0]
  ];
  const t = Math.max(1, parts.reduce((s, p) => s + p[2], 0));
  const mult = b.crewMult || 1;
  const bonus = mult > 1
    ? `<li class="split__mult">${icon('team-upgrade')}<span class="split__label">Crew bonus</span><span class="split__note">+${Math.round((mult - 1) * 100)}% on everything</span><b>×${mult.toFixed(2)}</b></li>`
    : '';
  return `<ul class="split">${parts.map(([label, ic, val]) => `
    <li>${icon(ic)}<span class="split__label">${label}</span>${bar(val / t, { tone: 'bone' })}<b>${esc(formatMoney(val))}</b></li>`).join('')}${bonus}</ul>`;
}

function statTile(label, value, ic, tone = '') {
  return `<div class="${cls('tile', tone && `tile--${tone}`)}">${icon(ic)}<span>${esc(label)}</span><b>${value}</b></div>`;
}

const date = (t) => new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

/**
 * "Known residence": a surveillance print of the boss's hideout (public/js/hideouts.js), taped into the file.
 * mood: 'raid' when the place is crawling with cops (jail, Blazing heat or worse), 'dawn' while lying low.
 */
function residence(level, name, ic, mood, slot) {
  return `<figure class="file__home">
    <div class="file__print" role="img" aria-label="${esc(`Surveillance photo of ${theHideout(name)}`)}">${hideoutScene(level, { mood, slot })}<span class="file__tape" aria-hidden="true"></span></div>
    <figcaption>${icon(ic)}<span>Known residence</span><b>${esc(name)}</b></figcaption>
  </figure>`;
}

/** Sound, street tips and account (the Dossier's panel, and the body of the phone's Settings app). */
export function settingsPanel({ id = 'settings', head = true } = {}) {
  return `<section class="panel settings" id="${id}" ${head ? `aria-labelledby="${id}-title"` : 'aria-label="Sound, street tips and account"'}>
            ${head ? `<div class="section-head">${medal('settings-knobs', { size: 'sm' })}<div class="section-head__text"><h2 id="${id}-title">Settings</h2><p>Sound, street tips and account</p></div></div>` : ''}
            <div class="settings__group">
              <h3 class="settings__title">${icon('saxophone')}Sound</h3>
              <p class="settings__note">An original jazz track, “Smooth Criminals”, plays on a loop.<span class="kbd-hint"> Shortcut: <kbd>M</kbd>.</span></p>
              ${musicControls()}
              ${sfxControls()}
            </div>
            <div class="settings__group">
              <h3 class="settings__title">${icon('robber-hand')}Street tips</h3>
              <p class="settings__note">Quiet: a new tip neither buzzes nor shows its pill beside your phone. Its card still shows on Operations and in the Hideout.</p>
              <div class="sound sound--tips">${tipsQuietToggle({ extra: 'btn btn--ghost music-btn--wide', text: true })}</div>
            </div>
            <div class="settings__group">
              <h3 class="settings__title">${icon('exit-door')}Account</h3>
              <div class="settings__actions">
                <button class="btn btn--ghost btn--sm" type="button" data-act="signout">${icon('exit-door')}Sign out</button>
                <button class="btn btn--quiet btn--sm" type="button" data-act="signout-all">${icon('padlock')}Sign out everywhere</button>
              </div>
            </div>
          </section>`;
}

export const dossierView = {
  id: 'dossier',
  title: 'Dossier',
  render({ view: v, now }) {
    const s = v.state;
    const d = v.derived;
    const st = s.stats;
    const ops = st.opsSuccess + st.opsBotched + st.busts;
    const rate = ops ? Math.round((st.opsSuccess / ops) * 100) : 0;
    return `<div class="view view--dossier">
      <section class="file">
        <div class="file__tab">${icon('open-folder')}Confidential · PCPD Organized Crime</div>
        <div class="file__inner">
          <div class="file__photo">${portrait({ ...s.avatar, role: 'boss' }, { size: 200, slot: 'dossier' })}<span class="file__clip" aria-hidden="true"></span></div>
          <div class="file__body">
            <span class="kicker">Subject</span>
            <h1 class="file__name">${esc(s.name)}</h1>
            <p class="file__type">${medal(d.rank.icon, { size: 'xs' })}${esc(d.rank.title)} · ${esc(d.hideout.name)} · On file since ${esc(date(s.createdAt))}</p>
            <dl class="file__facts">
              <div><dt>Empire value</dt><dd data-live="empire">${esc(formatMoney(d.empire.total))}</dd></div>
              <div><dt>Ledger position</dt><dd>${d.position ? `#${d.position}` : '—'}</dd></div>
              <div><dt>Respect</dt><dd title="${esc(formatNumber(Math.floor(s.respect)))}">${esc(formatNumber(Math.floor(s.respect)))}</dd></div>
              <div><dt>Best empire</dt><dd>${esc(formatMoney(st.bestScore || 0))}</dd></div>
            </dl>
            ${hasPhone(s) ? `<div class="file__actions">
              <a class="btn btn--ghost btn--sm" href="#/player/${encodeURIComponent(store.me?.playerId || '')}">${icon('id-card')}Public dossier</a>
            </div>` : ''}
          </div>
          ${residence(d.hideout.level, d.hideout.name, d.hideout.icon, sceneMood(s, now), 'dossier')}
          <span class="file__stamp" aria-hidden="true">${st.busts ? 'KNOWN ASSOCIATE' : 'NO RECORD'}</span>
        </div>
      </section>

      <div class="grid-2 dossier-grid">
        <div class="col">
          <section class="panel">
            ${sectionHead('The record', { ic: 'archive-research' })}
            <div class="tiles">
              ${statTile('Jobs started', st.opsStarted.toLocaleString('en-US'), 'pistol-gun')}
              ${statTile('Clean jobs', `${st.opsSuccess.toLocaleString('en-US')} <small>${rate}%</small>`, 'checked-shield')}
              ${statTile('Gone sideways', st.opsBotched.toLocaleString('en-US'), 'broken-skull')}
              ${statTile('Busted', st.busts.toLocaleString('en-US'), 'handcuffs', st.busts ? 'bad' : '')}
              ${statTile('Federal raids', st.raids.toLocaleString('en-US'), 'siren', st.raids ? 'bad' : '')}
              ${statTile('Time inside', esc(formatDuration(st.jailSeconds)), 'imprisoned')}
              ${statTile('Earned on jobs', esc(formatMoney(st.earned)), 'money-stack')}
              ${statTile('Seized by police', esc(formatMoney(st.seized)), 'police-badge', st.seized ? 'bad' : '')}
              ${statTile('Wages paid', esc(formatMoney(st.wagesPaid)), 'expense')}
              ${statTile('Bribes paid', esc(formatMoney(st.bribesPaid)), 'envelope')}
              ${statTile('Encounters', st.eventsSeen.toLocaleString('en-US'), 'candlestick-phone')}
              ${statTile('Crew on the books', String(s.crew.length), 'fedora-crew')}
            </div>
          </section>
          <section class="panel">
            ${sectionHead('What the empire is worth', { ic: 'coins-pile' })}
            ${breakdown(d.empire)}
          </section>
        </div>
        <div class="col">
          ${settingsPanel()}
          <section class="panel">
            ${sectionHead('The log', { ic: 'quill-ink', sub: `Last ${s.log.length} entries` })}
            <ul class="logs logs--long">${s.log.map((e) => logItem(e, now)).join('')}</ul>
          </section>
        </div>
      </div>

      <section class="panel credits" id="credits">
        ${sectionHead('Credits', { ic: 'scroll-unfurled', sub: `${esc(GAME.name)} is an original game. These people made parts of it possible.` })}
        <div class="credits__grid">
          <div>
            <h3>${icon('gun-rose')}Icons</h3>
            <p>Game icons from <a href="https://game-icons.net" target="_blank" rel="noopener noreferrer">game-icons.net</a> by
              <a href="https://lorcblog.blogspot.com" target="_blank" rel="noopener noreferrer">Lorc</a>,
              <a href="https://delapouite.com" target="_blank" rel="noopener noreferrer">Delapouite</a> and
              <a href="https://game-icons.net/about.html#authors" target="_blank" rel="noopener noreferrer">contributors</a>,
              used under <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">CC BY 3.0</a>. Recoloured for this game.</p>
          </div>
          <div>
            <h3>${icon('quill-ink')}Fonts</h3>
            <p>Playfair Display (Claus Eggers Sørensen), Oswald (Vernon Adams, Kalapi Gajjar, Cyreal), Special Elite (Astigmatic) and Inter (Rasmus Andersson), self-hosted under the
              <a href="https://openfontlicense.org" target="_blank" rel="noopener noreferrer">SIL Open Font License 1.1</a>.</p>
          </div>
          <div>
            <h3>${icon('saxophone')}Music</h3>
            <p>“Smooth Criminals”, an original track supplied by the game's owner and made with Suno. All rights reserved by the owner.</p>
            <p>The sound effects are original, synthesized in code for this game.</p>
          </div>
          <div>
            <h3>${icon('two-shadows')}Characters</h3>
            <p>Every portrait and every hideout in ${esc(GAME.city)} is drawn procedurally for this game. Names, story and characters are original.</p>
          </div>
        </div>
      </section>
    </div>`;
  }
};

export const playerView = {
  id: 'player',
  title: 'Dossier',
  /** Esc goes back to the rankings. */
  parentRoute: () => '#/ledger',
  enter(params) { if (params[0]) fetchRemote('player', params[0]); },
  render({ params, now }) {
    const id = params[0] || '';
    const data = remote('player', id, 30_000);
    const err = remoteError('player', id);
    if (!data) {
      if (!err) return '<div class="view view--player"><div class="loading">Pulling the file…</div></div>';
      // Only a 404 means "nobody by that name"; anything else is the line, not the file.
      const missing = err.status === 404 || err.status === 400;
      return `<div class="view view--player">${missing
        ? empty('magnifying-glass', 'No file on that name', err.message || 'Nobody by that name in this city.', '<a class="btn btn--ghost" href="#/ledger">Back to The Ledger</a>')
        : empty('radio-tower', 'Could not pull the file', 'The line to the records room went dead. Try again in a moment.',
          `<div class="empty__actions"><button class="btn btn--primary" type="button" data-act="player-retry" data-id="${esc(id)}">${icon('radio-tower')}Try again</button><a class="btn btn--ghost" href="#/ledger">Back to The Ledger</a></div>`)}</div>`;
    }
    const p = data.profile;
    const isMe = p.playerId === store.me?.playerId;
    const roles = ROLE_ORDER.filter((r) => p.crewByRole?.[r]);
    const fronts = (p.fronts || []).filter((f) => FRONT_BY_ID[f.id]);
    const heat = p.heatLevel || { label: 'Cold', id: 'cold' };
    // No in-page back link: the Ledger's sub-page bar (Rankings | The Wire) sits right above the file.
    return `<div class="view view--player">
      <section class="file">
        <div class="file__tab">${icon('open-folder')}Public dossier${isMe ? ' · You' : ''}</div>
        <div class="file__inner">
          <div class="file__photo">${portrait({ ...p.avatar, role: 'boss' }, { size: 200, slot: 'profile' })}<span class="file__clip" aria-hidden="true"></span></div>
          <div class="file__body">
            <span class="kicker">#${p.position || '—'} on The Ledger</span>
            <h1 class="file__name">${esc(p.name)}</h1>
            <p class="file__type">${medal(rankIcon(p.rankIndex || 0), { size: 'xs' })}${esc(p.rankTitle)} · ${p.hideout ? `${esc(p.hideout.name)} (Lv ${p.hideout.level})` : ''} · <span class="${cls('heatword', `heatword--${heat.id}`)}">${esc(heat.label)} heat</span></p>
            <dl class="file__facts">
              <div><dt>Empire value</dt><dd>${esc(formatMoney(p.score))}</dd></div>
              <div><dt>Crew</dt><dd>${p.crewCount}</dd></div>
              <div><dt>Joined</dt><dd>${esc(date(p.joinedAt))}</dd></div>
              <div><dt>Last seen</dt><dd>${esc(timeAgo(p.lastActive, now))}</dd></div>
            </dl>
          </div>
          ${p.hideout ? residence(p.hideout.level, p.hideout.name, p.hideout.icon || hideoutInfo(p.hideout.level).icon, ['blazing', 'federal'].includes(heat.id) ? 'raid' : 'night', 'profile') : ''}
          <span class="file__stamp" aria-hidden="true">${p.stats.busts ? 'KNOWN ASSOCIATE' : 'NO RECORD'}</span>
        </div>
      </section>
      <div class="grid-2">
        <div class="col">
          <section class="panel">${sectionHead('What the empire is worth', { ic: 'coins-pile' })}${breakdown(p.breakdown)}</section>
          <section class="panel">${sectionHead('The record', { ic: 'archive-research' })}
            <div class="tiles tiles--4">
              ${statTile('Clean jobs', p.stats.opsSuccess.toLocaleString('en-US'), 'checked-shield')}
              ${statTile('Busted', p.stats.busts.toLocaleString('en-US'), 'handcuffs', p.stats.busts ? 'bad' : '')}
              ${statTile('Raids', p.stats.raids.toLocaleString('en-US'), 'siren', p.stats.raids ? 'bad' : '')}
              ${statTile('Earned', esc(formatMoney(p.stats.earned)), 'money-stack')}
            </div></section>
        </div>
        <div class="col">
          <section class="panel">${sectionHead('Known associates', { ic: 'fedora-crew', sub: `${p.crewCount} on the books` })}
            ${roles.length ? `<ul class="roles">${roles.map((r) => `<li class="roles__item">${medal(ROLES[r].icon, { size: 'md' })}<span class="roles__count">${p.crewByRole[r]}</span><span class="roles__name">${esc(roleCount(r, p.crewByRole[r]))}</span></li>`).join('')}</ul>` : '<p class="muted pad">Works alone. For now.</p>'}
          </section>
          <section class="panel">${sectionHead('Businesses', { ic: 'shop', sub: `${fronts.length} front${fronts.length === 1 ? '' : 's'}` })}
            ${fronts.length ? `<ul class="biz">${fronts.map((f) => `<li>${medal(FRONT_BY_ID[f.id].icon, { size: 'sm' })}<span class="biz__name">${esc(FRONT_BY_ID[f.id].name)}</span><b>Lv ${f.level}</b></li>`).join('')}</ul>` : '<p class="muted pad">No legitimate business. Yet.</p>'}
          </section>
        </div>
      </div>
    </div>`;
  }
};

registerActions({
  'player-retry': (el) => {
    el.classList.add('is-busy');
    fetchRemote('player', el.dataset.id || '');
  }
});
