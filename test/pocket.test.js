// The phone in your pocket (public/js/pocket.js), rendered from real views: the dead handset before the burner, the
// unread count, all read, "Put away" while the phone is out, and a text landing (the buzz, the lift, the bubble).
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { load, src, storage } from './client-env.js';

const { newState, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const { PHONE_TEXTS } = await load('shared/content.js');
const { store } = await load('public/js/store.js');
const pocket = await load('public/js/pocket.js');

/** A fresh boss, with the burner if `burner`, whose phone holds the boot texts (all read if `read`). */
function view({ burner = true, read = false } = {}) {
  const s = newState();
  if (burner) s.upgrades.burners = 1;
  const boot = PHONE_TEXTS.filter((t) => t.when === 'boot').map((t) => t.id);
  if (burner) {
    s.phone = {
      booted: T0,
      got: Object.fromEntries(boot.map((id, i) => [id, T0 + i * 1000])),
      read: read ? Object.fromEntries(boot.map((id) => [id, 1])) : {}
    };
  }
  const v = buildView(s, T0);
  store.view = v; // the phonebook reads the boss's record through the store
  storage.clear();
  return { v, boot };
}
const attr = (html, name) => html.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
/** The handset link itself (the bubble, when out, comes before it). */
const handset = (html) => html.slice(html.indexOf('<a class="hs'));

after(() => pocket.pocketQuiet());

describe('the phone in your pocket: the handset', () => {
  test('before the burner it is a dead handset with the $600 ticket, leading to the burner', () => {
    const { v } = view({ burner: false });
    const h = handset(pocket.pocketHtml(v));
    assert.match(h, /^<a class="hs is-locked"/);
    assert.equal(attr(h, 'href'), '#/phone', "Two-Tone's counter is the phone route before the burner");
    assert.equal(attr(h, 'aria-label'), 'Phone, locked: buy a burner for $600');
    assert.equal(attr(h, 'data-focus'), 'phone', 'the tutorial spotlights it');
    assert.equal(attr(h, 'data-sfx'), 'open', 'it plays the phone opening');
    assert.equal(attr(h, 'data-key'), 'hs');
    assert.match(h, /<span class="hs__tag">\$600<\/span>/);
    assert.match(h, /<span class="hs__dead"><svg[^>]*>[\s\S]*?padlock/, 'a padlock on the dead glass');
    assert.doesNotMatch(h, /hs__n|has-news/);
    assert.match(h, /<span class="hs__label" aria-hidden="true">Phone<\/span>/, 'labelled, not just an icon');
  });

  test('with the burner its screen counts the unread texts, and the link says so', () => {
    const { v, boot } = view();
    const h = pocket.pocketHtml(v);
    assert.match(h, /^<a class="hs has-news"/);
    assert.equal(attr(h, 'aria-label'), `Phone, ${boot.length} unread texts`);
    assert.match(h, new RegExp(`<b class="hs__n">${boot.length}</b><span class="hs__new">texts</span>`));
    assert.doesNotMatch(h, /is-locked|hs__tag|hs__dead/);
    assert.equal(attr(h, 'href'), '#/phone');
  });

  test('all read: a chat glyph and "no new texts"', () => {
    const { v } = view({ read: true });
    const h = pocket.pocketHtml(v);
    assert.match(h, /^<a class="hs"/);
    assert.equal(attr(h, 'aria-label'), 'Phone, no new texts');
    assert.doesNotMatch(h, /hs__n|has-news|is-locked/);
  });

  test('with the phone out the pocket is empty: "Put away" goes back to the page underneath', () => {
    const { v } = view();
    const h = pocket.pocketHtml(v, { onPhone: true, back: { href: '#/crew/recruit', label: 'Recruit' } });
    assert.match(h, /^<a class="hs hs--away" href="#\/crew\/recruit" data-key="hs-away" data-sfx="close"/);
    assert.equal(attr(h, 'aria-label'), 'Put the phone away: back to Recruit');
    assert.match(h, />Put away<\/span><\/a>$/);
    assert.doesNotMatch(h, /hs__dev|data-focus/, 'no second handset, no second spotlight target');
    const pawn = pocket.pocketHtml(view({ burner: false }).v, { onPhone: true, back: { href: '#/ops', label: 'Operations' } });
    assert.equal(attr(pawn, 'aria-label'), 'Leave the pawn shop: back to Operations');
  });

  test('a text buzzes it (as long as the buzz sound), lifts it and slides out a bubble into the thread', () => {
    const { v } = view();
    const nico = PHONE_TEXTS.find((t) => t.id === 'nico.1');
    pocket.pocketRing([nico]);
    try {
      assert.ok(pocket.isBuzzing());
      assert.equal(pocket.BUZZ_MS, 620, 'the buzz sound: two pulses and a tail');
      const h = pocket.pocketHtml(v);
      const bubble = h.slice(0, h.indexOf('<a class="hs'));
      assert.match(bubble, /^<a class="pkb" href="#\/phone\/msgs\/nico" data-key="pkb-nico\.1" data-sfx="open"/);
      assert.match(attr(bubble, 'aria-label'), /^New text from .+: Two-Tone\. .+ Open the thread$/);
      assert.match(bubble, /class="pkb__face"/);
      assert.match(handset(h), /^<a class="hs has-news is-buzzing is-ringing"/);
      // Several senders at once: the bubble opens Messages and names the newest sender.
      const ferro = PHONE_TEXTS.find((t) => t.id === 'boot.1');
      pocket.pocketRing([ferro, nico]);
      const two = pocket.pocketHtml(v);
      assert.match(two, /^<a class="pkb" href="#\/phone\/msgs" data-key="pkb-nico\.1"/);
      assert.match(two, /<b>2 new texts<\/b>/);
    } finally {
      pocket.pocketQuiet();
    }
    assert.ok(!pocket.isBuzzing(), 'opening the phone stops it');
    assert.doesNotMatch(pocket.pocketHtml(v), /pkb|is-ringing|is-buzzing/);
  });

  test('the shell mounts the pocket, draws it on every update, and the status bar has no phone button', () => {
    const shell = src('public/js/shell.js');
    assert.match(shell, /<div class="pocket" id="pocket"><\/div>/);
    assert.match(shell, /morph\(el, pocketHtml\(store\.view, \{ onPhone: current === 'phone', back: phoneReturn\(\) \}\)\)/);
    assert.match(shell.slice(shell.indexOf('function renderShell')), /renderPocket\(\);/);
    assert.match(shell, /export function buzzPhone\(fresh = \[\]\) \{[^}]*pocketRing\(list\);/);
    assert.match(shell, /if \(route !== 'phone'\) back = [^\n]*\n\s*else pocketQuiet\(\);/, 'opening the phone quiets the pocket');
    assert.doesNotMatch(shell, /sb-phone/, 'the tiny status-bar icon is gone');
    assert.doesNotMatch(src('public/css/app.css'), /sb-phone/);
    assert.match(src('public/js/views/phone.js'), /\} else buzzPhone\(fresh\);/, 'off the phone, new texts ring the pocket');
    const css = src('public/css/phone.css');
    assert.match(css, /\.pocket \{[^}]*z-index: 72;/, 'over the tab bar (70), under every modal (400+)');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^@]*\.hs\.is-buzzing/, 'a glow instead of the shake');
  });
});
