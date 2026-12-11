// Static assets that need more than the defaults: the background music is served as audio/mpeg, cached for a week,
// and streamable (byte ranges), so browsers can start playing and loop it without downloading it again.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { statSync, openSync, readSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { boot } from './http-helpers.js';

const MP3 = '/assets/audio/smooth-criminals.mp3';
const FILE = fileURLToPath(new URL(`../public${MP3}`, import.meta.url));

function fileBytes(start, length) {
  const buf = Buffer.alloc(length);
  const fd = openSync(FILE, 'r');
  try { readSync(fd, buf, 0, length, start); } finally { closeSync(fd); }
  return buf;
}

describe('static: background music', () => {
  let ctx;
  const size = statSync(FILE).size;
  before(async () => { ctx = await boot(); });
  after(() => ctx.close());

  test('the MP3 is served as audio/mpeg with a public week-long cache and byte ranges', async () => {
    const res = await fetch(ctx.base + MP3, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=604800');
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(Number(res.headers.get('content-length')), size);
  });

  test('a Range request returns 206 with just those bytes (streaming and seeking)', async () => {
    const head = await fetch(ctx.base + MP3, { headers: { Range: 'bytes=0-1023' } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get('content-type'), 'audio/mpeg');
    assert.equal(head.headers.get('content-range'), `bytes 0-1023/${size}`);
    assert.match(head.headers.get('cache-control'), /max-age=604800/);
    const first = Buffer.from(await head.arrayBuffer());
    assert.equal(first.length, 1024);
    assert.deepEqual(first, fileBytes(0, 1024));
    assert.equal(first[0], 0xff, 'starts on an MPEG frame (no ID3 tag)');

    const mid = Math.floor(size / 2);
    const seek = await fetch(ctx.base + MP3, { headers: { Range: `bytes=${mid}-${mid + 4095}` } });
    assert.equal(seek.status, 206);
    assert.equal(seek.headers.get('content-range'), `bytes ${mid}-${mid + 4095}/${size}`);
    assert.deepEqual(Buffer.from(await seek.arrayBuffer()), fileBytes(mid, 4096));

    const open = await fetch(ctx.base + MP3, { headers: { Range: `bytes=${size - 100}-` } });
    assert.equal(open.status, 206);
    assert.equal(open.headers.get('content-range'), `bytes ${size - 100}-${size - 1}/${size}`);
    assert.equal((await open.arrayBuffer()).byteLength, 100);

    const past = await fetch(ctx.base + MP3, { headers: { Range: `bytes=${size + 10}-` } });
    assert.equal(past.status, 416);
    await past.arrayBuffer();
  });
});

describe('static: the phone', () => {
  let ctx;
  before(async () => { ctx = await boot(); });
  after(() => ctx.close());

  test('the page loads the phone stylesheet after the screens, and the phone modules are served', async () => {
    const html = await (await fetch(ctx.base + '/')).text();
    const screens = html.indexOf('/css/screens.css');
    const phone = html.indexOf('/css/phone.css');
    assert.ok(screens > 0 && phone > screens, 'phone.css is linked after screens.css');
    for (const [path, type] of [['/css/phone.css', /text\/css/], ['/js/views/phone.js', /javascript/], ['/js/phonebook.js', /javascript/],
      ['/js/views/messages.js', /javascript/], ['/js/wallpaper.js', /javascript/], ['/js/views/phone-art.js', /javascript/]]) {
      const res = await fetch(ctx.base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type'), type, path);
      await res.arrayBuffer();
    }
  });
});

describe('static: the flash scene is gone', () => {
  let ctx;
  before(async () => { ctx = await boot(); });
  after(() => ctx.close());

  test('its video, poster, reveal image, code and dev lab are not served (a plain 404, no quiet 204)', async () => {
    for (const path of ['/assets/art/flash.mp4', '/assets/art/flash-poster.jpg', '/assets/art/flash-reveal.webp', '/assets/art/missing.webm',
      '/js/flash.js', '/js/flash-config.js', '/dev/flash.html', '/dev/flash.js']) {
      for (const method of ['HEAD', 'GET']) {
        const res = await fetch(ctx.base + path, { method });
        assert.equal(res.status, 404, `${method} ${path}`);
        await res.arrayBuffer();
      }
    }
  });
});

describe('static: the play stage', () => {
  let ctx;
  before(async () => { ctx = await boot(); });
  after(() => ctx.close());

  test('the page loads the play stylesheets after the screens, and the stage modules and engines are served', async () => {
    const html = await (await fetch(ctx.base + '/')).text();
    const screens = html.indexOf('/css/screens.css');
    const sheets = ['play', 'play-work', 'play-tips', 'play-squeeze', 'play-chase', 'play-yard'].map((n) => `/css/${n}.css`);
    let last = screens;
    for (const sheet of sheets) {
      const at = html.indexOf(`<link rel="stylesheet" href="${sheet}">`);
      assert.ok(at > last, `${sheet} is linked after the sheets before it`);
      last = at;
    }
    const files = [...sheets.map((s) => [s, /text\/css/]),
      ...['gesture', 'play/stage', 'play/rail', 'play/engines/needle', 'play/engines/pour',
        ...['index', 'work', 'tips', 'squeeze', 'chase', 'yard'].map((k) => `play/kinds/${k}`)].map((m) => [`/js/${m}.js`, /javascript/]),
      ...['index', 'core', 'rand', 'needle', 'pour'].map((m) => [`/shared/play/${m}.js`, /javascript/])];
    for (const [path, type] of files) {
      const res = await fetch(ctx.base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type'), type, path);
      await res.arrayBuffer();
    }
  });

  test('the stage sandbox is a developer page: served in dev mode only, and runs under the CSP', async () => {
    const live = await boot({ dev: false });
    try {
      for (const path of ['/dev/play.html', '/dev/play.js']) {
        const res = await fetch(live.base + path);
        assert.equal(res.status, 404, path);
        await res.arrayBuffer();
      }
    } finally {
      await live.close();
    }
    const page = await fetch(ctx.base + '/dev/play.html');
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<script type="module" src="\/dev\/play\.js"><\/script>/);
    assert.doesNotMatch(html.replace(/<script type="module" src="[^"]+"><\/script>/g, ''), /<script|\son[a-z]+=/i, 'no inline script or handler');
    const js = await (await fetch(ctx.base + '/dev/play.js')).text();
    assert.match(js, /post\('\/play\/start', \{ kind: 'drill', ref:/);
    assert.match(js, /openStage\(play, \{ local: true, reduced \}\)/);
  });
});
