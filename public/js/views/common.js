// Building blocks shared by several views: crew status, role badges, running-op rows, log and Wire entries, the
// mood of a hideout scene.
import { ROLES } from '/shared/data.js';
import { OPS_BY_ID, crewStatus, crewDisplayName } from '/shared/formulas.js';
import { formatDuration, timeAgo } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, medal, portrait, bar } from '../ui.js';
import { runExtras } from '../play/kinds/index.js';

/**
 * Mood of a hideout scene (hideoutSceneSVG): police lights while you are inside or the heat is Blazing or worse,
 * a pale dawn while you lie low, night otherwise.
 */
export function sceneMood(s, now) {
  if ((s.jail && s.jail.until > now) || (s.heat || 0) >= 75) return 'raid';
  if (s.layLowUntil && s.layLowUntil > now) return 'dawn';
  return 'night';
}

export const ROLE_TONE = { lookout: '', dealer: '', muscle: '', driver: '', gunrunner: '', cook: '', accountant: '', lawyer: 'bone', hacker: '', triggerman: 'ember', courtesan: 'bone' };

export function roleBadge(role, { short = false } = {}) {
  const r = ROLES[role];
  if (!r) return '';
  return `<span class="role">${icon(r.icon)}<span>${esc(short ? r.name.slice(0, 4) : r.name)}</span></span>`;
}

/** Status chip for a crew member (idle / busy / jailed / hurt) with a live countdown where it applies. */
export function statusChip(m, view, now) {
  const st = crewStatus(m, now);
  if (st === 'jailed') return `<span class="cstat cstat--jailed">${icon('handcuffs')}Jailed <span data-cd="${m.jailUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="…">${clock((m.jailUntil - now) / 1000)}</span></span>`;
  if (st === 'busy') {
    const run = view.state.active.find((r) => r.runId === m.runId);
    const op = run && OPS_BY_ID[run.opId];
    if (run && run.endsAt > now) return `<span class="cstat cstat--busy" title="${esc(op?.name || 'On a job')}">${icon('stopwatch')}On a job <span data-cd="${run.endsAt}" data-cd-fmt="clock" data-cd-done="done">${clock((run.endsAt - now) / 1000)}</span></span>`;
    return `<span class="cstat cstat--busy">${icon('stopwatch')}Job done</span>`;
  }
  if (st === 'hurt') return `<span class="cstat cstat--hurt">${icon('bandage-roll')}Laid up <span data-cd="${m.hurtUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="…">${clock((m.hurtUntil - now) / 1000)}</span></span>`;
  if (ROLES[m.role]?.onRetainer) return `<span class="cstat cstat--idle">${icon('scales')}On retainer</span>`;
  // Story crew (ROLES[role].story) keep their own hours: never "Idle", never on a job.
  if (ROLES[m.role]?.story) return `<span class="cstat cstat--idle">${icon(ROLES[m.role].icon)}${esc(ROLES[m.role].status || 'Her own hours')}</span>`;
  return `<span class="cstat cstat--idle">${icon('hand-ok')}Idle</span>`;
}

export function moodFor(m, now) {
  const st = crewStatus(m, now);
  if (st === 'jailed') return 'jailed';
  if (st === 'hurt') return 'hurt';
  return undefined;
}

export function nameHtml(m) {
  const first = esc(m.name.split(' ')[0]);
  const last = esc(m.name.split(' ').slice(1).join(' '));
  return m.nick ? `${first} <q>${esc(m.nick)}</q> ${last}` : esc(m.name);
}

/**
 * A running operation row (hideout + ops page). The play kinds can put something on its right (Work It's button and
 * round pips): it takes the place of the "2 min job" text, or sits before Collect on a finished job.
 */
export function runRow(run, view, now, { compact = false } = {}) {
  const op = OPS_BY_ID[run.opId] || { name: 'Old business', icon: 'briefcase', cat: 'street' };
  const done = run.endsAt <= now + 500;
  const extra = runExtras(run, view, now);
  const extraHtml = extra ? `<div class="run__extra">${extra}</div>` : '';
  const crew = run.crew.map((id) => view.state.crew.find((m) => m.id === id)).filter(Boolean);
  const faces = crew.slice(0, 4).map((m) => portrait(m, { size: 40, slot: 'run', extra: 'run__face', label: crewDisplayName(m) })).join('');
  const more = crew.length > 4 ? `<span class="run__more">+${crew.length - 4}</span>` : '';
  const p = done ? 1 : Math.max(0, Math.min(1, (now - run.startedAt) / Math.max(1, run.endsAt - run.startedAt)));
  return `<div class="${cls('run', done && 'is-done', compact && 'run--compact')}" data-key="run-${esc(run.runId)}">
    ${medal(op.icon, { size: compact ? 'sm' : 'md', tone: done ? 'ember' : '' })}
    <div class="run__body">
      <div class="run__top"><b class="run__name">${esc(op.name)}</b>
        <span class="run__time">${done ? '<span class="run__ready">Ready</span>' : `${icon('stopwatch')}<span data-cd="${run.endsAt}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">${clock((run.endsAt - now) / 1000)}</span>`}</span></div>
      <span class="${cls('bar', 'bar--run', done && 'is-done')}" ${done ? '' : `data-prog="${run.startedAt}:${run.endsAt}"`} role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p * 100)}"><i style="width:${(p * 100).toFixed(2)}%"></i></span>
      ${crew.length && !compact ? `<div class="run__crew">${faces}${more}</div>` : ''}
    </div>
    ${done
      ? `${extraHtml}<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect" data-run="${esc(run.runId)}">${icon('receive-money')}Collect</button>`
      : extraHtml || `<span class="run__eta">${esc(formatDuration(run.time || (run.endsAt - run.startedAt) / 1000))} job</span>`}
  </div>`;
}

const LOG_ICONS = { op: 'money-stack', bust: 'handcuffs', raid: 'siren', crew: 'two-shadows', front: 'shop', upgrade: 'gears', event: 'envelope', rank: 'star-medal', wage: 'expense', jail: 'imprisoned', system: 'quill-ink' };
export function logItem(e, now) {
  const bad = e.kind === 'bust' || e.kind === 'raid' || e.kind === 'wage';
  return `<li class="${cls('log', bad && 'log--bad')}">${icon(LOG_ICONS[e.kind] || 'quill-ink')}<span class="log__text">${esc(e.text)}</span><time data-ago="${e.t}">${esc(timeAgo(e.t, now))}</time></li>`;
}

const WIRE_ICONS = { join: 'suitcase', rank: 'star-medal', heist: 'robber-mask', bust: 'handcuffs', raid: 'siren', front: 'shop', event: 'newspaper', leader: 'crown', crew: 'two-shadows', vice: 'high-heel', blood: 'bleeding-wound' };
const WIRE_LABEL = { join: 'New face', rank: 'Promotion', heist: 'Heist', bust: 'Busted', raid: 'Raid', front: 'Business', event: 'Word on the street', leader: 'New #1', crew: 'Crew', vice: 'After dark', blood: 'Blood on the street' };
export const WIRE_KIND_LABEL = (kind) => WIRE_LABEL[kind] || 'The Wire';
const WIRE_HOT = new Set(['raid', 'bust', 'leader', 'blood']);
export const wireHot = (kind) => WIRE_HOT.has(kind);
export const wireIcon = (kind) => WIRE_ICONS[kind] || 'newspaper';

/** A Wire item; it links to the boss's public dossier (#/player/<id>; `link: false` for plain text). */
export function wireItem(it, now, { meId = '', link = true } = {}) {
  const hot = wireHot(it.kind);
  const inner = `${medal(WIRE_ICONS[it.kind] || 'newspaper', { size: 'sm', tone: hot ? 'ember' : '' })}
    <span class="wire__body"><span class="wire__kicker">${esc(WIRE_LABEL[it.kind] || 'The Wire')}${it.playerId && it.playerId === meId ? ' · <em>you</em>' : ''}</span>
    <span class="wire__text">${esc(it.text)}</span></span>
    <time class="wire__time" data-ago="${it.t}">${esc(timeAgo(it.t, now))}</time>`;
  return it.playerId && link
    ? `<li data-key="w${esc(it.id)}"><a class="${cls('wire', hot && 'wire--hot')}" href="#/player/${encodeURIComponent(it.playerId)}">${inner}</a></li>`
    : `<li data-key="w${esc(it.id)}"><div class="${cls('wire', hot && 'wire--hot')}">${inner}</div></li>`;
}

export function crewMini(m, now) {
  return portrait(m, { size: 48, slot: 'mini', mood: moodFor(m, now), label: crewDisplayName(m) });
}

export { bar };
