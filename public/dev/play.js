// Stage sandbox (dev preview page, public/dev/play.html). Loaded as an external module so it runs under the app's
// Content-Security-Policy. Plays the built engines (the NEEDLE as sweep or gauge, the POUR as scale or rpm, the SORT
// as crates or door, the DIAL, the COUNT as roll, envelope or register, the LIFT in three coats, the SCAN, the WHACK,
// the MONTE, the HOLD, the JUNCTION, the ROTARY and the GUARD) on the real stage (play/stage.js), either graded here
// with the shared engine, or against the server as a drill: POST /api/play/start { kind: 'drill', ref: <engine> (+
// ':door' for the SORT's door, ':envelope' or ':register' for the COUNT's art, ':navy' or ':tweed' for the LIFT's
// coat, + ':practice'), reduced? } and the stage's own /api/play/finish. An option's third part is a drill look (the
// coat). Against the server, the last round shows the server's grade next to the one this page gave the same inputs,
// and whether they agree. The Reduced motion box starts at the device's setting, so the sandbox deals what a player on
// this device is dealt.
import { engineFor } from '/shared/play/index.js';
import { openStage } from '/js/play/stage.js';
import { post } from '/js/api.js';
import { initSfx } from '/js/sfx.js';
import { prefersReducedMotion } from '/js/util.js';

const $ = (id) => document.getElementById(id);
const PRACTICE_DEMO_MS = 2000; // the server adds this to a practice round's lead
const out = (text, err = false) => {
  $('out').textContent = text;
  $('out').classList.toggle('is-err', err);
};
const choice = () => {
  const [engine, art, look] = $('engine').value.split(':');
  return { engine, art, look, practice: $('practice').checked, reduced: $('reduced').checked, lead: Number($('lead').value) || 1200 };
};
const reroll = () => { $('seed').value = String(Math.floor(Math.random() * 2 ** 31)); };

function show(report, extra = {}) {
  if (!report) { out('Forfeited (closed before the end).'); return; }
  const lines = [
    `grade   ${report.grade}${report.fault ? `  (fault: ${report.fault})` : ''}`,
    `score   ${report.score ?? ''}`,
    `parts   ${JSON.stringify(report.parts || [])}`,
    `marks   ${JSON.stringify(report.marks || [])}`,
    ...(report.inputs ? [`inputs  ${JSON.stringify(report.inputs)}`] : []),
    ...Object.entries(extra).map(([k, v]) => `${k.padEnd(7)} ${typeof v === 'string' ? v : JSON.stringify(v)}`)
  ];
  out(lines.join('\n'));
}

/** Whether this page's grade of the inputs is the server's: the same grade word, parts and score. */
const agrees = (a, b) => !!a && !!b && a.grade === b.grade && a.score === b.score && JSON.stringify(a.parts) === JSON.stringify(b.parts);

/** A round graded on this page: the play the server would send, built here from the seed. */
function playHere() {
  const { engine, art, look, practice, reduced, lead } = choice();
  const E = engineFor(engine);
  const seed = Number($('seed').value) >>> 0;
  const params = E.gen(seed, { practice, reduced, ...(E.decks?.includes(art) ? { deck: art } : {}), ...(E.drillLooks?.[look] || {}) });
  const now = Date.now();
  const goAt = now + lead + (practice ? PRACTICE_DEMO_MS : 0);
  const play = { id: `local-${seed}`, kind: 'drill', engine, skin: { art }, params, goAt, deadline: goAt + E.limitMs(params), now };
  out(`Playing ${engine} (${art}), seed ${seed}${practice ? ', practice' : ''}…`);
  const ctl = openStage(play, { local: true, reduced });
  window.sandbox = { play, ctl }; // for QA scripts: GO is play.goAt on this page's Date.now() clock
  ctl.closed.then((report) => show(report, { seed, params }));
}

/** A drill on the server: the stage posts the finish itself. */
async function playServer(btn) {
  const { engine, art, look, practice, reduced } = choice();
  btn.disabled = true;
  out(`Starting a ${engine} drill on the server…`);
  try {
    // The box has the last word on the pace; it starts at the device's setting, as the game's startBody() asks.
    // A SORT drill names its deck (sort:door), a COUNT drill its art (count:envelope), a LIFT drill its coat
    // (lift:navy); the other engines' looks are only art, picked on this page.
    const deck = engineFor(engine)?.decks?.includes(art) ? `:${art}` : '';
    const dress = look && engineFor(engine)?.drillLooks?.[look] ? `:${look}` : '';
    const data = await post('/play/start', { kind: 'drill', ref: `${engine}${deck}${dress}${practice ? ':practice' : ''}`, ...(reduced ? { reduced: true } : {}) }, { quiet: true });
    const play = data.result?.play;
    if (!play) throw new Error('The server answered without a play.');
    // The drill's skin is the server's; the art picked here chooses between the NEEDLE's two looks (a SORT deck's
    // art is the deck the server dealt, the same one).
    const ctl = openStage({ ...play, skin: { art } }, { reduced });
    window.sandbox = { play, ctl };
    out(`Drill ${play.id} open: GO in ${Math.max(0, play.goAt - play.now)} ms, deadline ${play.deadline - play.goAt} ms after GO.`);
    ctl.closed.then((report) => {
      const local = ctl.graded;
      show(report, {
        id: play.id,
        inputs: ctl.inputs,
        local: local ? `${local.grade} ${local.score} ${JSON.stringify(local.parts)}${local.fault ? ` (fault: ${local.fault})` : ''}` : 'none',
        match: report && local ? (agrees(report, local) ? 'yes' : 'NO') : 'n/a',
        params: play.params
      });
    });
  } catch (e) {
    out(`Play against server failed: ${e.message || e}${e.status ? ` (HTTP ${e.status}${e.code ? `, ${e.code}` : ''})` : ''}`, true);
  } finally {
    btn.disabled = false;
  }
}

initSfx();
reroll();
$('reduced').checked = prefersReducedMotion();
$('reroll').addEventListener('click', reroll);
$('local').addEventListener('click', playHere);
$('server').addEventListener('click', (e) => playServer(e.currentTarget));
