// The phone's home screen (public/js/views/phone.js), rendered from real views: two pages that slide over a fixed dock,
// the apps first (icons only, with shortcuts to the pages outside the phone) and the widgets on the second page, the
// page dots, the badges, and the Black Market back among the apps.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { load, src, storage } from './client-env.js';

const { newState, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const { PHONE_TEXTS } = await load('shared/content.js');
const { store } = await load('public/js/store.js');
const phone = await load('public/js/views/phone.js');

/** A booted phone with the boot texts unread, at `respect`. */
function view({ respect = 70 } = {}) {
  const s = newState({ respect, stash: 5000 });
  s.upgrades.burners = 1;
  const boot = PHONE_TEXTS.filter((t) => t.when === 'boot').map((t) => t.id);
  s.phone = { booted: T0, got: Object.fromEntries(boot.map((id, i) => [id, T0 + i * 1000])), read: {} };
  const v = buildView(s, T0);
  store.view = v;
  storage.clear();
  return { v, unread: boot.length };
}
const render = (v, params = []) => phone.default.render({ view: v, now: T0, params });
/** The markup between two markers (a page of the pager, the dock). */
const between = (h, a, b) => h.slice(h.indexOf(a), b ? h.indexOf(b, h.indexOf(a)) : undefined);

after(() => phone.default.leave());

describe('the phone home: apps first, widgets on the second page', () => {
  test('page 1 holds only app icons: the shortcuts to the pages, then The Wire and Contacts', () => {
    const { v } = view();
    const h = render(v);
    const apps = between(h, '<section class="hpage hpage--apps"', '<section class="hpage hpage--widgets"');
    assert.match(apps, /aria-label="Apps, page 1 of 2"/);
    assert.doesNotMatch(apps, /class="wdg/, 'no widget on the apps page');
    const ids = [...apps.matchAll(/data-key="app-([a-z]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids, phone.HOME_GRID);
    assert.deepEqual(ids, ['hideout', 'ops', 'fronts', 'ledger', 'wire', 'contacts']);
    // shortcuts open the pages (and put the phone away); apps stay in the phone
    assert.match(apps, /<a class="app-ic app-ic--page app--ops" href="#\/ops" data-key="app-ops" data-sfx="close" aria-label="Operations: opens the page">/);
    assert.match(apps, /<a class="app-ic app-ic--page app--fronts" href="#\/fronts"/);
    assert.match(apps, /<a class="app-ic app--wire" href="#\/phone\/wire" data-key="app-wire" data-app="wire"/);
    // every icon is named under its tile
    assert.equal(apps.match(/class="app-ic__label"/g).length, ids.length);
  });

  test('page 2 holds the widgets: Recruits, On the clock, Messages, The Wire', () => {
    const { v } = view();
    const h = render(v);
    const w = between(h, '<section class="hpage hpage--widgets"', '<div class="hdots"');
    assert.match(w, /aria-label="Widgets, page 2 of 2"/);
    for (const k of ['w-recruits', 'w-jobs', 'w-msgs', 'w-wire']) assert.match(w, new RegExp(`data-key="${k}"`), k);
    assert.doesNotMatch(w, /class="app-ic/, 'no icons on the widgets page');
  });

  test('the dock: Messages, Recruits, Black Market, Settings, named, with their badges, outside the pager', () => {
    const { v, unread } = view();
    const h = render(v);
    const dock = between(h, '<nav class="dock"', '</nav>');
    assert.ok(h.indexOf('<nav class="dock"') > h.indexOf('<div class="hdots"'), 'the dock stays put while the pages move');
    assert.deepEqual([...dock.matchAll(/data-key="app-([a-z]+)"/g)].map((m) => m[1]), ['msgs', 'recruits', 'market', 'settings']);
    assert.match(dock, /<a class="app-ic app--market" href="#\/phone\/market" data-key="app-market" data-app="market" aria-label="Black Market">/);
    assert.match(dock, /<span class="app-ic__label" aria-hidden="true">Black Market<\/span>/);
    assert.match(dock, new RegExp(`aria-label="Messages, ${unread} new"[\\s\\S]*?<span class="badge" aria-hidden="true">${unread}</span>`));
    const n = v.state.recruits.list.length;
    assert.ok(n > 0);
    assert.match(dock, new RegExp(`aria-label="Recruits, ${n} new"[\\s\\S]*?<span class="badge" aria-hidden="true">${n}</span>`));
  });

  test('the way off the phone is in the status strip where the clock sits, like a phone showing the app you came from', () => {
    const { v } = view();
    const h = render(v);
    const strip = between(h, '<header class="pstrip"', '</header>');
    assert.match(strip, /^<header class="pstrip" data-key="ph-strip">/, 'the strip is not hidden from a screen reader: it holds a link');
    assert.match(strip, /<a class="pstrip__back" href="#\/hideout" data-key="ph-away" data-sfx="close" aria-label="Put the phone away: back to Hideout"><svg class="pstrip__tri"[^>]*aria-hidden="true">[\s\S]*?<\/svg><span>Hideout<\/span><\/a>/);
    assert.doesNotMatch(strip, /data-clock/, 'it takes the clock\'s place');
    assert.match(strip, /<span class="pstrip__right" aria-hidden="true">/);
    assert.doesNotMatch(h, /phome__back|phome__top/, 'no pill over the icons');
    assert.ok(h.indexOf('pstrip__back') < h.indexOf('<section class="phome"'), 'first in the tab order');
    // in an app the clock is back, and the navigation bar's chevron goes home
    const app = between(render(v, ['settings']), '<header class="pstrip"', '</header>');
    assert.match(app, /<span class="pstrip__time" data-clock data-key="ph-clock" aria-hidden="true">/);
    assert.doesNotMatch(app, /pstrip__back/);
  });

  test('the Messages widget counts the unread texts in a pill that fits (the word "new" only where there is room)', () => {
    const { v, unread } = view();
    const w = between(render(v), 'data-key="w-msgs"', '</a>');
    assert.match(w, new RegExp(`<span class="wdg__head"><svg[\\s\\S]*?</svg><span class="wdg__name">Messages</span><b class="wmsg__n">${unread}<span class="wmsg__new"> new</span></b></span>`));
    const css = src('public/css/phone.css');
    assert.match(css, /\.wdg__head b \{ flex: none;/, 'the pill never shrinks');
    assert.match(css, /\.wdg__name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; \}/);
    assert.match(css, /@container \(max-width: 179px\) \{ \.wmsg__new \{ display: none; \} \}/);
  });

  test('two page dots, buttons that go to their page; the first is lit', () => {
    const { v } = view();
    const h = render(v);
    const dots = [...h.matchAll(/<button class="(hdot[^"]*)" type="button" data-act="home-page" data-page="(\d)"[^>]*aria-label="([^"]+)"/g)];
    assert.deepEqual(dots.map((d) => [d[1], d[2], d[3]]), [['hdot is-on', '0', 'Page 1 of 2: Apps'], ['hdot', '1', 'Page 2 of 2: Widgets']]);
    assert.match(h, /data-page="0"[^>]*aria-current="true"/);
  });

  test('the pager scrolls a page at a time, the dots follow it, and it is remembered while the phone is out', () => {
    const js = src('public/js/views/phone.js');
    const css = src('public/css/phone.css');
    assert.match(css, /\.hpager \{[^}]*overflow-x: auto;[^}]*scroll-snap-type: x mandatory;/);
    assert.match(css, /\.hpage \{[^}]*scroll-snap-align: start; scroll-snap-stop: always;/);
    assert.match(js, /pager\.addEventListener\('scroll', onPagerScroll, \{ passive: true \}\)/, 'the dots follow the scroll');
    assert.match(js, /pager\.addEventListener\('pointerdown', onPagerDown\)/, 'a mouse drags the pages');
    assert.match(js, /e\.key !== 'ArrowLeft' && e\.key !== 'ArrowRight'/, 'the arrow keys page');
    assert.match(js, /'home-page': \(el\) => goHomePage\(/, 'the dots are buttons');
    assert.match(js, /leave\(\) \{[\s\S]*?homePage = 0;/, 'putting the phone away resets the page');
    assert.match(js, /if \(homePage\) pager\.scrollLeft = homePage \* pager\.clientWidth;/, 'a fresh home screen comes back on the page it was on');
  });

  test('closing an app leaves its ghost, which lands on the icon as the icon (its spot, size, corners and colours)', () => {
    const { v } = view();
    render(v);
    phone.default.enter(['market']);
    render(v, ['market']);
    phone.default.enter([]); // Back: the market closes into its icon
    const h = render(v);
    assert.match(h, /class="phone phone--home ph-in--close"/);
    assert.match(h, /<div class="ph-ghost" aria-hidden="true" data-key="ph-ghost"><\/div>/, 'aimed by afterRender (ghostAim), kept in the motion for a re-render');
    const css = src('public/css/phone.css');
    const ghost = css.slice(css.indexOf('@keyframes ph-ghost {'), css.indexOf('@keyframes ph-ghost-app'));
    assert.match(ghost, /transform: translate\(var\(--gx, 43%\), var\(--gy, 43%\)\) scale\(var\(--gsx, \.14\), var\(--gsy, \.14\)\);/);
    assert.match(ghost, /border-radius: calc\(var\(--gr, 16px\) \/ var\(--gsx, \.14\)\) \/ calc\(var\(--gr, 16px\) \/ var\(--gsy, \.14\)\);/, 'the tile\'s corners once scaled down');
    assert.match(css, /\.ph-ghost::after \{ background-color: var\(--gbc, #1c1a19\); background-image: var\(--gbg, none\);/, 'it turns into the tile');
    assert.match(css, /@keyframes ph-ghost-app \{ from \{ opacity: \.94; \} 55%, to \{ opacity: 0; \} \}/, 'the home screen shows through early: never a black slab');
    phone.default.leave();
  });

  test('the Black Market app opens in the phone frame: back to Home, its title, the wallet, the market body', () => {
    const { v } = view();
    const h = render(v, ['market']);
    assert.match(h, /<section class="app app--market" aria-labelledby="ph-title" data-key="ph-app-market">/);
    assert.match(h, /<a class="navbar__back" href="#\/phone" aria-label="Back to the home screen">[\s\S]*?<span>Home<\/span><\/a>/);
    assert.match(h, /<h1 class="navbar__title" id="ph-title" tabindex="-1">Black Market<\/h1>/);
    assert.match(h, /class="wallet"[\s\S]*?data-live="stash"/);
    assert.match(h, /class="view view--market view--market-app"/);
    assert.match(h, /heatcard--phone/);
    assert.match(h, /data-act="gear"/);
    assert.match(h, /<a class="homebar" href="#\/phone"/, 'the home indicator');
    assert.equal(phone.default.titleFor(['market']), 'Black Market');
    assert.equal(phone.default.redirect(['market']), null);
  });
});
