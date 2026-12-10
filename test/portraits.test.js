// Tests for the procedural portrait module (public/js/portraits.js). Pure string checks, no browser needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { portraitSVG, npcPortraitSVG, PORTRAIT_VERSION, NPC_PORTRAIT_IDS } from '../public/js/portraits.js';
import { NPCS } from '../shared/content.js';
import { ROLES } from '../shared/data.js';

const ROLE_IDS = [...Object.keys(ROLES), 'boss', undefined];
const MOODS = [undefined, 'hot', 'cold', 'jailed', 'hurt'];
const BUDGET_AVG = 12 * 1024; // target size of a portrait
const BUDGET_MAX = 16 * 1024; // hard cap for the busiest combinations

/** Removes the per-call id prefix so two renders of the same portrait can be compared. */
const normalize = (svg) => svg.replace(/\bp[0-9a-z]+-(?=[A-Za-z0-9])/g, 'ID-');
const uidOf = (svg) => svg.match(/id="(p[0-9a-z]+-)/)[1];

/** Every opened tag is closed in order; returns the list of ids. */
function checkWellFormed(svg) {
  const stack = [];
  const ids = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+="[^"<>]*")*)\s*(\/?)>/g)) {
    const [, close, name, attrs, self] = m;
    for (const a of attrs.matchAll(/\sid="([^"]+)"/g)) ids.push(a[1]);
    if (close) assert.equal(stack.pop(), name, `closing </${name}> does not match`);
    else if (!self) stack.push(name);
  }
  assert.deepEqual(stack, [], 'unclosed tags');
  // nothing outside the tags but whitespace
  assert.equal(svg.replace(/<[^>]+>/g, '').trim(), '', 'stray text in markup');
  return ids;
}

function checkPortrait(svg, size = 200) {
  assert.equal(typeof svg, 'string');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 200 200" /);
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes(` width="${size}" height="${size}"`), 'size attributes');
  const ids = checkWellFormed(svg);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id inside one portrait');
  // every internal reference points at an id defined in the same svg
  const known = new Set(ids);
  for (const m of svg.matchAll(/(?:url\(#|href="#)([^)"]+)/g)) assert.ok(known.has(m[1]), `dangling reference #${m[1]}`);
  // self-contained: no external resources, raster images or fonts
  assert.doesNotMatch(svg, /<image|<text|<foreignObject|<script|<style|font-family|@import|url\((?!#)|href="(?!#)/);
  assert.equal(svg.replace('http://www.w3.org/2000/svg', '').includes('http'), false, 'external url');
  assert.doesNotMatch(svg, /NaN|undefined|Infinity|null/, 'bad number in markup');
  return ids;
}

describe('portraitSVG', () => {
  test('exports a version string', () => {
    assert.equal(typeof PORTRAIT_VERSION, 'string');
    assert.ok(PORTRAIT_VERSION.length > 0);
  });

  test('renders every role, gender and mood as a valid, self-contained svg', () => {
    let i = 0;
    for (const role of ROLE_IDS) for (const gender of ['m', 'f']) for (const mood of MOODS) {
      const size = [200, 64, 320, 48][i % 4];
      checkPortrait(portraitSVG({ seed: 1000 + i * 7919, gender, role }, { size, mood }), size);
      i++;
    }
  });

  test('is deterministic for the same input (apart from the per-call id prefix)', () => {
    for (const [seed, gender, role] of [[1, 'm', 'dealer'], [42, 'f', 'boss'], [2 ** 31 - 5, 'f', undefined], ['seed-as-text', 'm', 'hacker']]) {
      const a = portraitSVG({ seed, gender, role }), b = portraitSVG({ seed, gender, role });
      assert.notEqual(uidOf(a), uidOf(b));
      assert.equal(normalize(a), normalize(b));
    }
    assert.equal(normalize(npcPortraitSVG('rival')), normalize(npcPortraitSVG('rival')));
  });

  test('different seeds, genders and roles give different faces', () => {
    const seen = new Set();
    for (let s = 0; s < 40; s++) seen.add(normalize(portraitSVG({ seed: s * 101, gender: s % 2 ? 'f' : 'm', role: ROLE_IDS[s % ROLE_IDS.length] })));
    assert.equal(seen.size, 40);
    assert.notEqual(normalize(portraitSVG({ seed: 7, gender: 'm', role: 'cook' })), normalize(portraitSVG({ seed: 7, gender: 'f', role: 'cook' })));
  });

  test('ids never collide between portraits on the same page', () => {
    const a = checkPortrait(portraitSVG({ seed: 5, gender: 'm', role: 'muscle' }));
    const b = checkPortrait(portraitSVG({ seed: 5, gender: 'm', role: 'muscle' }));
    const c = checkPortrait(npcPortraitSVG('detective'));
    const all = [...a, ...b, ...c];
    assert.equal(new Set(all).size, all.length);
  });

  test('tolerates missing or odd input', () => {
    checkPortrait(portraitSVG());
    checkPortrait(portraitSVG({}));
    checkPortrait(portraitSVG({ seed: -3.7, gender: 'x', role: 'not-a-role' }));
  });

  test('stays inside the size budget', () => {
    let total = 0, max = 0, count = 0;
    for (let i = 0; i < 400; i++) {
      const svg = portraitSVG({ seed: i * 7919 + 13, gender: i % 3 ? 'm' : 'f', role: ROLE_IDS[i % ROLE_IDS.length] }, { mood: MOODS[i % 5] });
      total += svg.length; max = Math.max(max, svg.length); count++;
    }
    assert.ok(total / count < BUDGET_AVG, `average ${Math.round(total / count)} bytes`);
    assert.ok(max < BUDGET_MAX, `largest ${max} bytes`);
  });
});

// NPCs written before their portrait: they render the generic fallback face until portraits.js gets a hand-made look.
// Remove an id from here when its look lands (the test below then insists on it).
const AWAITING_LOOK = new Set(['madam']);

describe('npcPortraitSVG', () => {
  test('has a hand-made look for every NPC in shared/content.js', () => {
    for (const id of Object.keys(NPCS)) if (!AWAITING_LOOK.has(id)) assert.ok(NPC_PORTRAIT_IDS.includes(id), `no look for ${id}`);
    for (const id of AWAITING_LOOK) assert.ok(Object.hasOwn(NPCS, id), `${id} is awaiting a look but is not an NPC`);
  });

  test('every NPC renders, and every NPC looks different', () => {
    const seen = new Set();
    for (const id of Object.keys(NPCS)) {
      const svg = npcPortraitSVG(id, { size: 160 });
      checkPortrait(svg, 160);
      assert.ok(svg.length < BUDGET_MAX, `${id} is ${svg.length} bytes`);
      seen.add(normalize(svg));
    }
    assert.equal(seen.size, Object.keys(NPCS).length);
  });

  test('NPCs accept moods and unknown ids fall back to a generic face', () => {
    for (const mood of MOODS) checkPortrait(npcPortraitSVG('fence', { mood }));
    checkPortrait(npcPortraitSVG('somebody-new'));
    assert.equal(normalize(npcPortraitSVG('somebody-new')), normalize(npcPortraitSVG('somebody-new')));
  });
});
