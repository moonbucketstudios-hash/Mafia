// Hideout dashboard: boss hero, your hideout (scene, the next one, saving toward it, Move in), what the next rank
// unlocks, active operations, crew summary, consigliere tip, recent personal log and The Wire.
import { ROLES, ROLE_ORDER, HIRE_ROLES, GAME, OPS, FRONTS, PAYROLL, UPGRADES, LEGEND, HIDEOUT, RANKS, VICE_RESPECT } from '/shared/data.js';
import { CONSIGLIERE_TIPS, NPCS } from '/shared/content.js';
import { crewStatus, hideoutInfo, rankTitle, rankIcon, roleCount, theHideout, hasPhone, upgradeCost, isStoryMember, bedsUsed, viceOpen } from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion } from '../util.js';
import { icon, medal, portrait, npcPortrait, sectionHead, empty, bar, hideoutScene } from '../ui.js';
import { store, notify, economyAt, hideoutSeenLevel, hideoutNews } from '../store.js';
import { remote } from '../remote.js';
import { liveMoney, isZeroMoney } from '../live.js';
import { act, registerActions } from '../actions.js';
import { runRow, logItem, wireItem, sceneMood } from './common.js';
import { workRoute } from './ops.js';
import { nowRail } from '../play/rail.js';
import { blockerExtras } from '../play/kinds/index.js';

function pickTip(v, now) {
  const s = v.state;
  const phone = hasPhone(s);
  const conds = {
    heat: (s.heat || 0) >= 50,
    jail: !!(s.jail && s.jail.until > now),
    nophone: !phone,
    nocrew: !s.crew.length,
    nofront: !Object.values(s.fronts || {}).some((f) => f.level > 0),
    richstash: s.stash > Math.max(1000, s.clean * 3),
    any: true
  };
  // Before the burner the Consigliere talks about the burner (and heat and jail): crew and fronts come later.
  const order = phone ? ['jail', 'heat', 'nocrew', 'richstash', 'nofront'] : ['jail', 'heat', 'nophone'];
  const tips = CONSIGLIERE_TIPS || [];
  for (const w of order) {
    if (!conds[w]) continue;
    const list = tips.filter((t) => t.when === w);
    if (list.length) return list[Math.floor(now / 90_000) % list.length];
  }
  const any = tips.filter((t) => !t.when || t.when === 'any' || (conds[t.when] && (phone || order.includes(t.when))));
  if (!any.length) return { text: 'Keep your books clean and your crew paid.' };
  return any[Math.floor(now / 90_000) % any.length];
}

// neg: a cost shown as a minus (value is positive); loss: a signed value that went below zero (the net).
function bookRow(label, ic, value, { neg = false, loss = false, strong = false } = {}) {
  const zero = Math.abs(value) < 0.5;
  return `<li class="${cls('books__row', strong && 'books__row--net', zero && 'is-zero')}">${icon(ic)}<span>${esc(label)}</span>
    <b class="${cls((neg || loss) && !zero && 'neg')}">${zero ? '—' : esc(formatMoney(neg ? -value : value, { sign: true }))}<small>/h</small></b></li>`;
}

// ───────────────────────────── your hideout ─────────────────────────────
// A move-in plays as a short scene swap: the old place fades out under the new one, which settles in from a slight
// push-in with a flash of light. It plays only on the device that pressed Move in: a move made elsewhere (another
// tab or phone) is picked up silently by the next sync, and a fresh visit never fakes one.
const ARRIVE_MS = 1600;
let seenHideout = { id: '', level: 0, from: 0, until: 0 };
/** The level this tab is moving out of while its Move in request is in flight, else 0. */
let movingFrom = 0;

/** The level you just moved out of while the swap plays, else 0. */
function arrivingFrom(level) {
  const id = store.me?.playerId || '';
  const now = Date.now();
  if (seenHideout.id !== id) seenHideout = { id, level, from: 0, until: 0 };
  else if (level > seenHideout.level && movingFrom && movingFrom === seenHideout.level) {
    seenHideout = { id, level, from: seenHideout.level, until: now + ARRIVE_MS };
    movingFrom = 0;
  } else if (level !== seenHideout.level) seenHideout = { id, level, from: 0, until: 0 };
  return now < seenHideout.until ? seenHideout.from : 0;
}

function hideoutPanel(v, now) {
  const s = v.state;
  const h = v.derived.hideout;
  const nx = hideoutInfo(h.level + 1);
  const cost = h.nextCost;
  const cash = economyAt(now).cash;
  const short = cash < cost;
  const beds = nx.crewCap - h.crewCap;
  const slot = nx.opSlots > h.opSlots;
  const mood = sceneMood(s, now);
  const from = arrivingFrom(h.level);
  // The scene box keeps one key across levels, so a move-in morphs it in place: the old picture (same data-pk, so
  // the same DOM node) is re-classed to fade out and the new one is inserted over it.
  // The glow pulses only while this offer is news (not seen yet, or first seen in the last half minute); on later
  // visits a ready panel just sits lit.
  const news = !short && (hideoutSeenLevel() < h.level + 1 || hideoutNews(h.level + 1));
  return `<section class="${cls('panel hq', short && 'is-short', from && 'is-arriving', news && 'is-news')}" id="hq" tabindex="-1" data-cost="${cost}" data-hq-next="${h.level + 1}" data-key="hq" aria-labelledby="hq-title">
    <div class="${cls('hideout-scene', from && 'is-arriving')}" data-level="${h.level}" data-key="scene" role="img" aria-label="${esc(`Your hideout: ${theHideout(h.name)}`)}">
      ${from ? hideoutScene(from, { mood, slot: 'hq', extra: 'scene-art--out' }) : ''}
      ${hideoutScene(h.level, { mood, slot: 'hq' })}
      <span class="hideout-scene__lvl" data-key="lvl-${h.level}" aria-hidden="true">${icon(h.icon)}<span class="hideout-scene__your">Your hideout ·</span>Lv ${h.level}</span>
    </div>
    <div class="hq__body">
      <div class="hq__now">
        <span class="kicker">${icon('family-house')}Your hideout · Level ${h.level}</span>
        <h2 class="hq__name" id="hq-title">${esc(h.name)}</h2>
        <p class="hq__stats">
          <span>${icon('fedora-crew')}<b>${bedsUsed(s)} / ${h.crewCap}</b> beds</span>
          <span>${icon('stopwatch')}<b>${h.opSlots}</b> job slot${h.opSlots > 1 ? 's' : ''}</span>
        </p>
      </div>
      <div class="hq__next">
        <div class="hq__nexthead">
          <div class="hq__thumb" aria-hidden="true">
            ${hideoutScene(nx.level, { slot: 'next' })}
            ${nx.level > HIDEOUT.names.length ? `<span class="hq__thumbtier">${esc(nx.name.split(' ').pop())}</span>` : ''}
            ${medal(nx.icon, { size: 'sm', extra: 'hq__thumbmedal' })}
          </div>
          <div class="hq__nexttext">
            <span class="kicker">Next · Level ${nx.level}</span>
            <h3>${esc(nx.name)}</h3>
            <p class="hq__gains">
              <span class="gain">${icon('fedora-crew')}+${beds} beds</span>
              ${slot ? `<span class="gain">${icon('stopwatch')}+1 job slot</span>` : ''}
            </p>
          </div>
        </div>
        <div class="hq__buy">
          <div class="hq__goal">
            <div class="hq__goalhead">
              <span class="hq__ready">${icon('checked-shield')}Ready to move</span>
              <span class="hq__left"><b data-goal-left="${cost}">${esc(formatMoney(Math.max(0, Math.ceil(cost - cash))))}</b> to go</span>
              <span class="hq__cost">Move-in <b>${esc(formatMoney(cost))}</b></span>
            </div>
            <span class="bar bar--cash hq__bar" data-goal="${cost}" role="progressbar" aria-label="Cash toward the move-in cost" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(Math.min(1, cash / cost) * 100)}"><i style="width:${(Math.min(1, cash / cost) * 100).toFixed(2)}%"></i></span>
          </div>
          <button class="btn btn--primary hq__move" type="button" data-act="hideout-up" data-cost="${cost}">${icon('family-house')}Move in</button>
        </div>
      </div>
    </div>
  </section>`;
}

// ───────────────────────────── next unlocks ─────────────────────────────
// The rank whose respect gets Roxie to talk business (VICE_RESPECT): until she gives her word the Vice jobs open on it.
const ROXIE_RANK = RANKS.findIndex((r) => r.respect >= VICE_RESPECT);

/**
 * What reaching `rank` opens, one of each kind first (a job, a role, a front, gear, payroll), then the rest. Before
 * Roxie's word the Vice jobs are not a rank's to give: her rank lists "Roxie's word" instead.
 */
function unlocksAt(rank, roxieGaveWord) {
  const chip = (ic, name, kind) => ({ ic, name, kind });
  const jobs = OPS.filter((o) => o.rank === rank && (roxieGaveWord || o.cat !== 'vice')).map((o) => chip(o.icon, o.name, 'Job'));
  if (!roxieGaveWord && rank === ROXIE_RANK) jobs.unshift(chip('high-heel', "Roxie's word", 'Nightlife'));
  const kinds = [
    jobs,
    HIRE_ROLES.filter((r) => ROLES[r].rank === rank).map((r) => chip(ROLES[r].icon, ROLES[r].name, 'Crew')),
    FRONTS.filter((f) => f.rank === rank).map((f) => chip(f.icon, f.name, 'Front')),
    Object.values(UPGRADES).filter((u) => u.rank === rank).map((u) => chip(u.icon, u.name, 'Gear')),
    Object.values(PAYROLL).filter((p) => p.rank === rank).map((p) => chip(p.icon, p.name, 'Payroll'))
  ];
  const out = [];
  for (let i = 0; kinds.some((k) => i < k.length); i++) for (const k of kinds) if (i < k.length) out.push(k[i]);
  return out;
}

// The panel shows this many unlocks; a rank that opens more (Hustler and Soldier open ten) ends on "+N more".
const UNLOCKS_SHOWN = 6;
let unlocksOpenFor = -1; // the rank whose full list was opened with "+N more"

function unlocksPanel(v) {
  const r = v.derived.rank;
  const next = r.index + 1;
  const need = Math.max(0, Math.ceil(r.next - v.state.respect));
  const items = unlocksAt(next, viceOpen(v.state));
  const legendBonus = Math.round(GAME.rankPayoutBonus * 100);
  // one spare slot is not worth a "+1 more": the cap only bites when at least two would hide
  const cut = unlocksOpenFor === next || items.length <= UNLOCKS_SHOWN + 1 ? items.length : UNLOCKS_SHOWN;
  const hidden = items.slice(cut);
  const more = hidden.length
    ? `<li class="unlock unlock--more"><button type="button" data-act="unlocks-more" aria-label="${esc(`Show ${hidden.length} more: ${hidden.map((u) => u.name).join(', ')}`)}">+${hidden.length} more</button></li>`
    : '';
  const body = items.length
    ? `<ul class="unlocks" id="nextup-list" tabindex="-1">${items.slice(0, cut).map((u) => `<li class="unlock" data-key="u-${esc(u.kind)}-${esc(u.name)}">${medal(u.ic, { size: 'xs' })}<span class="unlock__name">${esc(u.name)}</span><em class="unlock__kind">${esc(u.kind)}</em></li>`).join('')}${more}</ul>`
    : `<p class="unlocks__legend">${icon(LEGEND.icon)}<span>Nothing left to unlock. Every ${esc(LEGEND.title)} tier adds <b>+${legendBonus}%</b> to every payout, and the city still keeps score.</span></p>`;
  return `<section class="panel nextup" data-key="nextup">
    ${sectionHead(items.length ? 'Next unlocks' : 'Beyond the top', {
      ic: rankIcon(next),
      sub: `<b>${esc(formatNumber(need))}</b> respect to <b>${esc(rankTitle(next))}</b>`
    })}
    ${bar(r.progress, { extra: 'nextup__bar', label: `Respect toward ${rankTitle(next)}` })}
    ${body}
  </section>`;
}

/** "#/hideout/move" (Crew → Upgrade hideout) scrolls to and focuses the hideout panel once per visit. */
let focusPanel = false;

/**
 * How far to scroll so the panel sits just under the sticky status bar; on a screen too short for the whole panel,
 * a little further, so Move in clears the bottom tab bar (the scene's top then tucks under the status bar).
 */
function panelScroll(panel) {
  const top = (document.getElementById('statusbar')?.getBoundingClientRect().bottom || 0) + 12;
  const tb = document.getElementById('tabbar');
  const tbr = tb?.getBoundingClientRect();
  const bottom = (tb && tbr.height && getComputedStyle(tb).display !== 'none' ? tbr.top : innerHeight) - 12;
  let dy = panel.getBoundingClientRect().top - top;
  const btn = panel.querySelector('.hq__move');
  if (btn) dy = Math.max(dy, btn.getBoundingClientRect().bottom - bottom);
  return dy;
}

export default {
  id: 'hideout',
  title: 'Hideout',
  enter(params) { focusPanel = params[0] === 'move'; },
  afterRender(root) {
    if (!focusPanel) return;
    focusPanel = false;
    const panel = root.querySelector('#hq');
    if (!panel) return;
    panel.focus({ preventScroll: true });
    // Scroll once the page has settled: web fonts still loading reflow the hero above (a fallback name can wrap), and
    // the view's entrance slide would otherwise be counted into the scroll target.
    const settle = [document.fonts?.ready, ...(root.querySelector('.view')?.getAnimations?.() || []).map((a) => a.finished)];
    Promise.allSettled(settle.filter(Boolean)).then(() => requestAnimationFrame(() => {
      if (panel.isConnected) window.scrollBy({ top: panelScroll(panel), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }));
  },
  render({ view: v, now }) {
    const s = v.state;
    const d = v.derived;
    const m = d.mods;
    const ready = s.active.filter((r) => r.endsAt <= now + 500).length;
    const tip = pickTip(v, now);
    const consig = NPCS.consigliere || { name: 'The Consigliere', title: '' };
    const top = remote('ledgerTop');
    const total = top?.total;
    const wire = remote('wire');
    // Before the burner the crew card becomes the way to one (Two-Tone's counter); everything else links to its page.
    const phone = hasPhone(s);
    const work = workRoute(v);

    // crew by role
    const byRole = {};
    for (const mm of s.crew) {
      const b = (byRole[mm.role] ||= { n: 0, idle: 0 });
      b.n++;
      if (crewStatus(mm, now) === 'idle') b.idle++;
    }
    const roles = ROLE_ORDER.filter((r) => byRole[r]);
    const crewIdle = s.crew.filter((mm) => !isStoryMember(mm) && crewStatus(mm, now) === 'idle').length;

    // The books sit in the hero on wider screens. On phones the hero stays short so your hideout shows on the first
    // screen, and the books follow as their own card further down (CSS shows one copy or the other).
    const books = (extra) => `
        <div class="${cls('books', extra)}">
          <h2 class="books__title">${icon('black-book')}The books <small>per hour</small></h2>
          <ul>
            ${bookRow('Street earnings', 'powder-bag', m.dirtyPerHour)}
            ${bookRow('Front income', 'shop', m.cleanPerHour)}
            ${bookRow('Wages', 'expense', m.wagesPerHour, { neg: true })}
            ${bookRow('Payroll upkeep', 'envelope', m.upkeepPerHour, { neg: true })}
            ${bookRow('Net', 'coins-pile', m.netPerHour, { strong: true, loss: m.netPerHour < 0 })}
          </ul>
          <p class="books__wash">${icon('washing-machine')}Laundering <b class="${cls(m.launderPerHour < 0.5 && 'is-zero')}">${esc(formatMoney(m.launderPerHour))}</b>/h dirty → clean</p>
        </div>`;

    const hero = `
      <section class="hero" data-focus="hideout">
        <div class="hero__blinds" aria-hidden="true"></div>
        <div class="hero__face">${portrait({ ...s.avatar, role: 'boss' }, { size: 240, slot: 'hero', mood: s.heat >= 75 ? 'hot' : undefined })}
          <span class="hero__rank">${medal(d.rank.icon, { size: 'sm' })}<b>${esc(d.rank.title)}</b></span></div>
        <div class="hero__main">
          <span class="kicker">${icon(d.hideout.icon)} ${esc(d.hideout.name)} · ${esc(GAME.city)}</span>
          <h1 class="hero__name">${esc(s.name)}</h1>
          <div class="hero__value">
            <span class="hero__label">Empire value${d.empire.crewMult > 1 ? ` <em class="hero__mult" title="Every crew member on the books adds ${Math.round(GAME.crewScoreBonus * 100)}% to the whole empire">· crew bonus ×${d.empire.crewMult.toFixed(2)}</em>` : ''}</span>
            <b class="hero__num" data-live="empire">${esc(formatMoney(d.empire.total))}</b>
          </div>
          <div class="hero__chips">
            <a class="pill pill--pos" href="#/ledger">${icon('laurels-trophy')}<span>${d.position ? `#${d.position}` : '—'}${total ? ` <em>of ${total.toLocaleString('en-US')}</em>` : ''} on The Ledger</span></a>
            <span class="pill">${icon('fedora-crew')}<span>${bedsUsed(s)} / ${d.hideout.crewCap} crew</span></span>
            <span class="pill">${icon('stopwatch')}<span>${s.active.length} / ${d.hideout.opSlots} jobs<span class="hero__more"> running</span></span></span>
          </div>
          <dl class="hero__split">
            <div><dt>Cash</dt><dd class="${cls(isZeroMoney(economyAt(now).cash) && 'is-zero')}" data-live="cash">${esc(liveMoney(d.empire.cash))}</dd></div>
            <div><dt>Crew</dt><dd>${esc(formatMoney(d.empire.crew))}</dd></div>
            <div><dt>Fronts</dt><dd>${esc(formatMoney(d.empire.fronts))}</dd></div>
            <div><dt>Property</dt><dd>${esc(formatMoney(d.empire.property))}</dd></div>
          </dl>
        </div>
        ${books('books--hero')}
      </section>`;

    const ops = `
      <section class="panel dash__ops">
        ${sectionHead('On the clock', {
          ic: 'stopwatch',
          sub: `${s.active.length} of ${d.hideout.opSlots} slot${d.hideout.opSlots > 1 ? 's' : ''} in use`,
          // The full card lives at the top of Operations: running jobs link there.
          right: ready > 1 ? `<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect-all">${icon('coins-pile')}Collect all (${ready})</button>`
            : s.active.length ? `<a class="btn btn--ghost btn--sm" href="${work}">${icon('stopwatch')}Operations</a>`
            : `<a class="btn btn--ghost btn--sm" href="${work}">${icon('pistol-gun')}Plan a job</a>`
        })}
        ${s.active.length ? `<div class="runs">${s.active.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runRow(r, v, now)).join('')}</div>`
          : empty('pistol-gun', 'Nothing on the clock', 'Idle hands make no money. Pick a job and put it in motion.', `<a class="btn btn--primary" href="${work}">${icon('pistol-gun')}Find work</a>`)}
      </section>`;

    // Jail and laying low have no banner here; when a play kind has something to do about them (a call from County),
    // it gets a slim one: jail's at the top of the page (a boss in County can do nothing else, so it is the first thing
    // he sees), laying low's over the rail.
    const blocked = [
      s.jail && s.jail.until > now && { which: 'jail', ic: 'handcuffs', title: 'You are sitting in County.', bad: true },
      s.layLowUntil && s.layLowUntil > now && { which: 'laylow', ic: 'shadow-follower', title: 'Laying low.' }
    ].filter(Boolean).map((b) => ({ ...b, extra: blockerExtras(b.which, v, now) })).filter((b) => b.extra);
    const bannerOf = (b) => `<div class="${cls('banner banner--play', b.bad && 'banner--bad')}" data-key="hb-${b.which}">${medal(b.ic, { size: 'md', tone: b.bad ? 'ember' : '' })}<div><b>${esc(b.title)}</b><div class="banner__extra">${b.extra}</div></div></div>`;
    const jailHtml = blocked.filter((b) => b.which === 'jail').map(bannerOf).join('');
    const blockHtml = blocked.filter((b) => b.which !== 'jail').map(bannerOf).join('');

    const tipCard = `
      <section class="panel tip">
        ${npcPortrait('consigliere', { size: 112, extra: 'tip__face' })}
        <div class="tip__body">
          <span class="kicker">${esc(consig.title || 'The Consigliere')} · ${esc(consig.name)}</span>
          <p class="tip__text">“${esc(tip.text)}”</p>
        </div>
      </section>`;

    const burnerCost = upgradeCost('burners', 0);
    const cashNow = economyAt(now).cash;
    const crew = !phone ? `
      <section class="panel dash__crew dash__burner">
        ${sectionHead('Get a burner', { ic: 'smartphone', sub: 'No phone, no crew. Nobody hires a stranger they cannot call.' })}
        <div class="burner-goal">
          <div class="burner-goal__head"><span class="burner-goal__left"><b data-goal-left="${burnerCost}">${esc(formatMoney(Math.max(0, Math.ceil(burnerCost - cashNow))))}</b> to go</span><span class="burner-goal__ready">${icon('checked-shield')}Two-Tone is waiting</span><span class="burner-goal__cost">Burner <b>${esc(formatMoney(burnerCost))}</b></span></div>
          <span class="bar bar--cash" data-goal="${burnerCost}" role="progressbar" aria-label="Cash toward a burner" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(Math.min(1, cashNow / burnerCost) * 100)}"><i style="width:${(Math.min(1, cashNow / burnerCost) * 100).toFixed(2)}%"></i></span>
          <a class="btn btn--ghost btn--block" href="#/phone" data-cost="${burnerCost}">${icon('smartphone')}Two-Tone's counter</a>
        </div>
      </section>` : `
      <section class="panel dash__crew">
        ${sectionHead('The crew', { ic: 'fedora-crew', sub: `${s.crew.length} on the books · ${crewIdle} idle`, right: `<a class="btn btn--ghost btn--sm" href="#/crew/recruit">${icon('team-upgrade')}Recruit</a>` })}
        ${roles.length ? `<ul class="roles">${roles.map((r) => `
          <li class="roles__item">${medal(ROLES[r].icon, { size: 'md' })}<span class="roles__count">${byRole[r].n}</span>
            <span class="roles__name">${esc(roleCount(r, byRole[r].n))}</span>
            <span class="roles__idle">${ROLES[r].story ? esc(ROLES[r].status || '') : `${byRole[r].idle} idle`}</span></li>`).join('')}</ul>`
          : `<p class="muted pad">You are a crew of one. Lookouts keep you out of jail; dealers earn while you sleep.</p>`}
      </section>`;

    const logs = `
      <section class="panel dash__logs">
        ${sectionHead('Recent business', { ic: 'quill-ink', right: '<a class="link" href="#/dossier">Full log</a>' })}
        <ul class="logs">${s.log.slice(0, 7).map((e) => logItem(e, now)).join('')}</ul>
      </section>`;

    const meId = store.me?.playerId || '';
    const wireHtml = `
      <section class="panel dash__wire">
        ${sectionHead('The Wire', { ic: 'newspaper', right: '<a class="link" href="#/wire">All news</a>' })}
        ${wire?.items ? `<ul class="wires">${wire.items.slice(0, 6).map((it) => wireItem(it, now, { meId })).join('')}</ul>` : '<p class="muted pad">Tuning in…</p>'}
      </section>`;

    return `<div class="view view--hideout">
      ${jailHtml}
      ${hero}
      ${hideoutPanel(v, now)}
      <div class="grid-2 dash">
        <div class="col">${ops}${blockHtml}${nowRail(v, now)}${books('books--solo')}${logs}</div>
        <div class="col">${unlocksPanel(v)}${tipCard}${crew}${wireHtml}</div>
      </div>
    </div>`;
  }
};

registerActions({
  // "+N more" opens the whole list for this rank; focus moves to the list, since the button itself goes away
  'unlocks-more': () => {
    unlocksOpenFor = (store.view?.derived.rank.index ?? -2) + 1;
    notify();
    document.getElementById('nextup-list')?.focus({ preventScroll: true });
  },
  'hideout-up': async (el) => {
    const level = store.view?.state.hideout || 1;
    // The server refuses the move if this tab is behind (moved on another device), and the toast names the place
    // the server actually moved you into.
    const moved = (data) => hideoutInfo(data.view?.state.hideout || level + 1);
    movingFrom = level;
    const ok = await act('/hideout/upgrade', { level }, { btn: el, success: (data) => `You moved into ${theHideout(moved(data).name)}.`, successIcon: (data) => moved(data).icon });
    movingFrom = 0;
    // Short of the next move-in, the button disables itself and would drop keyboard focus on the page: hand it to
    // the panel, whose label now names the new place.
    const a = document.activeElement;
    if (ok && (!a || a === document.body || a.disabled)) document.getElementById('hq')?.focus({ preventScroll: true });
  }
});
