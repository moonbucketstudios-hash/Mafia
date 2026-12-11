# RED LEDGER · Work It

**Live** (`LIVE.work` in `shared/play/features.js`). Work It lets the boss do a running job's hands-on part
themselves: a few seconds on the stage, and a good round takes time off the job's clock. Nothing else changes: the
job pays, risks and resolves through the normal Collect, and a boss who never presses Work it plays exactly the game
from before.

Built on the plays foundation ([README.md](README.md)): kind `work`, engines NEEDLE, POUR, SORT and DIAL (README §7;
SORT and DIAL in §4 below), run modifiers (§12), the stage and the kind hooks (§17). Every racket's jobs of 20 s or
more get rounds; Nightlife's only once Roxie has given her word.

| File | What it is |
|---|---|
| `shared/play/skins.js` | the rules of the rounds (`WORK`), the racket table (`WORK_SKINS`), `workSkin`, `workRound`, `lastWorkAt`, `roundShare`, `spanClock`; shared by server and client |
| `server/game/kinds/work.js` | the kind: start, finish, forfeit, expire |
| `public/js/play/kinds/work.js` | the client hooks: the row's button, pips and chips, the coach mark, the rail card, the stage's kicker and run bar, the cut and the row's lunge |
| `public/css/play-work.css` | their looks |
| `public/js/views/phone.js` | one line: the On the clock widget's "Work it ›" chip |
| `shared/play/{sort,dial}.js`, `shared/play/decks.js` | the SORT and DIAL engines, and the words and looks of their decks (crates, door) and the dial |
| `public/js/play/engines/{sort,dial}.js`, `public/css/play-{sort,dial}.css` | their renderers and looks |
| `test/work.test.js` | the rules, the math, the lifecycle, the report, every racket's round, the client hooks, the copy, and one round over HTTP |
| `test/play-sort-dial.test.js` | the SORT and DIAL engines, decks and drills |

## 1. Rounds

A job's rounds are fixed when it starts (`run.work.n`, from its planned time, `runmods.js workRounds`):

| Planned time | Rounds | Round 2 opens | Round 3 opens |
|---|---|---|---|
| under 20 s | 0 (no button) | | |
| 20 s to 59 s | 1 | | |
| 60 s to 179 s | 2 | at 40% of the planned time | |
| 180 s and up | 3 | at 30% | at 60% |

Round 1 opens at the start. A round only opens when all of these hold (`workRound(run, now, lastAny)`):
- its mark has passed (`startedAt + mark × planned`);
- 10 s have passed since this job's previous round started (`WORK.gapSameMs`);
- 4 s have passed since any round started on any job (`WORK.gapAnyMs`; `lastAny` is the latest `run.work.lastAt`
  over the jobs on the clock, so no new state field);
- at least 3 s are left on the job when it opens (`WORK.minLeftMs`), else the round has lapsed.

`workRound` → `{ n, done, round, state, at }` with `state` one of `none` (no rounds), `done` (all spent), `lapsed`
(too late), `wait` (opens at `at`) or `ready`.

Who may work: not from County (jail); laying low is fine (the job is already out). Old runs (started before the
feature) have `n: 0` and never get a button.

## 2. What a round does

Only through the run modifiers (§12 of the README), inside the one clamp `applyRunMods` (never later than now, never
sooner than now + 1 s, a finished job untouched):

| Grade | Time | Also |
|---|---|---|
| PERFECT | 20% of the planned time ÷ rounds (`roundShare`): every round PERFECT = exactly 20% off | +1 loyalty for each crew member on the job, at most +3 a job (no crew: nothing) |
| GOOD | 60% of a PERFECT's share | |
| MISS | nothing | +1 heat, at most +3 a job |
| expired, or a late finish | nothing | nothing: a MISS with no heat |

No cash moves: the job pays at Collect as it always did. A 20 s job: PERFECT 4 s off, GOOD 2.4 s (stamped "GOOD
−0:03": the clock rounds up). A 60 s job: PERFECT 6 s a round, 12 s for both.

The practice round (an engine's first counted play) is the foundation's: easier, and never below GOOD.

## 3. The kind (`server/game/kinds/work.js`)

`POST /api/play/start { kind: 'work', ref: runId }`. Checks, in order, each a `GameError` (HTTP 400) that changes
nothing:

| Why | Message | code |
|---|---|---|
| no such run | That job is not on your books. | `bad_ref` |
| in jail | You can't work a job from County. | `jailed` |
| the racket's engine is not built, or a Nightlife job without Roxie's word | Not open yet. | `not_open` |
| no rounds | This job runs itself. Nothing to work. | `no_round` |
| every round spent | You have worked every round of this job. | `no_round` |
| the job has ended | That job is done. Collect it. | `no_round` |
| under 3 s left | Too late to work this one. Let it finish. | `no_round` |
| before the round's mark | Round 2 opens in 0:41. | `wait` |
| inside a gap | Catch your breath. Next round in 0:06. | `wait` |

Then it deals the play on the racket's engine (`prepare`, practice per engine; a SORT round from its racket's deck,
`opts: { deck }`), and **spends the round**:
`run.work.done` gets `'O'` (open) and `run.work.lastAt = now`. The spec carries
`skin: { title, icon, art, kicker: racket name, hint }` and `meta: { round, of }`.

`run.work.done` holds a letter per round started: `'O'` while its play is open, then `'P'`, `'G'` or `'M'` (graded,
expired or late), or `'F'` (forfeited). Only `'P'`, `'G'` and `'M'` are rounds played; `'F'` is spent all the same.

- **finish**: refuses with "That job is off the books. The round did not count." (`run_gone`) if the job was
  collected meanwhile, and "That round is over." if the round is no longer the open one, before writing anything.
  A late finish is an expiry. Otherwise: the letter, the shave (`addRunMod` + `applyRunMods`), the heat or the
  loyalty, the stats.
- **forfeit** (Esc, the X, another start, a Collect): `'F'`, no heat, no time, report `{ grade: 'FORFEIT', stamp:
  null, effects: [] }`. The round is not given back (its params were public before GO).
- **expire**: a MISS with no heat, `expired: true`.

Stats on every round played to its end: `rounds`, `perfects`, `perfectStreak`, `bestPerfectStreak`.

Report (`POST /api/play/finish` → `result.report`, with the foundation's `id`, `kind`, `ref`, `score`, `parts` …):

```js
{
  grade: 'PERFECT' | 'GOOD' | 'MISS',
  stamp: 'PERFECT −0:12',            // the grade, and the time taken off when there is any
  effects: [{ k: 'time', v: -12000 }, { k: 'heat', v: 1 }, { k: 'loyalty', v: 1 }],
  run: { runId, endsAt },            // the job's end now (the server's word; the row counts down to it)
  next: { runId, at? } | null        // the job to work next: Next job › on the stage
}
```

`next` is the job whose round opens soonest, now or within 10 s (`at`: the stage burns the button down until then),
another job before this one, then the one that ends soonest. `null` when nothing is in reach: the stage closes by
itself after the stamp.

## 4. Rackets (`shared/play/skins.js WORK_SKINS`)

| Racket | Engine · art | Title (stage) | Medal | Job titles |
|---|---|---|---|---|
| Street | NEEDLE · sweep | Lift a Wallet | robber-hand | Sell Dime Bags: Make the Handoff · Boost a Car: Spark the Wires · Stick Up a Liquor Store: Case the Register · Break a Deadbeat's Legs: Lift His Wallet |
| Rackets | NEEDLE · gauge | Lean on Him | brass-knuckles | |
| Narcotics | POUR · scale | Bag It | powder-bag | Carry a Package: Weigh the Package · Cook a Batch: Cut the Batch |
| Arms | SORT · crates | Check the Crates | wooden-crate | |
| Nightlife | SORT · door | Work the Door | door-watcher | (only once Roxie has given her word) |
| Heists | DIAL · dial | Crack the Dial | combination-lock | |

The stage's kicker is the racket's name and the round: "Narcotics · Round 1 of 2" (a one-round job: "Street ·
Work it").

**On or off.** `workSkin(op, state).on` is `engineBuilt(engine)` from `shared/play/index.js` and the racket's gate:
Nightlife has `gate: 'roxie'`, open when `viceOpen(state)` holds (the story flag `vice_open` on the server, the view's
`flags.viceOpen` in the browser: the same function reads both). A Nightlife job can only start once she has given her
word, but an old save may hold one from before that rule: it runs itself, as it always did. `workSkin` also names the
SORT deck (`deck: 'crates' | 'door'`, the art), which the server passes to `prepare`; the SORT and DIAL skins take
their title, medal and hint from `shared/play/decks.js`, so the row, the stage and the renderer say the same words.

| Engine | The move | One round |
|---|---|---|
| SORT · crates | six crates, one at a time: swipe right (or LOAD, or →) on good iron, left (KICK BACK, ←) on a gun with its serial still on it, rust or a cracked stock | each card up 1.3 s (1.95 s in practice); 6 right PERFECT, 4-5 GOOD; about 9 s |
| SORT · door | six guests at the Paradise Lounge: let in, or turn away the Morals Squad, the Herald's camera, the Vescari rose and the man on Roxie's list. Only men come to the door: the women who work at the Lounge are never on a card | as the crates |
| DIAL | the inside man's slip gives three numbers; turn the dial (drag, or ← →) to each and lift (or Enter) on it: a click every number, a knock one off, a double click on it | dead on 1.0, one off 0.7, two off 0.3; PERFECT 2.7, GOOD 1.5; 10 s (13 s in practice) |

## 5. The client (`public/js/play/kinds/work.js`)

Hooks (README §17):
- **runExtras** (each job row in On the clock, Operations and the Hideout): a red **Work it** button
  (`data-act="work-it"`, with the racket's medal icon) and a pip per round (spent: white-hot PERFECT, red GOOD, dark
  MISS; ember: ready now; dim: not yet). While the next round waits, a chip "Round 2 · 0:41" counting down
  (`data-cd-on="run"` redraws the row when it opens). Once every round is spent (or the rest lapsed), a "Worked
  −0:24" chip with the checked shield. Nothing in jail, nothing on a finished row (Collect has the row), nothing on
  jobs with no rounds.
- **The coach mark**: on the first row that gets the button, until the boss's first round or a tap on it (stored in
  `localStorage['rl.coach.work']`): "Work it: do the job yourself and it finishes sooner."
- **railCards**: with two or more jobs on the clock and a round ready, one "Right now" card: "Work the board", "2 rounds
  ready" and "<job> first", with a Work it › button for the job that ends first (with one job the row's button says
  it all).
- **The row on a phone** (under 760 px): the button or chip takes the right of the row, so the job's clock moves over
  it and the name keeps the room it had before Work It, two lines at most (CSS only, `play-work.css`; the row's
  markup is unchanged).
- **stage**: the kicker, and the mini run bar over the play: the job, its countdown, its progress, a hatched white-hot
  ghost over the stretch a PERFECT would cut and the mark "Perfect −0:04".
- **onReport**: the bar's cut flashes and goes dark, its countdown rolls down to the new end; once the sheet is gone
  the row's progress bar lunges forward with a white-hot ghost (400 ms) and its digits roll.
- **The phone**: the On the clock widget shows a small "Work it ›" chip on each job with a round ready (the widget
  already links to Operations).

The rules on the client are the shared ones (`workRound`), so a button never shows for a round the server would
refuse; the server is still the judge (a refusal is a toast).

## 6. Rules kept

- Ignoring Work It is today's game: no state is written until a round starts, and `run.work` was already on every run.
- Every player-facing string passes `copyCheck` in `test/work.test.js` (the Door under the Nightlife rules).
- The sounds are the stage's own; no new ones.
