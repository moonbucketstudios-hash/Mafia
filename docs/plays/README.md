# RED LEDGER · Plays

A **play** is a hands-on round of a few seconds: count a roll of bills and toss the fakes, hold to pour and let go
before the target, draw a wallet out at the mark's pace, and so on. The server deals it, times it and grades it; the browser only draws it and sends back what the
player did and when. Release 1 has five features built on plays, each in a file of its own:

| Kind | Feature | Doc | What starts it |
|---|---|---|---|
| `work` | Work It: rounds that shove a job's clock | [work.md](work.md) | the player, on a running job (`ref` = the run id) |
| `tip` | Street Tips: grab an offer before the fuse burns out | [tips.md](tips.md) | the player, on an offer the spawner made |
| `squeeze` | The Squeeze: hold to collect more | [squeeze.md](squeeze.md) | a single collect (`onCollect`); no start |
| `chase` | The Getaway: turn a bust into a chase | [chase.md](chase.md) | a bust on a single collect (`onCollect`) |
| `yard` | Do Your Time: jail is no longer dead air | [yard.md](yard.md) | the player, while in jail |

This document is the foundation those features share: the framework, the routes, the state, the engines, the rules
every play keeps, and the hooks a feature plugs into. **The five kinds ship as stubs until their package replaces them**:
a stub refuses with "Not open yet."; each feature package replaces its own kind file (and engine files) and touches
nothing else here.

Contents: 1 Files · 2 Routes · 3 Lifecycle and the finish checks · 4 State · 5 The hidden-state rule · 6 Kinds ·
7 Engines · 8 The drill (dev only) · 9 Presence · 10 The collect hook and the bust record · 11 The 24 h ledger ·
12 Run modifiers · 13 Money units · 14 Phone texts and the feature switch · 15 Copy and content safety · 16 Tests ·
17 The client: the stage, renderers and kind hooks

## 1. Files

| File | What it is |
|---|---|
| `server/game/play.js` | the framework: start, finish, forfeit, next, pass, expiry, the finish checks, `prepare()` for kinds |
| `server/game/kinds/index.js` | the kind registry (`KIND_IDS`, `DEV_KIND_IDS`, `kindFor`, `kinds`, test-only `registerKind`/`unregisterKind`) |
| `server/game/kinds/{work,tips,squeeze,chase,yard}.js` | one kind each (stubs until their package ships; `tips.js` is kind `tip`) |
| `server/game/kinds/drill.js` | the dev-only drill (§8) |
| `server/game/errors.js` | `GameError` (a refusal, HTTP 400), shared by the engine and the kinds |
| `server/game/day.js` | the rolling 24 h ledger `s.day` (§11) |
| `server/game/runmods.js` | `run.planned`, `run.mods`, `run.work` and the one clamp on `endsAt` (§12) |
| `server/game/copycheck.js` | the copy rules every kind's strings are tested against (§15) |
| `shared/play/index.js` | engine id → engine; the ten Release 1 ids and the engines since, unbuilt ones as stubs |
| `shared/play/core.js` | grade words, band grading, the timing rules, `worstGrade`, `stubEngine` |
| `shared/play/rand.js` | the seeded PRNG (mulberry32) and its helpers; `server/game/rng.js` re-exports it |
| `shared/play/<engine>.js` | the built engines, one file each (§7): WHACK and MONTE are in [tips.md](tips.md) §4, HOLD in [squeeze.md](squeeze.md); `count.js`, `lift.js` and `scan.js` also hold their art's looks and every word they show |
| `shared/play/features.js` | `LIVE`: which features have shipped (§14) |

Everything under `shared/` is served to the browser, so engines hold no secrets. A round's params are public, and so,
in effect, is its seed: the server keeps it hidden, but `gen` is public and a 32-bit seed can be found from the params
in seconds. A secret never comes from the seed (§5).

## 2. Routes

All five are game actions (`action()` in `server/routes.js`): POST, signed in, `X-Requested-With: RedLedger`, the
action rate limit (20 burst at 10/s per player, shared with every other action), and the usual answer
`200 { ok: true, view, result }`. A refusal is `400 { ok: false, error, code }`.

| Route | Body | `result` |
|---|---|---|
| `POST /api/play/start` | `{ kind, ref?, reduced? }` | `{ play, forfeited?: report }` |
| `POST /api/play/finish` | `{ id, inputs }` | `{ report }` |
| `POST /api/play/forfeit` | `{ id }` | `{ report }` |
| `POST /api/play/next` | `{ id, choice: 'walk' \| 'again' }` | `{ report }` or `{ play, forfeited?: report }` |
| `POST /api/play/pass` | `{ kind, ref? }` | `{}` |

**The body.** The route cleans it before the engine sees it:
- `kind`: one of `work tip squeeze chase yard` (plus `drill` in dev mode only); anything else is dropped, and the
  engine answers "No such play.";
- `id` and `ref`: strings of at most 40 characters, else dropped;
- `reduced`: `true` when the player's device asks for reduced motion (the stage's `startBody` sets it), else dropped.
  The kind's `start` gets it and hands it to `prepare()`, and an engine may deal a slower round for it (the NEEDLE
  sweeps 1.4× slower with a 1.4× longer limit and 1.4× narrower bands, so every window lasts the same ms). The flag
  is the client's to set, so it must never make a round easier in time. Only a start carries it: a round a `next`
  deals again, a squeeze or a chase does not;
- `choice`: `walk` or `again`, else dropped;
- `inputs` (`sanitizePlayInputs`, exported for tests): a deep copy through a whitelist. Only the keys
  `taps holds calls stops hits pick turns digits path holdMs j d i w n at` are kept (others are dropped), every value
  must be a finite number or one of the words `in out L U R`, arrays hold at most 300 items and containers nest at
  most 3 deep (`INPUT_LIMITS`). Anything else makes the inputs **malformed**, which is graded as the worst grade (§3),
  not refused, so a client cannot probe a round for free. No `inputs` at all means "no input".

**The play** (what a start, or a `next` that deals again, returns; also `view.state.plays.open`):

```js
play = {
  id,          // 'p123', single use
  kind, ref,   // ref: the run id, offer id, … the kind was started for (null when none)
  engine,      // 'needle', 'pour', …
  skin,        // the kind's look for the engine (a title, art) or null
  params,      // the engine's public params: everything the client needs to draw and pre-grade the round
  goAt,        // server ms of GO
  deadline,    // server ms after which no input counts (goAt + the engine's limit)
  issuedAt,    // server ms the play was dealt
  meta,        // the kind's public extras or null; the stage reads { round, of } ("Round 2 of 3" in its kicker) and
               // { countdown } (true forces the full 3-2-1, false skips it). Kind-specific public fields go here, never
               // beside it: publicPlay() copies only the fields above
  now          // the server's clock when it answered (not stored)
}
```

The client starts its local timeline at `performance.now() + (goAt − now)` and sends offsets in ms from that point.
Its GO is one-way latency later than the server's, so honest offsets are always smaller than the server's elapsed time.

**The report** (finish, forfeit, expiry, a choice's answer):

```js
report = {
  id, kind,
  grade,       // 'PERFECT' | 'GOOD' | 'MISS' from the engine, or the kind's own word ('FORFEIT', …); null if none
  stamp,       // what the stamp says, or null for no stamp
  parts,       // the engine's per-part scores (e.g. [1, 0.7, 0] for three needle stops); [] for the worst grade
  score,       // their sum
  effects,     // [{ k, v }]: what changed, for the result line (the kind applies them)
  fault?,      // why it got the worst grade: 'early' | 'malformed' | 'time' | 'gap' | 'count' | 'future'
  late?,       // true: finished later than deadline + 2 s, graded as no input
  refused?,    // the kind's message when its finish refused the round (a GameError): grade and stamp are null, no
               // effects, and the round is spent all the same
  next?,       // { options: ['walk', 'again'] }: a choice is open (§3). Or { runId, at? }: another round is ready
               // (Work It), and the stage offers Next job › (a start with that ref; disabled until `at`, server ms).
               // Only `options` opens a choice on the server
  …            // the kind's own fields (marks, run, …)
}
```

**Codes.** `bad_kind` ("No such play.": unknown kind, or the drill outside dev mode), `bad_ref` (a ref that is not a
short string; the drill's own message for a bad engine), `not_open` ("Not open yet."), `no_start` (a kind with no
start, like the squeeze), `play_gone` ("That round is over." / "That offer is gone."), `bad_choice` ("Pick one of
the options."), `no_pass` ("Nothing to let go."), plus whatever a kind throws.

## 3. Lifecycle and the finish checks

Times (`PLAY` in `server/game/play.js`):

| | ms |
|---|---|
| countdown before GO, an engine's first three plays | 1,200 |
| countdown after that | 900 |
| extra on a practice round (the ghost-finger demo) | + 2,000 |
| a finish counts as "no input" after | deadline + 2,000 |
| housekeeping closes a play (the kind's `expire`) after | deadline + 5,000 |
| the last input may be later than the server's elapsed time since GO by | 400 |
| an unanswered choice takes the kind's default after | 30,000 |
| a hidden record nothing points at is dropped after | 600,000 |

- **One stage play at a time.** Starting a play forfeits the open one first (neutral, through the kind's `forfeit`).
- **Starting burns the attempt.** The kind counts it in `start` (a round spent, an offer taken), and every start
  draws a fresh seed, so nobody can re-roll for an easy round.
- **Single use.** A finish or forfeit takes the play away before anything else happens: a second finish, a replay,
  or a finish after a forfeit is `400 play_gone`.
- **Practice.** An engine's first counted play (`s.plays.seen[engine]` still 0) is a practice round: the kind passes
  `practice: true` to `prepare()` (§6), the engine makes it easier, and it never grades below GOOD. A look with a
  practice round of its own (a SORT deck: crates, door; the POUR's scale and its rpm reading) is practice until that
  look has been played too (`s.plays.seen['sort:door']`, `['pour:rpm']`; `practiceDue(seen, engine, look)` in
  `shared/play/index.js`, the server's `isPractice(s, engine, look)`; `prepare()` counts both). Every other look (a
  COUNT's art, a LIFT's coat) shares its engine's.

**The finish checks**, in this order (`gradePlay`), once the play has been taken:

1. The id is the open stage play, or a side play a kind holds (an open squeeze, the chase; through the kind's `take`
   hook). Otherwise `400 play_gone`.
2. `now > deadline + 2,000`: graded as if there were no input (`late: true`).
3. `now − goAt < engine.floorMs(params)`: nobody finishes faster than the round allows. The worst grade, fault
   `early`.
4. The inputs must pass the engine's shape check (`sanitize`) and the timing rules (`timingFault` in
   `shared/play/core.js`): at most `maxInputs` inputs; every timestamp finite, ≥ 0, strictly increasing and at least
   `minGapMs` after the one before; the last one no later than `(now − goAt) + 400`. A breach is the worst grade,
   fault `malformed`, `count`, `time`, `gap` or `future`.
5. `engine.grade(params, inputs)`: the same pure function the client uses for instant feedback.
6. The kind's `finish` applies the effects (through the clamps of §11 and §12) and returns the report.

Steps 3-5 are one shared function, `gradeRound(engine, params, inputs, elapsedMs, { slackMs })` in
`shared/play/core.js`. The server runs it with its own elapsed time when the finish arrives; the stage runs it with
its local elapsed time on the inputs it sends, for the instant feedback. An honest client's elapsed time is the
server's minus the one-way latency, so both grade the same inputs the same way (the dev sandbox shows both and says
whether they agree).

The worst grade is `{ grade: 'MISS', parts: [], score: 0, fault }`. It is never a 400: the round is spent either way.
So is a finish the kind refuses: a `GameError` from the kind's `finish` (the job it was for is gone) does not roll the
action back and leave the play open for another try, it answers `200` with a report whose `grade` and `stamp` are
null, with no effects, and the kind's message in `refused`. A finish must therefore check everything it needs before
it changes anything.

**Choices.** A kind's `finish` can return `next: { options: ['walk', 'again'] }` (Monte's walk or double). The
framework then keeps `s.plays.choice = { id, kind, ref, engine, skin, meta, options, until }` (public). `POST
/api/play/next { id, choice }` calls the kind's `next(s, choice, pick, now, rng, ctx)`, which returns `{ report }` or
`{ start: spec }` (a new stage play, dealt like a start). An unanswered choice gets the kind's default after 30 s
(`next(…, null, now, null, ctx)`: no pick and no rng), and so does a forfeit of the choice's id. There is one open
choice at a time: a finish that opens a new one gives an older, unanswered one its default first.

**Expiry.** Housekeeping (every tick) closes the open play 5 s past its deadline through the kind's `expire`, and an
open play whose kind no longer exists at once.

## 4. State

```js
s.plays = {                        // public (the view shows it)
  open: null | Play,               // the stage play, without `now`
  seen: { [engine]: n },           // counted plays per engine: practice round and countdown (also per look with a
                                   // practice round of its own: 'sort:crates', 'sort:door', 'pour:scale', 'pour:rpm')
  squeeze: [],                     // open squeezes (The Squeeze keeps them here)
  chase: null,                     // the open chase (The Getaway)
  choice: null | { id, kind, ref, engine, skin, meta, options, until }
}
s.hidden = {                       // server-only: buildView strips it wholesale
  plays: { [playId]: { at, seed?, secret? } },   // at (required): when dealt; seed: the 32-bit seed; secret: the kind's
  …                                // a kind's own bag (squeeze, chase) if it keeps one
}
s.day = { b: [[hourIndex, { key: n }], …] }       // §11
s.tips = { offer: null, nextAt: 0, lastKind: null, n: 0 }   // Street Tips' public state (tips.md)
run.planned                        // ms, set at start (§12)
run.mods = { shave: 0, heat: 0, loyalty: 0 }
run.work = { n, done: [], lastAt: 0 }            // Work It rounds for this run (work.md)
s.stats += { rounds, perfects, perfectStreak, bestPerfectStreak, squeezed, squeezeStreak, bestSqueezeStreak,
             getaways, closeCalls }
```

`normalizeState` fills all of it in for older saves: no open play, nothing seen, an empty ledger, no tip offer, and
runs started before plays existed get `planned = endsAt − startedAt`, empty mods and **no** Work It rounds (`n: 0`).
A malformed open play or choice is dropped; bad counters are dropped from `seen` and the ledger.

## 5. The hidden-state rule

- Everything secret goes in `s.hidden`: anything a kind must not show (where a squeeze breaks, what a chase would give
  back), and play seeds. `buildView` removes `hidden` before anything else, the same way it removes `event`.
- **The seed is as good as public.** `prepare()` feeds the 32-bit seed to the engine's public `gen`, so a client can
  scan all 2^32 seeds against the params it was dealt in well under a minute and know it. A secret therefore never
  comes from `seedUsed`, nor from a PRNG stream seeded with it: it comes from its own draws on the injected server rng
  (`secret = rng()` after `prepare()`, or a `seededRandom(seed32(rng))` of its own). The seed stays in the hidden
  record only to replay a round.
- Public mirrors (the play, the report, `s.plays`, `s.tips`) are built from explicit fields, never by copying a
  hidden record.
- Every hidden record carries `at` (when it was written). A play's record goes when the play does (finish, forfeit,
  expiry). One nothing points at any more (not the open play, the open choice, an open squeeze, the chase, nor a
  side play a kind's `holds(s, id)` claims) is dropped 10 minutes after its `at`; one written without `at` is stamped
  at the next tick, never dropped on sight. Kinds write side-play records with `keepHidden(s, id, now, { seed,
  secret })` (`play.js`), never by hand.
- Tests: `test/play-core.test.js` and the simulation bot assert that no view carries `state.hidden` or a play seed,
  and that no play action's result has a key named `L`, `secret` or `seed` (or `hidden`, `seedUsed`) outside
  `params`. Each kind's own test also checks its own secret, including that it is not a function of the seed: deal
  the round, then regenerate from `seededRandom(seedUsed)` and assert the secret does not follow from that stream.

## 6. Kinds

```js
// server/game/kinds/<kind>.js
export default {
  kind: 'work',
  devOnly?: true,                            // only with RL_DEV=1 (the drill)
  start(s, now, rng, ctx, { ref, reduced }), // → spec: { engine, params, goAt, deadline, seedUsed?, skin?, meta?, secret? }
  finish(s, play, graded, now, ctx),         // → report fields; effects already applied; next: { options } opens a choice
  forfeit(s, play, now, ctx),                // → the neutral report
  expire(s, play, now, ctx),                 // → report | null
  next?(s, choice, pick, now, rng, ctx),     // → { report } | { start: spec }; pick and rng are null for the default
  pass?(s, ref, now, ctx),                   // let an offer go
  take?(s, id, now, action),                 // a side play with this id → the play (removed from the kind's state) | null
  holds?(s, id),                             // true while the kind still points at play id (keeps its hidden record)
  housekeeping?(s, now, rng, ctx),           // every tick, after the framework's; draws from rng only when ctx.present
  onCollect?(s, run, outcome, now, ctx),     // after a single collect, after maybeTriggerEvent (§10)
};
```

- Every hook runs inside the engine's `mutate()`: `s` is the cloned, normalized, ticked state. A `GameError` from
  `start`, `next` (with a pick) or `pass` refuses the whole action (HTTP 400); one from `finish` spends the round
  with a `refused` report (§3). Hooks run in registry order (`work tip squeeze chase yard drill`).
- **Hooks that run on their own never take a player down.** `forfeit` and `expire` (the play is already gone),
  the choice default (`next` with no pick), `housekeeping`, `holds` and `onCollect` run inside every tick, poll,
  sweep, start and collect. Any error they throw, a `TypeError` as much as a `GameError`, is logged with the kind
  and the hook (`[play] <kind>.<hook> failed`) and skipped (`guarded()` in `play.js`): the action goes on without
  that kind's part. Whatever the hook changed before it threw stays changed, so check first, then write.
- `ctx = { now, rng, posts, passive, present, bust?, hidden? }`. `ctx.hidden` is the play's hidden record during
  `finish`, `forfeit` and `expire` (and only then). `ctx.bust` is the bust record during `onCollect` (§10).
- `forfeit` and `expire` must not draw from rng: they also run inside other actions (a second start, a collect) and
  inside every tick.
- `graded` is what the finish checks produced: the engine's grade, or the worst grade with its `fault`, plus `late`.
  **`graded.late` is the same as an expiry**: a finish that arrives after deadline + 2 s must cost the player no more
  than sending nothing would (the kind's `expire`). Otherwise a slow line is worse than a closed tab. Each kind's
  test checks it.
- A side play's `take` returns it in the play shape (`{ id, engine, params, goAt, deadline, issuedAt, meta, … }`);
  the framework then runs the finish checks and the kind's `finish` (or `forfeit`) on it. Side plays may keep their
  hidden record in `s.hidden.plays[id]` (then `ctx.hidden` gets it), written with `keepHidden(s, id, now, { seed,
  secret })`, or in a bag of their own. A side play kept anywhere but `s.plays.squeeze` or `s.plays.chase` answers
  `holds(s, id)` so its record is not dropped while it is open.
- **For kinds:** `prepare(s, now, rng, engineId, { practice, reduced, opts, count = true, leadMs })` in `play.js` does
  the engine part of a start (pass the start's `reduced` straight on): it draws the seed from the injected rng,
  generates the params (`gen(seed, { ...opts, practice, reduced })`), sets GO after the countdown
  and the deadline, counts the play in `s.plays.seen` (unless `count: false`), and returns
  `{ engine, params, seedUsed, goAt, deadline }`. `isPractice(s, engineId)` says whether the next counted play is a
  practice round. `keepHidden(s, id, now, { seed, secret })` writes a side play's hidden record. `engine.js` exports
  `addLog`, `spend`, `nextId` and `checkRankUp`; `runmods.js` and `day.js` have the clamps.
- **Tests only:** `registerKind(def)` puts a kind in the registry (covering one with the same id, which keeps its place
  in hook order) and `unregisterKind(id)` brings back what it covered.
- Kind ids are what players send; a new kind is added to `KIND_IDS` and the route's enum by the package that adds it.

## 7. Engines

```js
// shared/play/<engine>.js: pure and public
export default {
  id: 'needle',
  bands,                     // { perfect, good } score thresholds for the full round
  minGapMs, maxInputs,       // the timing rules (§3)
  gen(seed, opts),           // → params (public); opts.practice for the practice round, opts.reduced for reduced motion
  grade(params, inputs),     // → { ok, parts, marks, score, grade, …extras } or the worst grade with a fault
  sanitize(inputs),          // → normalized inputs | null (shape only); undefined → "no input"
  floorMs(params),           // the fastest an honest finish can come after GO
  limitMs(params),           // GO → deadline
  times(clean),              // the timestamps the timing rules walk, in order
  count(clean),              // how many inputs count against maxInputs
  ideal(params)              // inputs that score PERFECT as early as possible (tests, bots, the stage's demo)
};
```

Every engine's `gen` gets `opts.reduced` (true when the player asked for reduced motion) and may ignore it; an engine
whose pace is set by the game rather than the player (the NEEDLE) slows down for it. The player sets that flag, so a
reduced round is never easier in time: what moves slower on screen gets narrower on screen, and every window lasts
as many ms as in the normal round (`test/play-engines.test.js` checks it).

`shared/play/index.js` maps the ten Release 1 ids, and the engines added since (`count`, `lift`, `scan`), to engines
(`engineFor(id)`, `engineBuilt(id)`). The owner's rule: no tap-on-cue game is reachable by a player. The NEEDLE and the
WHACK stay built, for the dev drill and the sandbox only, and no player-facing copy mentions them
(`test/plays-together.test.js`). Unbuilt ones are
`stubEngine(id)`: they generate nothing, grade everything as "not open", and `prepare()` refuses them with
"Not open yet.".

| Engine | Package | Input | Status |
|---|---|---|---|
| needle | foundation (dev only: the drill and the sandbox; no feature deals it) | `{ taps: [ms] }` | built |
| pour | foundation; Work It (Narcotics on the scale, Boost a Car on the rpm reading), Street Tips (the Running Engine, rpm) | `{ holds: [[downMs, upMs]] }` | built |
| sort | Work It (Arms, Nightlife) | `{ calls: [{ i, d: 'in'\|'out', at }] }` | built ([work.md](work.md) §4) |
| dial | Work It (Heists) | `{ stops: [{ n: 0..39, at }] }` | built ([work.md](work.md) §4) |
| whack | dev only: the drill and the sandbox (no tip deals it) | `{ hits: [{ w: 0..5, at }] }` | built |
| monte | Street Tips | `{ pick: 0..2, at }` | built ([tips.md](tips.md) §4) |
| hold | The Squeeze | `{ holdMs }` | built ([squeeze.md](squeeze.md)) |
| junction | The Getaway | `{ turns: [{ j, d: 'L'\|'U'\|'R', at }] }` | built |
| rotary | Do Your Time | `{ digits: [{ d: 0..9, at }] }` | built |
| guard | Do Your Time | `{ path: [[t, x]] }` | built |
| count | Work It (Street, Rackets: [work.md](work.md) §4) | `{ calls: [[t, 'U'\|'L']], at? }` | built (below) |
| lift | Street Tips (the Fat Wallet); the look of Work It's pickpocket, whose 8 s job gets no round | `{ path: [[t, p 0..1000]] }` | built (LIFT below) |
| scan | Street Tips (the Snitch) | `{ taps: [[t, w 0..11]] }` | built (SCAN below) |

**Shared parts** (`shared/play/core.js`): `GRADES`, `bandGrade(score, bands, { practice })` (a practice round never
grades below GOOD), `scaleBands` (fewer parts, smaller bands), `timingFault(times, count, { minGapMs, maxInputs,
maxAt })`, `worstGrade(fault)`, `roundScore` (scores compare after rounding to 3 decimals), `gradeRound` (the finish
checks and the grade, §3) and `FUTURE_SLACK_MS` (400). `rand.js`:
`seededRandom` (mulberry32, also exported as `mulberry32`), `randInt`, `pick`, `seed32(rng)`.

**NEEDLE.** A needle sweeps a 0-1000 track back and forth; tap when it crosses the red band. Three stops: one full
back-and-forth takes 1,100, then 900, then 750 ms; band half-widths 90, 70, 50, with seeded centres in 250-750. The
needle of stop 0 moves from GO; after each tap the next stop's needle starts from its own seeded phase 600 ms later
(`minGapMs` 600, so a tap during that pause breaks the timing rules). Per stop: within 35% of the half-width = 1.0,
inside the band = 0.7, within 60 units of it = 0.3 ("close"), else 0; a missing tap, or one after the 6 s limit,
scores 0. PERFECT ≥ 2.7, GOOD ≥ 1.5. Practice: bands ×1.5, sweep ×1.3 slower. Reduced motion: sweep ×1.4 slower
(on top of practice) and the limit ×1.4 (8.4 s), with the half-widths and the close margin divided by 1.4, so each
window lasts the same ms; the same centres and phases. `floorMs` = 1,200.
Params: `{ v, track, restartMs, limitMs, close, practice, reduced, stops: [{ c, w, p, ph }] }` (the close margin in
track units; centre, half-width, sweep ms, start phase 0..1). `stopScore(stop, pos, closeOf(params))` scores one
stop. The grade adds `marks` (perfect/good/close/miss) and `pos` (where the needle was).

**POUR.** Hold to pour powder onto the scale, release early: the fill drifts on. Two bags with seeded targets from
3.5, 7, 14 and 28 g; the fill is `g × (t / hit)^1.6`, with `hit` seeded so the target falls at 0.9-1.6 s of holding,
and a seeded 200-450 ms drift after release. The next bag slides in 500 ms after a release. Per bag: error ≤ 1.5% =
1.0, ≤ 4% = 0.7, ≤ 8% = 0.3, beyond that 0 ("spilt" when over by more than 15%); a hold still down at the 9 s limit is
released there. PERFECT ≥ 1.8, GOOD ≥ 1.0. Practice: tolerances ×1.5, fill ×1.3 slower. `floorMs` = 500.
Params: `{ v, exp, gapMs, limitMs, spill, tol, practice, bags: [{ g, hit, drift }] }`. The grade adds `marks` and
`fills` (grams on the scale). gen opts: `bags` (1-2), and `art: 'rpm'` for the running engine's reading
(`rpmParams`, `POUR_RPM`: every bag's target 8,000 r/min, a perfect band of ±300 and a green of ±800, ±1,000 with
`wheelman`, the alarm at 9,200, a drift of 150-300 ms; params gain `art: 'rpm'`): the same draws as the scale, read on
a tachometer (`public/js/play/engines/pour-rpm.js`). `POUR_LOOKS` holds the two looks' titles, medals and hints.

**COUNT.** Counting cash by hand. A target is shown ("THE PRICE $120", "HE OWES $740", "THE TAKE $2,300"); bills
come off a seeded stack one at a time. Flick a bill **up** (30 px, from anywhere on the stage; or COUNT, Up, Space) to
count it onto the pile, or **left** (TOSS, Left) into the gutter when it is a fake. When the counter reads the target,
**slap** the pile square (SQUARE, Enter, or a tap on the pile). The counter only counts: it never lights up on the
target, so reading it against the target, and stopping there, is the player's job.
- The stack: 5-8 good bills make the target, 0-2 fakes sit among them (nine bills at most to the target, so two fakes
  come with 5-7 good bills; never last: the bill that makes the target is good), then 2-3 good bills of notes already
  in the count (count one more and you are over; a good bill tossed can be made up only when the bills after the
  count happen to add up to it). A fake is one of the scale's two biggest notes, told by a drawn shape, never
  colour alone (`COUNT_TELLS`): `seal` (no seal), `numeral` (the corner numeral at half size), `border` (the left
  border smeared), `thread` (no security thread); two fakes never share a tell.
- Notes by `scale` (`COUNT_SCALES`): 1 street `[1, 5, 10, 20]` ($35-$100 in most rounds), 2 store `[5, 10, 20, 50]`
  ($60-$200), 3 rackets `[10, 20, 50, 100]` ($190-$530), 4 take `[50, 100, 500]` ($500-$2,350), each with weights.
  The bills are Port Carmine Reserve Notes, drawn on the stage (an engraved border, an oval with a generic profile,
  the seal, the thread, big numerals); never a real banknote.
- Inputs: `calls: [[t, 'U' | 'L'], …]`, one per bill in stack order, and `at` (the slap; left out when there was
  none). `minGapMs` 120 between any two inputs, the slap included; `maxInputs` 13 (12 bills at most, and the slap).
- Grade: three parts, `[square, clean, pace]`. Square: the slap lands with the pile on the target and no fake in it.
  Clean: no good bill tossed (one is a slip, half the part; two, nothing). Pace: slapped within the par (slow, half).
  A miss on the square takes the other two with it. Bands: PERFECT 3, GOOD 2.5: so a square with one slip **or** slow
  is GOOD, with both (or two slips) a MISS. `marks`: `[end, clean, pace]`, end one of `square`, `short` (slapped
  short, or nothing left to count), `over` (counted past the target: the count stops there), `fake` (a fake counted:
  it stops there too), `time` (on the target, never slapped); then `clean`/`slip`/`slips`/`none` and
  `fast`/`slow`/`none`. The grade adds `pile`, `target`, `slips`, `at` (the slap, or null), `par` and `bills` (per
  bill: `count`, `toss` (a fake tossed), `slip`, `fake`, `over`).
- Timing: the par is seeded, `900 + need × beat + fakes × 300` ms with `beat` 520-600 and `need` the honest count's
  bills (3.5-6.9 s); every bill counted past the honest count (making up a slip) adds a beat (`parFor`). The limit is
  1.4× the par, 8-10 s (never less than 2.2 s over the par); a call or a slap after it is not made. So the pace asks
  for a real look at every bill: a clean count at about 0.6 s a bill is PERFECT in most rounds, at 0.8 s a bill it is
  GOOD (slow) and never out of time. `floorMs` = the honest count's bills × 120 ms. Practice: five or six good bills
  and one fake, the par and the limit ×1.5 (12 s), never below GOOD, and on the stage a ghost finger counts a bill and
  tosses a fake before GO, the tell circled in pencil on every fake. Reduced motion: the very same round (the player
  sets the pace here), drawn without the flights and the shake.
- Params: `{ v, art, label, scale, target, par, beat, gapMs, limitMs, practice, reduced, bills: [{ d, f, s }] }` (the
  note, the tell id or `''`, a seed for the bill's art). `countWalk(params, calls)` walks the calls the way the stage
  plays them; `squareAt(params)` is the honest count's length; `parFor(params, used)` the par. The stage's renderer
  judges every flick with them, and shows the par as a brass mark on the stage's fuse (it moves a beat on for each
  bill past the honest count, and dims once the ember is past it).
- The stage's hands (`flickOf`, `countHands`, pure and tested): every finger is its own, and the one that moves owns
  the bill, so a thumb resting on the stage or the other thumb never blocks a flick. Off the buttons a finger flicks
  either way; on a button it never makes the dangerous call it did not choose: SQUARE never flicks, TOSS never counts,
  COUNT counts up or tosses on a clear flick left (a flick from rest on the big middle button; a slip costs less than
  a fake counted). A button finger that never flicked acts as its button when it lifts, timed when it went down. A
  thumb set down before GO flicks when it moves after GO (timed as it crosses) and a button held across GO acts as it
  lifts; a flick, a button or a key before GO shows "Too early" on the art. A quick plain tap on the bill nudges it and
  pulses COUNT. At the limit the buttons still held act in the order they went down, then the end cue shows.
- Looks (`params.art`, `COUNT_ARTS`, stage LOOKS from `COUNT_LOOKS`): `roll` ("Count the Roll": a banded roll and a
  gloved hand holding the bill's corner over a bar table under a pendant lamp, the price pencilled on a napkin; label
  `price`, scale 1), `envelope` ("Count the Envelope": a torn envelope on a leather blotter under a brass desk lamp, a
  revolver beside it, what he owes typed on a slip; label `owes`, scale 3), `register` ("Empty the Drawer": the liquor
  store's cash drawer in its housing under the register's key bank (NO SALE, TOTAL, its tape curling out), sodium
  street light through the blinds, the register's own flags; label `tape`, scale 2). Each has a warm pool behind the
  bill in the hand, and the pile's edge thickens a sheet per bill. The tally down the right is the target, a brass
  drum counter and an adding-machine tape (pencil on the roll).
- A feature picks a round with `gen` opts: `art` (or `deck`, the drill's word), `scale` (1-4) and `label` (one of
  `COUNT_LABELS`: `price` "The price", `owes` "He owes", `take` "The take", `tape` "The tape says", `cut` "Your cut");
  each falls back to the art's. Through `prepare(…, { opts: { art, scale, label } })`, and the same art in the play's
  `skin` (`{ art, title?, hint?, icon? }`), so the stage's title matches; the renderer draws `api.art` when it is
  a COUNT art, else `params.art`. The hint is the skin's (or the kind's) own when it gives one, else `countHint(label)`
  ("…Slap it square on the take"), so a label needs no hint of its own.
- Sounds (`sfx.js` names only): a soft `key` per bill counted (gain 0.32), `tap` on a toss (a slip shakes the art
  too), `deny` on a fake counted, an over or a short slap (and, at gain 0.4, on a "Too early"), `coins` on the square
  slap; `api.vibrate(12)` on the good actions only (a count, a fake tossed, the square slap).

**LIFT.** (The Fat Wallet tip, in place of the NEEDLE's tap.) Close behind a man in a camel coat at an evening tram
stop, two fingers on the corner of a fat wallet at his slash pocket: drag to draw it out (anywhere on the stage, or
the thumb zone's draw strip: 200-320 px of finger for the whole 1000-unit track, so the grip stays under the finger;
lift and take it again to carry on). On a desk Space or → is a throttle (`liftThrottle` on `LIFT.key`): held, the pace
climbs from 0.25× his pace by 1.5× a second up to 2×; let go, it falls away (to 1/e every 300 ms). It runs on the
clock in 25 ms steps, each a move at its own time, so a slow frame (a laptop drawing at 15 fps) or a stall draws the
same lift as 60 fps. His attention (0 … 1) is a meter walked one vertex
at a time (`liftMeter`, the same walk on the page and the server): each stretch between two samples moves at one
velocity and changes attention at `liftRate`'s rate. Outside a stir, past his seeded comfortable pace (`ease`,
0.36-0.46 units/ms: 2.2-2.8 s steady) it heats 0.0011/ms per step of pace over; at or under it, it cools (0.0002/ms
still, 40% of that at full pace). The corner where a stretch starts adds a jolt (`joltOf`: a speed-up's gain, a
reversal's whole change, 0.4 of an easing-off; past 0.85× his pace each step of pace changed costs 0.38). Two seeded
stirs of 400-700 ms (the first 1.3-2.0 s after GO, the next 0.9-1.5 s after it ends), each told 700 ms ahead (his head
goes to the street, his shoulders roll, two soft footfalls, and the pace dial's brass band drops from Easy to Crawl):
while he stirs a crawl of 0.1-0.3× his pace moves with him (it cools at half the still rate); faster heats 0.0017/ms
per step of pace over 0.3 (on top of any rush); a dead stop with the wallet out tugs it against your fingers (0.0008/ms,
tapering to nothing at 0.1×); a jolt counts double. At 1 he turns. Clear of the pocket (p = 1000) with peak attention
under 0.5 = 1.0, PERFECT; clear before he turns = 0.7, GOOD (the tip says LIFTED); he turned (fumbled), or the 7.5 s
limit came first (his tram pulls in for the last 1.5 s and he walks; `still` when the wallet never moved) = 0, MISS.
The window: anywhere from 0.65× to his pace, crawling through both stirs, is clean and clears inside the limit;
freezing through a stir is felt (often GOOD); pushing on at his pace through them rarely stays clean; 1.4× is GOOD and
1.6× turns him. `floorMs` = 1,200 (the stage finishes no sooner than the floor + 160 ms). `minGapMs` 30, `maxInputs`
300; a progress outside 0..1000, times that do not increase, or a first sample at 0 ms away from 0 are malformed;
samples after the limit do not count, nor anything after the clear or the turn. Practice: heat, stir heat, the tug and
jolts ×0.7, one stir told 900 ms ahead, the same 7.5 s clock (the first lift teaches the real pace). Reduced motion:
the very same round (the stirs are his), drawn without the sway: an ember edge along his shoulder and the dial's band
tell it. The stage records with `liftRecorder` (pure, tested in Node): a vertex every 40 ms of movement, a stop pinned
after 100 ms of real time with nothing moving it and a rest's end just before the next move, nothing past the limit;
it takes coalesced pointer moves at their own times, so a busy frame never reads as a jerk, and feeds each vertex to
its own `liftMeter`, so the page's meter, its pre-grade and the server agree.
Params: `{ v, art: 'coat', coat, label, track, ease, heat, cool, coolMove, stirFree, stirLow, stirCool, stirHeat,
stirStill, jerkFree, jerk, slowDown, stirJerk, tellMs, leaveMs, perfect, limitMs, floorMs, practice, reduced, s,
stirs: [{ a, b }] }` (stirs in ms from GO; `s` seeds the art). The grade adds `marks` (perfect, good, fumbled, walked,
still), `peak`, `drawn`, `clearAt` and `turnedAt`. A feature picks the look with `gen` opts `coat` (`camel` by
default, `navy`, `tweed`) and `label` (the wallet's word on the art, at most 16 characters, `Wallet` by default),
passed through `prepare(…, { opts })`; the stage's default look is `LIFT_LOOKS.coat` ({ title: 'The Lift', icon:
'robber-hand', hint }), which the play's skin (`{ title, icon, hint }`) overrides. Every word on the art and pad is in
`LIFT_UI`.

**SCAN.** (The Snitch tip, in place of the WHACK.) Night, through binoculars, across the street at a tenement of
twelve lit windows, 3 across and 4 floors, bigger than the glasses. Drag the art to look round (the facade moves with
the finger; a flick glides, then the glasses pull focus), or drag the frame on the thumb zone's small map of the
facade (the frame follows the thumb); a tap on a window, in the eyepieces or on the map, glides the glasses to it in
350 ms. The glasses drift in your hands (a slow wander and the breath; none under reduced motion). The rat is a man
on the telephone (receiver to his ear, the cord to the stand), his notebook and a card on the sill, head bowed to the
unmarked car at the curb. The other windows hold ordinary grown-up lives (an old man and his paper, a woman ironing,
a man shaving, a couple dancing, washing on a line, a cat on the sill, at most one dark window) and, after the first
read, two lookalikes with one of his tells each (a man on the phone to his bookie, a man at his crossword): the read
takes two tells, never colour alone. A mark is a steadied hold: the window under the sights is boxed (between windows
nothing is), and holding Mark him fills the box and the button's ring over `holdMs` = 450 ms while the sights stay on
that window (on the clock: a slow frame counts all its time), with a key detent at each third; a slide of the thumb on the button steers the sights at half its
travel, against the drift. Off the window the fill starts again; let go early and nothing is marked ("Hold to mark",
or "Sights on a window"). Full, the mark is taken (a carriage click) at that moment, never before the focus. On a
desk the arrows glide the glasses window to window (350 ms a step) and Enter or Space is the hold. The glasses open on
a seeded window at least 2 (floors + columns) from his and focus over the first 500 ms: a mark before that is a guess
and counts as a wrong window (the stage does not send one). His window within par = 2,500 + 450 ms × that distance
(room for the hold on top of the read), with no wrong window = 1.0, PERFECT; his window after par, or after one wrong
window = 0.7, GOOD (the tip says CLEAN); a second wrong window (burned: he saw the glasses) or no mark on him by the
6.5 s limit (lost) = 0, MISS. Marking him or burning the read ends the round; marks after that, or after the limit, do
not count. A wrong window is struck through and named above it (or below, where that is taken); after a burned or
lost read the glasses swing to him and ring him with his word under the window. `floorMs` = 500, `minGapMs` 100,
`maxInputs` 2; a window that is not a whole number 0-11 is malformed. Practice: no lookalikes, par ×1.4, the limit
×1.35 (8.8 s). Reduced motion: the same layout and times; the glasses move without a glide, a focus pull or a drift.
Params: `{ v, art: 'tenement', label, street, cols, rows, rat, start, par, minMs, holdMs, limitMs, wrongMax,
practice, reduced, s, windows: [{ k: scene, l: 'w' | 'c' | 'd' (warm, cold, dark), c: curtain 0-3 }] }`.
`markOf(params, t, w)` is the one rule for a mark (`early`, `found`, `wrong`). The grade adds `marks` (perfect, good,
burned, missed), `foundAt`, `wrong`, `wild` (the wrong windows), `taps` and `par`. A feature words it with `gen` opts
`label` (his word on the art, `The rat` by default) and `street` (the street sign, `Delancey St.`); the stage's
default look is `SCAN_LOOKS.tenement` ({ title: 'Find the Rat', icon: 'binoculars', hint }), which the play's skin
overrides. Every word on the art and pad, the wrong windows' captions included, is in `SCAN_UI`.


An engine package adds its file, replaces its stub line in `shared/play/index.js`, and adds its tests to
`test/play-engines.test.js` (or a test file of its own): perfect, edge, missing, late and malformed inputs.

## 8. The drill (dev only)

A play with no game effect, so the stage, the dev sandbox and QA can run a real start → finish over HTTP:
`POST /api/play/start { kind: 'drill', ref: 'needle' }` (or any built engine's id; `sort:crates`, `sort:door` for a
deck, `count:roll`, `count:envelope`, `count:register` for the COUNT's art, `lift:navy`, `lift:tweed` for the LIFT's
coat; add `:practice` for practice params, and
`reduced: true` for the reduced-motion pace), then
`POST /api/play/finish { id, inputs }`. The report carries the engine's `grade`, `stamp`, `parts`, `score` and
`marks`, and no effects; forfeit says `FORFEIT`. A drill never counts towards `s.plays.seen` and changes nothing but
the open play.

It exists only with `RL_DEV=1` (the same gate as `/api/dev/*`, see CONTRACT §2): outside dev mode the route's enum
leaves `drill` out and the engine refuses it too (`devOnly`), both as "No such play.". Any other ref is refused with
"Drill on a built engine: needle, pour, sort (add :door for the Door), count (add :envelope or :register), whack, monte,
hold, junction, rotary, guard, lift (add :navy or :tweed for the coat), scan or dial (add :practice for a practice
round)." An engine lists its drill looks in `drillLooks` (the LIFT: `camel`, `navy`, `tweed`, each the `gen` opts it
deals); the sandbox offers them as `lift:coat:navy` and `lift:coat:tweed`.

## 9. Presence

`engine.tick(state, now, rng, { present })` puts `present` on `ctx.present`. **Only `GET /api/state` passes
`present: true`** (the browser's poll: the player has the game open); the background sweep and every action pass
nothing. A kind's `housekeeping` may spawn offers (street tips) and draw from rng only while `ctx.present`, so the
scripted-rng tests keep their sequences. The framework's own housekeeping (expiry, choices, hidden records, the
ledger) never draws.

## 10. The collect hook and the bust record

- `collectOp`, after `maybeTriggerEvent`, calls each kind's `onCollect(s, run, outcome, now, ctx)`. Every draw a kind
  makes comes after all the existing ones. `collectAll` gets no hook.
- Collecting a job forfeits an open Work It play on that run (`kind === 'work' && ref === runId`); Collect all does
  the same for every run it collects.
- The bust branch of `resolveRun` is `applyBust(s, run, members, out, now, ctx)`, with the numbers unchanged. It
  writes the bust record, everything The Getaway needs to give a bust back:

```js
ctx.bust = {
  runId, seized,
  jailBefore,                      // a copy of s.jail before this term, or null
  jailUntil, jailAdded,            // the new release time; seconds the stay grew by
  arrested: [{ id, jailUntilBefore, loyaltyBefore }],
  respectDelta, heatDelta, avgPay
}                                  // null on a collect that was not a bust
```

## 11. The 24 h ledger

`s.day = { b: [[hourIndex, { key: n }], …] }`, at most 24 hourly buckets, oldest first, pruned every tick.
`dayAdd(s, now, key, n = 1)` adds to this hour's counter and returns the rolling 24 h total; `dayTotal(s, now, key,
windowHours = 24)` sums the last N hours, this one included (buckets stamped in the future still count, so a clock
that went back cannot dodge a cap). Keys are short identifiers (`/^[A-Za-z][A-Za-z0-9_]{0,23}$/`), and only a
bucket's own counters count (`constructor` is a counter like any other, not something an object inherits). Release 1 keeps
the books of tips spawned and heat relief in it. Its 24 buckets cover 23-24 h, so a cap that must hold over every
rolling window keeps its own timestamps as well (Street Tips: `s.tips.times`, `s.tips.cools`, [tips.md](tips.md) §2).

## 12. Run modifiers

- `run.planned` (ms) is set when a job starts; `run.work.n` is its Work It rounds: 0 under 20 s, 1 under 60 s, 2
  under 180 s, else 3 (`workRounds`).
- `run.mods = { shave: 0..0.20, heat: 0..3, loyalty: 0..3 }`. `addRunMod(run, key, delta)` clamps and returns what it
  actually added, so the caller applies exactly that much heat or loyalty. Write mods only through it; `timeFactor`
  holds the shave to its 0.20 cap even so.
- `applyRunMods(run, now)` is the only function that rewrites `endsAt`:
  `endsAt = max(now + 1000, startedAt + planned × (1 − shave))`, the factor kept within 0.75-1.30. Shave is always
  recomputed from the planned time, never subtracted twice, a run that has already finished is left alone, and a
  clock the mods shorten never ends later than it did (a shave with under a second left leaves it where it was).
  `normalizeRun` cuts a planned time the run's own clock cannot account for (longer than its span ÷ its factor: a bad
  save) back to it, so a shave never reads it as a reason to push a job's end later. The client needs no formula: it
  re-reads `endsAt` from the view.

## 13. Money units

Rewards plays pay in cash are counted in units that depend on rank alone, so a bigger hideout cannot inflate them
(`shared/formulas.js`):
- `slotRate(rank)`: the best net $/min of one job slot over every job unlocked by rank alone
  (average pay × `rankPayoutMult` − cost, per minute): Street Rat $420, Runner $697, Hustler $1,276, Capo $14,601;
- `TYPICAL_SLOTS` / `typicalSlots(rank)`: job slots a typical boss keeps busy (1, 1.5, 2, … 7);
- `streetMinute(rank) = slotRate × (1 + 0.25 × (typicalSlots − 1))`: what a street tip pays per minute of its worth.
  Street Rat $420, Runner $784, Hustler $1,594, Capo $27,378 (worked from the unrounded `slotRate`).

## 14. Phone texts and the feature switch

`shared/play/features.js` has one line per feature, `false` until the feature ships and `true` from then on:

```js
export const LIVE = Object.freeze({ work, tip, squeeze, chase, yard }); // each true or false
```

The Release 1 phone texts are written once, in `shared/content.js` `PLAY_TEXTS`, each with the `feature` it waits
for:

| Text | From | When | Feature |
|---|---|---|---|
| `nico.squeeze` | Two-Tone | `rank:1` | `squeeze` |
| `nico.wheel` | Two-Tone | `rank:2` (button: Find recruits) | `chase` |
| `jail.call` | the Consigliere | `jail` | `yard` |

`PHONE_TEXTS` holds only the texts of live features (`phoneTexts(live)` builds it), so until a feature ships its text
is nowhere: the phone never mentions a move the game cannot make, and the server does not accept its id in
`/api/phone/sync`. **A feature package turns its text on** by flipping its line in `features.js` to `true`, in the
same commit that replaces its kind stub. Every boss its `when` already holds for gets the text on the next look at
the phone.

## 15. Copy and content safety

`server/game/copycheck.js`: `copyCheck(label, strings, { max = 160, nightlife })` throws with every problem listed,
`copyErrors(…)` returns them. `strings` can be a string, an array or an object (nested is fine). Every kind's test
runs it over its own strings: skin titles, captions, counterpart lines, stamps, texts. The rules (`COPY_RULES`) are
the game's content lines: an 18+ noir game with blood and adult language, but no minors or age play, no sexual
violence, no nudity or sex acts on screen, no trafficking, no slurs (the old ones hiding in crime slang included), no
gory anatomy, and players never read the Nightlife racket's internal id. Nightlife copy adds `NIGHTLIFE_RULES`
(`nightlife: true`): nobody owns, holds or breaks anybody, no age words near the trade, and the women who work there
are never cards to be judged or rated. Lines are at most 160 characters unless a kind sets its own budget.

## 16. Tests

- `test/play-engines.test.js`: the engine registry and stubs, the PRNG, bands and timing rules, and NEEDLE and POUR
  (generation, perfect, edge, missing, late, malformed, practice and reduced-motion inputs; a reduced round's
  windows last as many ms as a normal one's).
- `test/play-count.test.js`: the COUNT: the deal (the target, the fakes and their tells, scales, labels, arts),
  practice and reduced motion, the pace a careful eye can keep (0.6 s a bill PERFECT in most rounds, 0.8 s a bill
  GOOD and never out of time), every grade (perfect, slow, a slip made up, two slips, over, short, a fake counted, no
  slap, the limit), the timing rules and malformed inputs, the stage's hands (`flickOf`, `countHands`: SQUARE never
  flicks, TOSS never counts, a resting or second thumb blocks nothing, a thumb set down before GO flicks after it, the
  buttons held at the limit), the drill on each art, the copy and the hint by label, and the renderer's use of the
  shared helpers.
- `test/play-lift-scan.test.js`: LIFT and SCAN (generation, the meter and the read, practice and reduced motion,
  malformed and mistimed inputs, the drill end to end, the copy check, the stage's wiring).
- `test/play-core.test.js`: the lifecycle on a throwaway drill (`registerKind`) over both engines; every finish check;
  single use; forfeit; one stage play; expiry; the hidden-state rule; choices, passes and side plays; a broken kind
  (an expire, forfeit, choice default, housekeeping or onCollect that throws; a finish the kind refuses); the engine
  hooks (onCollect, the bust record, collect forfeits, presence); state defaults; the ledger; run mods; money units;
  the gated texts; the copy check; the routes and the dev-only drill.
- `test/simulation.test.js`: the random bot also starts, finishes, forfeits and answers plays, checking the play
  invariants at every step.
- `test/api-hardening.test.js`: the inputs whitelist, junk inputs over HTTP, the drill outside dev mode, the shared
  rate limit.
- `test/play-client.test.js` and `test/gesture.test.js`: the client hooks and their slots, the rail and fuse ring, the
  stamps, the stage's wiring (start body, meta, `gradeRound`), and the gesture classifiers.

## 17. The client: the stage, renderers and kind hooks

| File | What it is |
|---|---|
| `public/js/play/stage.js` | the stage sheet: countdown, time base, input, finish, stamp, next step, forfeit on close |
| `public/js/play/start.js` | `startPlay`, `startBody` and the renderer loader (`preloadEngine`, `preloadEngines`): a leaf module kinds import |
| `public/js/play/engines/<engine>.js` | the renderers, loaded by engine id on first use (`pour-rpm.js` is the POUR's running-engine art) |
| `public/js/play/kinds/{work,tips,squeeze,chase,yard}.js` | one module of client hooks per kind (empty stubs until their package ships) |
| `public/js/play/kinds/index.js` | collects the hooks for the views (a hook that throws is logged and skipped) |
| `public/js/play/rail.js` | the "Right now" rail under On the clock, and `fuseRing()` |
| `public/js/gesture.js` | pure gesture classifiers and `capture()` (pointer events on the stage only) |
| `public/css/play.css`, `public/css/play-<kind>.css` | the stage's look; one empty sheet per kind, already linked |
| `public/css/play-count.css` | the COUNT's stage: the bills, the tally, the pad (TOSS, COUNT, SQUARE) |
| `public/dev/play.html`, `play.js` | the stage sandbox (dev mode only, §8) |

**Starting a play.** `startPlay(kind, ref, { btn, engine? })` in `play/start.js` (`stage.js` re-exports it) posts
`/api/play/start` with `startBody(kind, ref)` (`{ kind, ref }`, plus `reduced: true` when the device prefers reduced
motion) through `act()`; with `engine` it fetches that renderer while the request is out. The director opens the
stage from any result that carries a `play` (`openStage(result.play)`), before it queues the result's outcomes. A
kind's data-act action should call `startPlay`, never build the body itself, and import it from `play/start.js`:
that module imports nothing but the action runner, so a kind file never closes an import cycle through the stage and
the outcome modal. (Kinds may import `stage.js` too: the outcome modal reads the kinds' stamps only when it draws one,
`stampOf(type)`.) After sign-in, `preloadEngines()` fetches every built engine's renderer while the browser is idle,
except the tap-on-cue ones (`DRILL_ONLY` in `start.js`: the NEEDLE and the WHACK). The stage draws those for the drill
alone: a play of any other kind on one is given back ("This round is not open yet."), with none of their words shown.

**The stage.** `openStage(play, { onReport?, local?, reduced? })` → `ctl = { play, closed, report, graded, inputs,
close(why) }`. One stage at a time: opening one closes the last (the server forfeits the old play on its own start).
- Time base: GO is `performance.now() + (goAt − play.now)` locally; inputs are whole ms from GO. The limit is
  `deadline − goAt`. The full 3-2-1 plays when `meta.countdown` is true, or (unset) when the lead without a practice
  demo is at least 1,100 ms; otherwise "Ready…". GO waits for the renderer: until it is up the stage says "Ready…",
  never GO, and a renderer that comes up more than 300 ms past GO gives the round back ("Lost the line. Try again.",
  a forfeit) rather than start it with the fuse already burning.
- Input: every finger on the stage is a press, and the thumb lets go when the last one lifts; Space or Enter is a
  finger too (only the key that pressed lets go, and a window blur or a hidden tab lets go). Inputs are timed by the
  event's own `timeStamp` (`gesture.js` `eventAge`), not by when the handler got to run, and each frame is drawn for
  the moment it reaches the screen. A finger already down at GO holds from 0 on a renderer that sets `holdAcrossGo`
  (the POUR); on a tapping engine a press before GO shows "Too early" and counts for nothing (except in the first 300 ms after
  the stage opens: that is the second tap of the double tap that opened it, and it is ignored). The COUNT sets
  `holdAcrossGo` too, with no `press`: a thumb resting on the bill at GO is no tap, it acts when it moves or lifts,
  and the COUNT says "Too early" itself for a flick, a button or a key that lands before GO. While a stage is open,
  `main.js` holds back page redraws (the view poll) and draws once when it closes (`onStageClosed`).
- Looks: kicker from the kind (`Work it`, `Street tip`, …, plus " · Round X of Y" from `meta.round`/`meta.of`), title,
  icon and hint from the engine's default art, then the play's `skin` (a string names an art; an object may set
  `{ title, icon, art, kicker, hint }`), then the kind's `stage()` hook. Practice is `params.practice` (a look may
  carry a `practice` part laid over it then); the reduced look is the device's preference or `params.reduced`. Every
  engine has a default look: the junction, the rotary and the guard wear their kinds' words (The Getaway, Call
  Ferro, Slip the Guard, with the practice hints), so a drill of them never says "On the job" or "Tap". On an
  upright phone the HOLD drill's face and ring take the art's width.
- Finish: when the renderer says it is done or time is up, the stage posts `/api/play/finish { id, inputs }` and shows
  the server's report as a stamp (`outcome.js` `STAMPS[report.grade]`, text `report.stamp` or the stamp's label) with
  effect chips (`time`, `jail` in ms; `cash`, `bail` in dollars; `heat`, `respect`, `loyalty`). It also grades the same
  inputs on the page with `gradeRound` (`ctl.graded`, for the sandbox). The finish has an 8 s limit and one retry on a
  dead line while the server still grades it (up to deadline + 2 s); after 250 ms the pad dims to "Counting the
  take…". A finish that fails never shows the page's own grade: it shows the grey NO WORD stamp (when a round was
  played) and says whether the round may not have counted (no answer) or did not (a server error). A report with
  `refused` shows that reason and no stamp. The stamp lands over the art; chips and buttons sit in the thumb zone.
- Next step: `report.next = { runId, at? }` shows **Next job ›** (disabled with a fuse until `at`), which calls
  `startPlay(report.kind, runId)`; `report.next = { options }` shows one button per option (walk → Walk away, again →
  Again, or the kind's `nextLabels`), which post `/api/play/next`. The first tap on any of them holds the rest until
  its request is back (they come back if it fails). Otherwise the sheet closes 0.9 s after the stamp, unless the
  kind's `onReport(report, ctl, play)` returns true.
- Closing early (Esc or the X while loading, ready or playing) posts `/api/play/forfeit { id }`, and no input counts
  from the moment the close is asked for (`openModal`'s `onClosing`), not after the fade. So does an engine that is a
  stub ("This round is not open yet.") or a renderer that fails to load or comes up too late.
- Layout: the play surface is a grid of two cells, the art and the thumb zone, stacked; on a short landscape screen
  (at most 520 px tall) the sheet takes the whole screen with the art on the left, sized by the height, and the pad
  beside it. The countdown and the "Too early" cue share the art's cell. On an upright phone (under 760 px wide, over
  520 px tall) the art sits on top, edge to edge, with a short wet-street lip, and the console takes every pixel left
  down to the footer, so no empty band opens between the two whatever bar the kind sets over the play. The console
  keeps at least `--deck` (`clamp(184px, 31dvh, 272px)`, up to 300 px on a phone 780 px tall or more); on a shorter
  screen the art narrows instead. The play surface (`play`) and the console (`deck`) are CSS size containers: inside
  the console `--deck` is its own height (`100cqh`), and every pad (the COUNT's buttons, the LIFT's pace dial and
  strip, the SCAN's map and mark, the POUR's key and the tachometer's, the MONTE's three keys, the SORT's buttons and the
  swipe mat over them (a card's dashed outline that leans the way the thumb is calling), the guard's plate, the junction's cards) sizes its controls from it, never under 44 px; the COUNT says how once (its
  hint; the flick cue only stands in for a skin with no hint), and as the console gets shorter it drops its par, then
  its hint, and keeps its fakes list at every height an upright phone gives it (`@container deck`). Desktop and
  landscape are unchanged. After a round with a next step (Next job, Walk away / Double it, Close) the console stays
  lit round its chips and buttons, and the kind fills it with what the round changed (Work It: the job's clock; Do
  Your Time: the sentence); after one with none (the sheet closes itself a moment after the stamp) it goes dark under
  the chips, so no lit, empty panel is left.

**Renderers** (`public/js/play/engines/<engine>.js`): default export `mount(el, params, api)` →
`{ slots?, inputs(t), frame?(t), press?(t), release?(t), end?(t), destroy(), holdAcrossGo? }`. `api = { area, thumb, art, params,
engine, practice, reduced, lead, limit, kind, hint, now(), sfx(name, opts), vibrate(ms), pip(i, tone), shake(), say(text),
done() }`. A renderer draws from the shared engine's own helpers (`needleAt`, `stopScore`, `fillAt`, `countWalk`), never from a
copy, and drops input the engine would refuse (a tap during the NEEDLE's restart pause, a press before the next bag).

**Kind hooks** (`public/js/play/kinds/<file>.js`, default export, all optional): `kind`, `runExtras(run, v, now)`,
`railCards(v, now)` → `[{ key, html, ready?, order? }]`, `blockerExtras('jail' | 'laylow', v, now)`, `pocketPill(v, now,
{ route })`, `outcomeExtra(o, v)` → `{ html, wire?(panel, modal), replacesStamp? }`, `stage(play, v, now)` → `{ kicker,
title, icon, art, bar, hint, nextLabels, given }` (`given`: a toast when the player walks away from the round), `onReport(report, ctl, play)`, `stamps` (`{ TYPE: { icon, cls, label,
sound } }`), `actions` (`{ name: (el, event) => void }`, registered for `data-act`). They render in: `runRow`
(`.run__extra`, in place of the ETA on a running job, before Collect on a finished one), the jail and lay-low banners on
Operations and the Hideout (`.banner__extra`), the rail after On the clock, `#pocket-pill` beside the handset, and the
operation report (after the rank-up block, or in place of the stamp). Kinds read `view.state.plays` (public) for their
own state; `state.hidden` never reaches the browser.

**Live layer.** `data-fuse="startMs:endMs"` (`fuseRing()`) burns a conic ring down every second: `--fuse` from 1 to 0,
`.is-low` in the last 10 s, `.is-out` when spent.
