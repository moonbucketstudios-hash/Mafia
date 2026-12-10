// Tests for the procedural hideout scenes (public/js/hideouts.js). Pure string checks, no browser needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { hideoutSceneSVG, HIDEOUT_SCENE_VERSION } from '../public/js/hideouts.js';
import { HIDEOUT } from '../shared/data.js';

const MOODS = ['night', 'raid', 'dawn'];
const BUDGET = 30 * 1024; // hard cap per scene, every level and mood

/** Removes the per-call id prefix so two renders of the same scene can be compared. */
const normalize = (svg) => svg.replace(/\bh[0-9a-z]+-(?=[A-Za-z0-9])/g, 'ID-');
const uidOf = (svg) => svg.match(/id="(h[0-9a-z]+-)/)[1];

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
  assert.equal(svg.replace(/<[^>]+>/g, '').trim(), '', 'stray text in markup');
  return ids;
}

function checkScene(svg, width = 640, height = 360) {
  assert.equal(typeof svg, 'string');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 640 360" /);
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes(` width="${width}" height="${height}"`), 'size attributes');
  assert.ok(svg.includes(' preserveAspectRatio="xMidYMid slice"'), 'fills any frame');
  const ids = checkWellFormed(svg);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id inside one scene');
  const known = new Set(ids);
  for (const m of svg.matchAll(/(?:url\(#|href="#)([^)"]+)/g)) assert.ok(known.has(m[1]), `dangling reference #${m[1]}`);
  // self-contained: no external resources, raster images, text, scripts or fonts
  assert.doesNotMatch(svg, /<image|<text|<foreignObject|<script|<style|font-family|@import|url\((?!#)|href="(?!#)|\son[a-z]+=/);
  assert.equal(svg.replace('http://www.w3.org/2000/svg', '').includes('http'), false, 'external url');
  assert.doesNotMatch(svg, /NaN|undefined|Infinity|null/, 'bad number in markup');
  assert.ok(svg.length <= BUDGET, `scene is ${(svg.length / 1024).toFixed(1)} KB, over the ${BUDGET / 1024} KB budget`);
  return ids;
}

describe('hideoutSceneSVG', () => {
  test('exports a version string', () => {
    assert.equal(typeof HIDEOUT_SCENE_VERSION, 'string');
    assert.ok(HIDEOUT_SCENE_VERSION.length > 0);
  });

  test('renders levels 1..80 in every mood as valid, self-contained svg within budget', () => {
    for (let level = 1; level <= 80; level++) for (const mood of MOODS) checkScene(hideoutSceneSVG(level, { mood }));
  });

  test('honours width and height and defaults to 640 × 360', () => {
    checkScene(hideoutSceneSVG(3));
    for (const [w, h] of [[320, 180], [160, 90], [960, 200], [240, 320]]) checkScene(hideoutSceneSVG(7, { width: w, height: h }), w, h);
  });

  test('ids are unique across scenes rendered into the same page', () => {
    const all = [];
    for (const level of [1, 1, 2, 9, 10, 10, 25, 60]) all.push(...checkScene(hideoutSceneSVG(level)));
    assert.equal(new Set(all).size, all.length);
  });

  test('is deterministic for the same level and mood (apart from the per-call id prefix)', () => {
    for (const level of [1, 4, 9, 10, 25, 60]) for (const mood of MOODS) {
      const a = hideoutSceneSVG(level, { mood }), b = hideoutSceneSVG(level, { mood });
      assert.notEqual(uidOf(a), uidOf(b));
      assert.equal(normalize(a), normalize(b));
    }
  });

  test('every named hideout has its own scene and every fortress tier is distinct', () => {
    const seen = new Set();
    for (let level = 1; level <= HIDEOUT.names.length + 30; level++) seen.add(normalize(hideoutSceneSVG(level)));
    assert.equal(seen.size, HIDEOUT.names.length + 30);
  });

  test('moods change the scene', () => {
    const night = normalize(hideoutSceneSVG(5));
    assert.notEqual(normalize(hideoutSceneSVG(5, { mood: 'raid' })), night);
    assert.notEqual(normalize(hideoutSceneSVG(5, { mood: 'dawn' })), night);
    assert.equal(normalize(hideoutSceneSVG(5, { mood: 'bogus' })), night);
  });

  test('tolerates odd levels', () => {
    const one = normalize(hideoutSceneSVG(1));
    for (const level of [0, -3, undefined, null, 'abc', NaN, -Infinity]) assert.equal(normalize(checkScene(hideoutSceneSVG(level)) && hideoutSceneSVG(level)), one);
    assert.equal(normalize(hideoutSceneSVG('12')), normalize(hideoutSceneSVG(12)));
    assert.equal(normalize(hideoutSceneSVG(12.8)), normalize(hideoutSceneSVG(12)));
    checkScene(hideoutSceneSVG(Infinity));
    checkScene(hideoutSceneSVG(1e9));
  });
});
