// The icon sprite: every glyph the client names is in it, and the address the client uses changes whenever the
// sprite does. The sprite is cached for a day, so an unversioned address once let a browser keep yesterday's sprite
// and draw the phone's new Messages icon as an empty tile.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
const sprite = read('public/assets/icons.svg');
const ids = new Set([...sprite.matchAll(/<symbol id="gi-([a-z0-9-]+)"/g)].map((m) => m[1]));

function sources(dir) {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) out.push(...sources(p));
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = [...sources('public/js'), ...sources('shared')];

describe('icons', () => {
  test('the sprite address carries the hash of the sprite it points at', () => {
    const m = read('public/js/sprite.js').match(/SPRITE = '\/assets\/icons\.svg\?v=([0-9a-f]{10})'/);
    assert.ok(m, 'sprite.js exports a versioned SPRITE');
    assert.equal(m[1], createHash('sha256').update(sprite).digest('hex').slice(0, 10), 'run npm run build:icons');
  });

  test('no client code builds an unversioned sprite address', () => {
    for (const f of files) {
      if (f.endsWith('sprite.js')) continue;
      assert.doesNotMatch(read(f), /\/assets\/icons\.svg#/, f);
    }
  });

  test('every icon the client names is in the sprite (app tiles, widgets, the dock and every other glyph)', () => {
    const named = new Map();
    const re = /\b(?:icon|medal|empty|glyph)\(\s*'([a-z0-9-]+)'|\b(?:ic|icon):\s*'([a-z0-9-]+)'/g;
    for (const f of files) for (const m of read(f).matchAll(re)) named.set(m[1] || m[2], f);
    assert.ok(named.size > 100, `found ${named.size} icon names`);
    for (const [name, f] of named) assert.ok(ids.has(name), `${f} names "${name}", which is not in the sprite`);
  });

  test("the phone's apps each have a glyph, and Recruits (the crew's fedora) and Messages have their own", () => {
    const phone = read('public/js/views/phone.js');
    const apps = phone.slice(phone.indexOf('export const APPS'), phone.indexOf('};', phone.indexOf('export const APPS')));
    const glyphs = [...apps.matchAll(/ic: '([a-z0-9-]+)'/g)].map((m) => m[1]);
    assert.equal(glyphs.length, 6, 'six apps: Messages, Recruits, Black Market, The Wire, Contacts, Settings');
    for (const g of glyphs) assert.ok(ids.has(g), g);
    assert.match(apps, /recruits: \{[^}]*ic: 'fedora-crew'/);
    assert.match(apps, /msgs: \{[^}]*ic: 'chat-bubble'/);
    // the Crew tab wears the same fedora
    assert.match(read('public/js/shell.js'), /id: 'crew', label: 'Crew', icon: 'fedora-crew'/);
    // a drawn glyph, not an empty symbol
    for (const g of ['fedora-crew', 'chat-bubble']) {
      const sym = sprite.match(new RegExp(`<symbol id="gi-${g}"[^>]*>([\\s\\S]*?)</symbol>`))[1];
      assert.match(sym, /<path [^>]*d="M[^"]{200,}"/, g);
    }
  });
});
