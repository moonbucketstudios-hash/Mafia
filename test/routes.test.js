// Routing after the restructure: the five sections (Hideout · Ops · Crew · Business · Ledger), the phone as the
// handset in your pocket with six apps (the Black Market is one again), every old address redirecting to where its page lives now, and every link
// pointing at a current route.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { aliasOf, textHref } from '../public/js/routes.js';
import { PHONE_TEXTS, TUTORIAL } from '../shared/content.js';
import { CATEGORIES } from '../shared/data.js';

const ROOT = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const hash = (h) => h.replace(/^#\/?/, '').split('/').filter(Boolean);
const clientFiles = () => [
  ...readdirSync(join(ROOT, 'public/js')).filter((f) => f.endsWith('.js')).map((f) => `public/js/${f}`),
  ...readdirSync(join(ROOT, 'public/js/views')).filter((f) => f.endsWith('.js')).map((f) => `public/js/views/${f}`)
];

describe('routes: old addresses redirect', () => {
  test('the phone apps that became pages land on those pages', () => {
    assert.equal(aliasOf(hash('#/phone/jobs')), '#/ops');
    assert.equal(aliasOf(hash('#/phone/jobs/drugs')), '#/ops/drugs');
    assert.equal(aliasOf(hash('#/phone/jobs/street')), '#/ops/street');
    assert.equal(aliasOf(hash('#/phone/crew')), '#/crew');
    assert.equal(aliasOf(hash('#/phone/crew/recruit')), '#/phone/recruits', 'inside the phone, recruiting stays a phone app');
    assert.equal(aliasOf(hash('#/phone/fronts')), '#/fronts');
    assert.equal(aliasOf(hash('#/phone/ledger')), '#/ledger');
    assert.equal(aliasOf(hash('#/phone/ledger/abc123')), '#/player/abc123');
  });

  test('the Street and the older tabs land on Operations, Fronts and the Ledger', () => {
    assert.equal(aliasOf(hash('#/street')), '#/ops/street');
    assert.equal(aliasOf(hash('#/business')), '#/fronts');
    assert.equal(aliasOf(hash('#/crew/anything')), '#/crew');
    assert.equal(aliasOf(hash('#/player')), '#/ledger', 'a dossier without a name goes to the rankings');
  });

  test('recruiting outside the phone lands on the Crew page\'s Recruit tab', () => {
    for (const h of ['#/crew/recruits', '#/crew/recruit/abc', '#/recruit', '#/recruits', '#/recruits/abc']) {
      assert.equal(aliasOf(hash(h)), '#/crew/recruit', h);
    }
    assert.equal(aliasOf(hash('#/crew/recruit')), null, 'the tab is a current route');
    assert.equal(aliasOf(hash('#/phone/recruits')), null, 'and so is the phone app');
  });

  test('current routes and the phone apps that stayed are left alone', () => {
    for (const h of ['#/hideout', '#/ops', '#/ops/heists', '#/crew', '#/crew/recruit', '#/fronts', '#/market', '#/ledger', '#/wire',
      '#/player/abc', '#/dossier', '#/phone', '#/phone/msgs', '#/phone/msgs/ferro', '#/phone/recruits', '#/phone/market',
      '#/phone/wire', '#/phone/contacts', '#/phone/settings']) {
      assert.equal(aliasOf(hash(h)), null, h);
    }
  });

  test('the Black Market is a phone app again, and still a Business page', () => {
    assert.equal(aliasOf(hash('#/phone/market')), null, 'no longer redirected to the page');
    assert.equal(aliasOf(hash('#/phone/market/anything')), '#/phone/market');
    assert.equal(aliasOf(hash('#/market')), null, 'the page stays');
    assert.equal(textHref('market'), '#/phone/market', "a text's button opens the app (texts are read in the phone)");
    const phone = read('public/js/views/phone.js');
    assert.match(phone, /case 'market': return \{ view: marketApp, params: \[\] \};/);
    const market = read('public/js/views/market.js');
    assert.match(market, /export const marketApp = \{[\s\S]*?marketBody\(v, now, \{ frame: 'phone' \}\)/, 'the app reuses the page renderer');
    assert.match(market, /export default \{[\s\S]*?marketBody\(v, now, \{ frame: 'page' \}\)/);
    assert.match(phone, /statusChips\(v, now, \{ prefix: 'pc', lowHref: '#\/phone\/market' \}\)/, "the phone's Laying low chip opens the app");
  });

  test('ids in old dossier links are kept, encoded', () => {
    assert.equal(aliasOf(['phone', 'ledger', 'a b/c']), '#/player/a%20b%2Fc');
  });

  test('main.js routes through aliasOf and has a view for every place a redirect lands', () => {
    const main = read('public/js/main.js');
    assert.match(main, /import \{ aliasOf \} from '\.\/routes\.js'/);
    assert.match(main, /const alias = aliasOf\(hashParts\(\)\);\s*if \(alias\) history\.replaceState\(null, '', alias\);/);
    const views = main.slice(main.indexOf('const VIEWS = {'), main.indexOf('};', main.indexOf('const VIEWS = {')));
    for (const v of ['hideout', 'ops', 'crew', 'fronts', 'market', 'ledger', 'wire', 'player', 'phone', 'dossier']) {
      assert.match(views, new RegExp(`\\b${v}\\b`), v);
    }
    assert.doesNotMatch(views, /\bstreet\b/, 'the Street is a racket on Operations, not a page');
  });
});

describe('routes: the navigation', () => {
  const shell = read('public/js/shell.js');
  const nav = shell.slice(shell.indexOf('export const NAV = ['), shell.indexOf('];', shell.indexOf('export const NAV = [')));

  test('five tabs, in order: Hideout · Ops · Crew · Business · Ledger, with the fedora for the crew', () => {
    const ids = [...nav.matchAll(/\{\s*id: '([a-z]+)'/g)].map((m) => m[1]);
    assert.deepEqual(ids, ['hideout', 'ops', 'crew', 'business', 'ledger']);
    assert.match(nav, /id: 'ops', label: 'Operations', short: 'Ops'/);
    assert.match(nav, /id: 'crew', label: 'Crew', icon: 'fedora-crew'/);
    assert.match(nav, /id: 'business'[^\n]*routes: \['fronts', 'market'\]/);
    assert.match(nav, /id: 'ledger'[^\n]*routes: \['ledger', 'wire', 'player'\]/);
    assert.doesNotMatch(nav, /phone/, 'the phone is not a tab');
  });

  test('the phone is the handset in your pocket (and a rail entry), not a status-bar icon; a text buzzes both', () => {
    assert.match(shell, /<div class="pocket" id="pocket"><\/div>/, 'the pocket sits after the tab bar');
    assert.doesNotMatch(shell, /sb-phone|phoneBtn/, 'no tiny button in the status bar');
    assert.match(shell, /\$\{pos\}\s*\$\{musicToggle/, 'the position chip, then the music');
    assert.match(shell, /class="\$\{cls\('rail__link rail__link--phone'[^`]*isBuzzing\(\) && 'is-buzzing'\)\}" href="#\/phone" data-key="nav-phone" data-sfx="open"/);
    assert.match(shell, /badge badge--hot[^`]*\$\{unread > 99 \? '99\+' : unread\}/);
    assert.match(read('public/js/pocket.js'), /<a class="\$\{cls\('hs'[^`]*href="#\/phone" data-key="hs" data-focus="phone" data-sfx="open"/);
    const phone = read('public/js/views/phone.js');
    assert.match(phone, /\} else buzzPhone\(fresh\);/, 'off the phone, new texts buzz it');
  });

  test('the phone remembers the page it was opened over and goes back there', () => {
    assert.match(shell, /if \(route !== 'phone'\) back = \{ hash: location\.hash/);
    const phone = read('public/js/views/phone.js');
    assert.match(phone, /return app \? parentOf\(app, sub\)\.href : phoneReturn\(\)\.href;/, 'Esc on the home screen');
    assert.match(phone, /class="pstrip__back" href="\$\{r\.href\}"/, 'a visible way back, in the status strip');
  });

  test('the phone holds six apps; the rest are pages', () => {
    const phone = read('public/js/views/phone.js');
    const apps = phone.slice(phone.indexOf('export const APPS'), phone.indexOf('};', phone.indexOf('export const APPS')));
    assert.deepEqual([...apps.matchAll(/^\s{2}([a-z]+): \{/gm)].map((m) => m[1]), ['msgs', 'recruits', 'market', 'wire', 'contacts', 'settings']);
  });
});

describe('routes: every link points at a current place', () => {
  test('no client file links to a retired address', () => {
    const retired = /#\/(street\b|phone\/(jobs|crew|fronts|ledger)\b)/;
    for (const f of clientFiles()) {
      if (f === 'public/js/routes.js') continue; // the redirect table
      const lines = read(f).split('\n');
      lines.forEach((l, i) => assert.doesNotMatch(l, retired, `${f}:${i + 1}`));
    }
  });

  test("every text's button leads somewhere, and a racket names a real one", () => {
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const t of PHONE_TEXTS) {
      if (!t.app) continue;
      const href = textHref(t.app, t.cat);
      assert.ok(href, `${t.id}: ${t.app}`);
      assert.equal(aliasOf(hash(href)), null, `${t.id} links to a current route (${href})`);
      if (t.cat) assert.ok(cats.has(t.cat), `${t.id}: ${t.cat}`);
      assert.doesNotMatch(t.text + (t.label || ''), /\bJobs\b/, `${t.id} still says Jobs`);
    }
    assert.equal(textHref('ops', 'heists'), '#/ops/heists');
    assert.equal(textHref('jobs'), '#/ops');
    assert.equal(textHref('recruits'), '#/phone/recruits');
    assert.equal(textHref('contacts'), '#/phone/contacts');
    assert.equal(textHref('nowhere'), '');
  });

  test('the tutorial points at the Ops tab and the phone in your pocket, and ends on the Street racket', () => {
    assert.equal(TUTORIAL.find((s) => /Start on the street/.test(s.text)).focus, 'operations');
    assert.equal(TUTORIAL[TUTORIAL.length - 1].focus, 'phone');
    const shell = read('public/js/shell.js');
    assert.match(shell, /focus: 'operations street'/);
    assert.match(read('public/js/pocket.js'), /data-key="hs" data-focus="phone"/, 'the handset is the spotlight target');
    assert.doesNotMatch(shell, /data-key="nav-phone" data-focus/, 'and only the handset: one target per key');
    assert.match(read('public/js/dialogue.js'), /location\.hash = '#\/ops\/street'/);
  });

  test('recruiting is the Crew page\'s Recruit tab (and still a phone app); running jobs link to the card on Ops', () => {
    const crew = read('public/js/views/crew.js');
    assert.doesNotMatch(crew, /recruit-call|Find recruits/, 'no big card sending you off to the phone');
    assert.match(crew, /tabOf\(params\) === 'recruit'/);
    // Every link to recruiting outside the phone goes to the tab; inside the phone, to the app.
    for (const f of clientFiles()) {
      if (f === 'public/js/routes.js' || f === 'public/js/views/phone.js') continue;
      read(f).split('\n').forEach((l, i) => assert.doesNotMatch(l, /href="#\/phone\/recruits"/, `${f}:${i + 1}`));
    }
    assert.match(read('public/js/views/hideout.js'), /href="#\/crew\/recruit"/);
    assert.match(read('public/js/views/ops.js'), /href="#\/crew\/recruit"/);
    const ops = read('public/js/views/ops.js');
    // the clock first: hero, then On the clock (or its slim idle line), then the rackets
    const order = ['${pageHead(\'Operations\'', '${clockCard}', '<nav class="cats"'].map((k) => ops.indexOf(k));
    assert.ok(order.every((n) => n > 0) && order[0] < order[1] && order[1] < order[2], 'On the clock sits above the racket tiles');
    assert.match(ops, /Nothing on the clock<\/b> — pick a job below/);
    assert.match(read('public/js/views/phone.js'), /class="wdg w-2x2 wdg--jobs" href="#\/ops"/);
    assert.match(read('public/js/views/hideout.js'), /s\.active\.length \? `<a class="btn btn--ghost btn--sm" href="\$\{work\}">/);
  });
});
