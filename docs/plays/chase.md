# RED LEDGER · The Getaway

A bust on a single collect can turn into a chase. The operation report shows **SIRENS** where the BUSTED stamp would
be: 30 seconds to **Floor it** or put your **Hands up**. Floor it and three street corners come at you on a police
dispatch map. At each one a cruiser pulls across the blocked street with its light bar going; swipe down an open one.
Three clean corners and the bust mostly goes away (**GOT AWAY**), two and it half goes away (**WINGED**), fewer and
running cost you more (**BOXED IN**). Hands up, closing the report, or letting the fuse burn out is today's bust,
exactly.

The bust is applied first, as today, and the chase gives some of it back: nothing about an ignored chase differs from
the game without the feature. Spec: PLAN §3.4; the play framework it runs on: [README.md](README.md).

| file | what |
|---|---|
| `shared/play/junction.js` | the JUNCTION engine (pure, public; the server grades with it, the stage pre-grades with it) |
| `server/game/kinds/chase.js` | the kind: the offer on a bust, the penalty on Floor it, the refunds, Hands up, the fuse |
| `server/game/story.js` | `OUTCOME_LINES.escaped`, `.winged`, `.boxed`: the report lines |
| `public/js/play/engines/junction.js` | the stage renderer (the dispatch map, the exit cards, swipes/taps/arrow keys) |
| `public/js/play/kinds/chase.js` | the client hooks: SIRENS in the report, the rail card, the stage look, the result |
| `public/css/play-chase.css` | both of the above |
| `test/chase.test.js` | engine, kind, HTTP, and client copy/sounds/markup |

The feature switch is `LIVE.chase` in `shared/play/features.js` (on). With it off the kind refuses every call with
"Not open yet." and `onCollect` never offers a chase.

## 1. When a chase is offered

`onCollect` (the framework's hook after `resolveRun`, README §10) offers a chase when all of these hold:

- the collect was a single collect (`POST /api/ops/collect`): **Collect all never chases**, and a raid is not a
  collect at all;
- the outcome is `busted` and `ctx.bust.runId` is this run;
- no chase is already on the books (`s.plays.chase` is null): one at a time;
- it is the tutorial (`isPractice(s, 'junction')`: the boss has never started a chase), which is always offered and
  draws nothing; or else `ctx.rng() < chaseChance(s, run)`, drawn after every existing draw of the collect.

`chaseChance = min(0.85, 0.40 + 0.15 × crewQuality(m) per Wheelman on the job + 0.04 × Armored Cars level)`.

The offer: `s.plays.chase = { id: 'c-<runId>', runId, opId, at, until: at + 30 000, tutorial, started: false }`
(public), the refund bag `s.hidden.chase = { id, at, wheel, pen: null, term, cut, refund }` (hidden: the bust record
from `ctx.bust` plus each arrested member's `jailUntilAfter` / `loyaltyAfter`; `term` is the identity of the sentence
the bust left, `server/game/jail.js` `termOf`, and `cut` Do Your Time's cut on it then), and
`outcome.chase = { id, until, tutorial }` on the collect's result for the SIRENS panel. The id comes from the run, not `s.seq`, so an ignored chase leaves the
state exactly as today's bust left it.

## 2. Floor it: the penalty, then the round

`POST /api/play/start { kind: 'chase', ref: <chase id>, reduced? }` (allowed in jail).

- Refused with "The sirens have moved on." (`play_gone`) when the chase is gone, already started, or not this one;
  "Too late to run. They have you." (`play_gone`) past the fuse.
- **The committed penalty lands now**: the bust's own sentence grows by 25% of the time the bust added
  (`lengthenJailBy(s, now, ms)` from `server/game/jail.js`, shared with Do Your Time: `until' = until + ms`, bail
  scaled to the longer term, `stats.jailSeconds` grows), and heat +4. Out on bail by then (or back inside on a new
  charge, a sentence the bust never gave), only the heat lands. Bag: `pen = { jailMs, heat, until, intact, term, cut }`
  (`intact`: the term is still exactly the bust's; `term` and `cut`: the sentence and its cut at Floor it).
- The JUNCTION round is prepared with `opts: { wheel, scanner }` (the best Wheelman on the job, the Police Scanner
  level); `practice` is the tutorial. `meta: { tutorial, op }`. The stage opens on top of the report.

## 3. JUNCTION, the engine

Input `{ turns: [{ j, d: 'L' | 'U' | 'R', at }] }`, offsets from GO, at most one turn per corner (`maxInputs` 3).

| | value |
|---|---|
| corners | 3; corner `j` starts at `j × legMs` (2 600 ms; 3 600 in the tutorial) |
| the light | seeded 500–1 200 ms into the corner, shows 350 ms (+100 ms per Police Scanner level, ×1.8 in the tutorial) |
| blocked exits | 1, 1, 2 (corner by corner), out of three (left, straight, right) |
| window | 1 000, 850, 700 ms after the light (×1.8 in the tutorial, +200 ms with a Wheelman) |
| too soon | a turn less than 150 ms after the light is a guess, and crashes |
| Wheelman | calls a turn 300 ms into each corner; right 50% + skill/2 of the time (otherwise a blocked street) |
| grade | one point per clean corner: 3 PERFECT, 2 GOOD, else MISS (the tutorial never grades below GOOD) |
| limit | `limitMs = 3 × legMs`; `floorMs` = the last corner's start |

A corner's mark is `clean`, `early`, `late`, `blocked` (into the lights) or `hesitated` (no turn). `gen` returns
`{ v, legMs, earlyMs, lightMs, limitMs, practice, reduced, wheel: { name, face, gender } | null, junctions: [{ at,
reveal, window, sign, exits: [{ d, kind, street }], blocked: [d], hint: { d, at } | null }] }`. Exit kinds: Alley,
Bridge, Market, Tunnel, Docks, Overpass, each with Port Carmine street names. The board is public (the light has to be
drawn), so what a chase is worth is bounded by the kind, never by the engine.

## 4. Results

`POST /api/play/finish { id, inputs }`. The report merges the kind's fields over the engine's grade (README §3):

| engine grade | report `grade` | `stamp` | what changes |
|---|---|---|---|
| PERFECT | `GOT_AWAY` | GOT AWAY | half the seizure back, plus 25% of the job's average pay; the term goes back to what it was before the bust (or free) while it is still exactly that term, otherwise it is cut by the bust's time and the penalty; arrested crew walk (jail and the 10 loyalty undone); the bust's respect back; the bust leaves 6 heat instead of its own (`heatDelta`), and the penalty's 4 come off; `stats.getaways`; a Wire line at Associate and up, once per clock hour |
| GOOD | `WINGED` | WINGED | the penalty and half the bust's jail time come off (the boss walks if that covers the rest); arrested crew walk; the penalty heat back; `stats.closeCalls` |
| MISS, late | `BOXED_IN` | BOXED IN | nothing back: the bust stands and so does the penalty |

Report fields: `grade, stamp, line, effects [{ k: 'cash' \| 'jail' \| 'heat' \| 'respect', v }]` (jail in ms, signed),
`clean` (clean corners), `marks`; GOT AWAY adds `refund, take, freed [{ id, name }], rankUp?`; WINGED adds `freed`.
`line` is one of `OUTCOME_LINES.escaped / winged / boxed`, picked by the chase's id (no rng). A log line goes with each
("Got away after …", "Winged after …", "Boxed in after … Running cost you …").

- **Hands up** (the SIRENS button, closing the report): `POST /api/play/forfeit { id: <chase id> }`, reached through
  the kind's `take()` while the chase is not started: `{ grade: 'HANDS_UP', stamp: 'BUSTED', effects: [] }`, and the
  state is today's bust exactly.
- **The fuse**: an unstarted chase past `until` is dropped by `housekeeping` (no rng): today's bust. The client lands
  BUSTED on its own clock and sends nothing.
- **Forfeiting the started round** (closing the stage) or **expiry** (never finished): BOXED IN.
- Every chase is settled within 60 s of the bust (fuse 30 s, at most 3.2 s to GO, 10.8 s of round, then housekeeping).
- **The sentence moves only through `server/game/jail.js`** (shared with Do Your Time): `lengthenJailBy` for the
  penalty, `releaseJailBy` for what a good run gives back (time that is no longer owed comes back in full, with no
  5 s floor, and the boss walks when it covers the rest). A GOT AWAY that puts back the term from before the bust
  keeps what was used of Do Your Time on it.
- **Only the chase's own sentence.** GOT AWAY and WINGED give time back only while the sentence running is the one
  the chase ran from (its identity, `term`, merged into or not). Bail mid-chase and a fresh charge: the new sentence is
  left alone, and the report's jail chip says nothing; the cash, respect, heat and crew parts still land.
- **What a cut already took is not given back twice.** Do Your Time waits while a chase is on the books (yard.md §1),
  but a call or an envelope that was already open when the bust landed can still cut the merged sentence while the
  sirens wait. A cut takes the same share of every part of the time left, so the give-back is scaled to what is left
  of it: the bust's time × (1 − cut now) / (1 − `cut` at the bust), the penalty likewise from Floor it. The 50% cap
  holds whatever the order.
- **One stage play at a time, with Do Your Time too.** Floor it while a call or an envelope is open hangs it up (the
  attempt is spent, nothing else). The page offers neither move while the sirens are up; a start sent over a running
  chase anyway forfeits it first, as any start does, and that is BOXED IN (running was committed).
- `stash` never goes negative: a getaway only adds.

## 5. On the client

- **SIRENS** (`outcomeExtra`, `replacesStamp`): a 14 px light bar across the top edge flashing red and police blue in
  turn, the light it throws pulsing down the panel and its border catching it, the job, a 62 px fuse ring with a
  police car, **Floor it** (the red primary, glowing) and Hands up (ghost). While it waits the report's own buttons and
  the bust's line step aside and its numbers sit back. A 'sting' when it opens and four 'buzz' pulses 1.1 s apart, then
  the bars carry on in silence. Floor it starts the play (`startPlay('chase', id, { engine: 'junction' })`), and the
  director opens the stage over the report. While the stage runs the report under it is hidden (`.is-under-stage`,
  `visibility: hidden`) and its lights paused, so the page paints only the chase (measured: 33 ms frames back to 17).
- **The stage** (`engines/junction.js`): a dispatch map of the junction (rooftops, crossings, the exit art at the end of
  each street, your black sedan in a siren-red medal) and, in the thumb zone, the radio (Dispatch, or the Wheelman's
  face and calls) and three exit cards. Swipe (recognised at 40 px of travel, timed then), tap a card (timed from the
  touch), or press ← ↑ →. The light: a cruiser pulls across the blocked street with its light bar strobing, the beam
  sweeps down the street and across its card, and the card says the street is shut (the cruiser over a striped
  **Blocked** barrier, its own exit gone under it, the card a step back) while the open streets' arrows wake up and
  nudge the way to swipe, so the brightest card never reads as the way out. Every real chase keeps the rule under the
  cards in a word ("Swipe away from the lights" on a phone, "Away from the lights · ← ↑ →" on a desk), lit while the
  light is on; the tutorial has its own pulsing chip instead. A clean turn: 'tap', skid sparks, the map slides away; a crash: 'shot',
  a jolt, a cracked windshield, a 40 ms buzz. Reduced motion: no slide, no jolt, no strobe; the light is a still
  dashed outline with a word ("Lights on the tunnel"), also said to screen readers.
- **The stage's stamp**: GOT AWAY, WINGED or BOXED IN lands on the map, its chips right under it (the veil darkens the
  map alone and the zone's frame goes with the cards), for a beat before the stage closes. Under the chips, County's
  clock (Do Your Time's sentence card, `kinds/yard.js sentenceCard`, without the 50% bar) rolls from the time the boss
  had to where the chase left it, 450 ms after the result: up after a BOXED IN, down after a getaway, "Walked free"
  when it covered the rest; then the corners as they went (`routeHtml`: each sign and what the stage called there,
  "Clean", "Too soon", "Too slow", "Into the lights", "Froze"), so a run that ended boxed in shows where it went wrong
  and the phone's zone is not left as plain sheet. The stage holds itself open for that beat (`onReport` returns
  true) and closes on the report 2.3 s after the result (1.85 s with reduced motion, where nothing rolls), or at once
  on Esc or the X. On a desk (760 px wide and tall or more) the thumb zone is 350 px tall from the start (390 px from
  860 px tall), so the sheet does not grow when the result lands.
- **The result** (`onReport`): the report shows GOT AWAY, WINGED or BOXED IN where SIRENS was, the chips of what it
  changed, who walked, the result's line in place of the bust's ("Before the chase" over the bust's numbers), Post
  bail repriced or gone, and its buttons back ("Back to work" when the run put the boss back on the street; a boss
  still in County keeps the bust's "Lick your wounds" next to Post bail). A GOT AWAY that left no time to serve
  says **Walked free** on its jail chip; time chips count whole seconds rounded up, as the stage's chip, the jail
  clock and the log do (a 15.25 s penalty is +0:16 everywhere, "16s more in County" in the log). A
  tutorial chase run without a single swipe says "You froze at every corner. In a real chase, that is Boxed in."
- **The page never guesses a result.** When the stage closes without the server's report (closed mid-round, or the
  finish's answer was lost on the way back) the panel says "Asking around…" and asks the server (`GET /api/state`,
  every second for up to 20 s) until the chase is settled, then lands what the chase's own log line says ("Got away
  after …", "Winged after …", "Boxed in after …"; a BOXED IN shows the penalty's chips, worked out from the views
  before and after Floor it). When Floor it gets no answer, the page asks once: a chase still waiting puts SIRENS back
  (fuse and all); one that started (the answer was lost) is put down with a forfeit, BOXED IN with its report, as the
  server would expire it; one that is gone is today's bust (or what its log line says). When it still cannot tell, the
  panel shows the "No word" stamp, "No word from the street. Check your sheet." and a Refresh button, never a grade.
- **Still in County** after the chase (boxed in, winged short of the door, or hands up): Do Your Time's row comes into
  the report above its buttons (`kinds/yard.js` `reportRow`) when the call or the envelope can start, so the call is
  one tap away; the jail banner on Operations and the Hideout has it too. Ferro's jail texts wait until the chase is
  settled (`public/js/phonebook.js`), so a boss who gets away is never told about the call. A report the chase made
  taller than the screen scrolls (`fitReport`, from `kinds/yard.js`), and on the narrowest phones (under 380 px) the
  result stamp shrinks a little to stay on one line.
- **The rail**: a chase still on offer after a reload has a ready card on "Right now" with the fuse ring, Floor it and
  Hands up (`data-act="chase-run"` / `"chase-up"`).
- Stamps: `GOT_AWAY` (race car, `stamp--gotaway`, 'cash'), `WINGED` (bleeding wound, `stamp--winged`, 'coins'),
  `BOXED_IN` (handcuffs, `stamp--busted`, 'busted'). Sounds are the existing ones only.
- The dev sandbox (`/dev/play.html`) has a "Junction · map" option (and the drill takes `junction`).

## 6. Dev and QA

`POST /api/dev/bust` (dev mode only, like the other `/api/dev/*`; 404 in production): every job on the clock ends now
with risk 1 and no botch, so the next collect is a bust. Refused with "No job on the clock to bust." when there is
none.

## 7. Where this differs from the plan

- The buzz pulse while SIRENS waits is every 1.1 s, not 0.8 s (the 'buzz' sound itself will not repeat inside a
  second), and only four times: 30 s of buzzing wears on a phone speaker.
- The tutorial chase grades through the practice floor like every practice round, so it never lands below WINGED.
- The chase id is `c-<runId>` instead of a `nextId()`: an ignored chase must leave `s.seq` as today's bust left it.
- The Wire line for a getaway is limited to one per clock hour (the `getawayWire` day counter), with Wire kind 'event'.
- The corner clock is a ring in the corner of the map (the stage head is the stage's). The stage's WATCH word on a
  practice round sits in the map's top-left block, so the north exit's plate and the car stay clear.
- The fuse running out is settled by the server on its own; the client does not send a late Hands up.
