// Hideout dashboard: boss hero, empire value, hourly books, active operations, crew summary, consigliere tip,
// recent personal log and The Wire.
import { ROLES, ROLE_ORDER, GAME } from '/shared/data.js';
import { CONSIGLIERE_TIPS, NPCS } from '/shared/content.js';
import { crewStatus } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls } from '../util.js';
import { icon, medal, portrait, npcPortrait, sectionHead, empty } from '../ui.js';
import { store } from '../store.js';
import { remote } from '../remote.js';
import { liveMoney } from '../live.js';
import { runRow, logItem, wireItem } from './common.js';

function pickTip(v, now) {
  const s = v.state;
  const conds = {
    heat: (s.heat || 0) >= 50,
    jail: !!(s.jail && s.jail.until > now),
    nocrew: !s.crew.length,
    nofront: !Object.values(s.fronts || {}).some((f) => f.level > 0),
    richstash: s.stash > Math.max(1000, s.clean * 3),
    any: true
  };
  const order = ['jail', 'heat', 'nocrew', 'richstash', 'nofront'];
  const tips = CONSIGLIERE_TIPS || [];
  for (const w of order) {
    if (!conds[w]) continue;
    const list = tips.filter((t) => t.when === w);
    if (list.length) return list[Math.floor(now / 90_000) % list.length];
  }
  const any = tips.filter((t) => !t.when || t.when === 'any' || conds[t.when]);
  if (!any.length) return { text: 'Keep your books clean and your crew paid.' };
  return any[Math.floor(now / 90_000) % any.length];
}

function bookRow(label, ic, value, { neg = false, strong = false } = {}) {
  const zero = Math.abs(value) < 0.5;
  return `<li class="${cls('books__row', strong && 'books__row--net', zero && 'is-zero')}">${icon(ic)}<span>${esc(label)}</span>
    <b class="${cls(neg && !zero && 'neg')}">${zero ? '—' : esc(formatMoney(neg ? -value : value, { sign: true }))}<small>/h</small></b></li>`;
}

export default {
  id: 'hideout',
  title: 'Hideout',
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

    // crew by role
    const byRole = {};
    for (const mm of s.crew) {
      const b = (byRole[mm.role] ||= { n: 0, idle: 0 });
      b.n++;
      if (crewStatus(mm, now) === 'idle') b.idle++;
    }
    const roles = ROLE_ORDER.filter((r) => byRole[r]);
    const crewIdle = s.crew.filter((mm) => crewStatus(mm, now) === 'idle').length;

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
            <span class="pill">${icon('meeple-group')}<span>${s.crew.length} / ${d.hideout.crewCap} crew</span></span>
            <span class="pill">${icon('stopwatch')}<span>${s.active.length} / ${d.hideout.opSlots} jobs running</span></span>
          </div>
          <dl class="hero__split">
            <div><dt>Cash</dt><dd data-live="cash">${esc(liveMoney(d.empire.cash))}</dd></div>
            <div><dt>Crew</dt><dd>${esc(formatMoney(d.empire.crew))}</dd></div>
            <div><dt>Fronts</dt><dd>${esc(formatMoney(d.empire.fronts))}</dd></div>
            <div><dt>Property</dt><dd>${esc(formatMoney(d.empire.property))}</dd></div>
          </dl>
        </div>
        <div class="books">
          <h2 class="books__title">${icon('black-book')}The books <small>per hour</small></h2>
          <ul>
            ${bookRow('Street earnings', 'powder-bag', m.dirtyPerHour)}
            ${bookRow('Front income', 'shop', m.cleanPerHour)}
            ${bookRow('Wages', 'expense', m.wagesPerHour, { neg: true })}
            ${bookRow('Payroll upkeep', 'envelope', m.upkeepPerHour, { neg: true })}
            ${bookRow('Net', 'coins-pile', m.netPerHour, { strong: true })}
          </ul>
          <p class="books__wash">${icon('washing-machine')}Laundering <b>${esc(formatMoney(m.launderPerHour))}</b>/h dirty → clean</p>
        </div>
      </section>`;

    const ops = `
      <section class="panel">
        ${sectionHead('On the clock', {
          ic: 'stopwatch',
          sub: `${s.active.length} of ${d.hideout.opSlots} slot${d.hideout.opSlots > 1 ? 's' : ''} in use`,
          right: ready > 1 ? `<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect-all">${icon('coins-pile')}Collect all (${ready})</button>` : `<a class="btn btn--ghost btn--sm" href="#/ops">${icon('pistol-gun')}Plan a job</a>`
        })}
        ${s.active.length ? `<div class="runs">${s.active.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runRow(r, v, now)).join('')}</div>`
          : empty('pistol-gun', 'Nothing on the clock', 'Idle hands make no money. Pick a job and put it in motion.', `<a class="btn btn--primary" href="#/ops">${icon('pistol-gun')}Find work</a>`)}
      </section>`;

    const tipCard = `
      <section class="panel tip">
        ${npcPortrait('consigliere', { size: 112, extra: 'tip__face' })}
        <div class="tip__body">
          <span class="kicker">${esc(consig.title || 'The Consigliere')} · ${esc(consig.name)}</span>
          <p class="tip__text">“${esc(tip.text)}”</p>
        </div>
      </section>`;

    const crew = `
      <section class="panel">
        ${sectionHead('The crew', { ic: 'meeple-group', sub: `${s.crew.length} on the books · ${crewIdle} idle`, right: `<a class="btn btn--ghost btn--sm" href="#/crew/recruit">${icon('team-upgrade')}Recruit</a>` })}
        ${roles.length ? `<ul class="roles">${roles.map((r) => `
          <li class="roles__item">${medal(ROLES[r].icon, { size: 'md' })}<span class="roles__count">${byRole[r].n}</span>
            <span class="roles__name">${esc(ROLES[r].name)}${byRole[r].n > 1 ? 's' : ''}</span>
            <span class="roles__idle">${byRole[r].idle} idle</span></li>`).join('')}</ul>`
          : `<p class="muted pad">You are a crew of one. Lookouts keep you out of jail; dealers earn while you sleep.</p>`}
      </section>`;

    const logs = `
      <section class="panel">
        ${sectionHead('Recent business', { ic: 'quill-ink', right: '<a class="link" href="#/dossier">Full log</a>' })}
        <ul class="logs">${s.log.slice(0, 7).map((e) => logItem(e, now)).join('')}</ul>
      </section>`;

    const meId = store.me?.playerId || '';
    const wireHtml = `
      <section class="panel">
        ${sectionHead('The Wire', { ic: 'newspaper', right: '<a class="link" href="#/wire">All news</a>' })}
        ${wire?.items ? `<ul class="wires">${wire.items.slice(0, 6).map((it) => wireItem(it, now, { meId })).join('')}</ul>` : '<p class="muted pad">Tuning in…</p>'}
      </section>`;

    return `<div class="view view--hideout">
      ${hero}
      <div class="grid-2">
        <div class="col">${ops}${logs}</div>
        <div class="col">${tipCard}${crew}${wireHtml}</div>
      </div>
    </div>`;
  }
};
