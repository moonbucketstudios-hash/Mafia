# RED LEDGER · Work It

**Live** (`LIVE.work` in `shared/play/features.js`: the switch for the whole feature, server and page). Work It lets the boss do a running job's hands-on part
themselves: a few seconds on the stage, and a good round takes time off the job's clock. Nothing else changes: the
job pays, risks and resolves through the normal Collect, and a boss who never presses Work it plays exactly the game
from before.

Built on the plays foundation ([README.md](README.md)): kind `work`, engines COUNT, POUR (the scale and the rpm
reading), SORT and DIAL (README §7; SORT and DIAL in §4 below; COUNT in README, COUNT), run modifiers (§12), the stage
and the kind hooks (§17). Every racket's jobs of 20 s or more get rounds; Nightlife's only once Roxie has given her
word. No Work It round is a tap-on-cue game: the NEEDLE and the WHACK stay in the dev drill and the sandbox (the
owner's decision).

| File | What it is |
|---|---|
| `shared/play/skins.js` | the rules of the rounds (`WORK`), the racket table (`WORK_SKINS`), `workSkin`, `runEngine`, `roundMsOf`, `minLeftMs`, `workRound`, `perfectCut`, `nextRound`, `lastWorkAt`, `roundShare`, `spanClock`; shared by server and client |
| `server/game/kinds/work.js` | the kind: start, finish, forfeit, expire |
| `public/js/play/kinds/work.js` | the client hooks: the row's button, pips and chips, the coach mark, the rail card, the stage's kicker and run bar, the cut, the job's clock in the result and the row's lunge |
| `public/css/play-work.css` | their looks |
| `public/js/views/phone.js` | the On the clock widget's "Work it" mark (and its count in the widget's label) |
| `shared/play/{sort,dial}.js`, `shared/play/decks.js` | the SORT and DIAL engines, and the words and looks of their decks (crates, door) and the dial |
| `public/js/play/engines/{sort,dial}.js`, `public/css/play-{sort,dial}.css` | their renderers and looks |
| `test/work.test.js` | the rules, the math, the lifecycle, the report, every racket's round, the client hooks, the copy, and one round over HTTP |
| `test/play-sort-dial.test.js` | the SORT and DIAL engines, decks and drills |
| `test/plays-together.test.js` | the owner's mapping job by job, no tap-on-cue round anywhere a player reaches, the ceilings played for real, and Work It with the other four features |

## 1. Rounds

A job's rounds are fixed when it starts (`run.work.n`, from its planned time, `runmods.js workRounds`):

| Planned time | Rounds | Round 2 opens | Round 3 opens |
|---|---|---|---|
| under 20 s | 0 (no button: Lift Some Wallets, 8 s, never offers Work It) | | |
| 20 s to 59 s | 1 | | |
| 60 s to 179 s | 2 | at 40% of the planned time | |
| 180 s and up | 3 | at 30% | at 60% |

Round 1 opens at the start. A round only opens when all of these hold (`workRound(run, now, lastAny)`):
- its mark has passed (`startedAt + mark × planned`);
- 10 s have passed since this job's previous round started (`WORK.gapSameMs`);
- 4 s have passed since any round started on any job (`WORK.gapAnyMs`; `lastAny` is the latest `run.work.lastAt`
  over the jobs on the clock, so no new state field. Collecting the job that holds the latest start lifts the gap
  with it: the gap only paces the rounds, the ceilings are per job);
- a PERFECT can still take time off the job (`minLeftMs(engine, art, practice)`), else the round has lapsed.

**Time for the cut.** A round on a job's last seconds could only stamp a PERFECT with nothing taken off: a human round
takes the countdown and a few seconds of play, and the clamp never ends a job sooner than a second after the finish.
So a round opens only while the job has the round's own time (`WORK.roundMs`: the countdown and a typical honest round
on its engine; a look that plays shorter than its engine has its own entry, `'pour:rpm'`; `roundMsOf(engine, art)`
reads them), the clamp's last second (`WORK.floorMs`) and 4 s for the cut itself (`WORK.minCutMs`, the smallest share
of any job: 20% of a 20 s job) left on its clock. PLAN §3.1 had 3 s; that let rounds open that could not cut.

| Engine | A typical round | The job needs left | Where it comes from |
|---|---|---|---|
| POUR · rpm | 4 s | 9 s | one key held 0.6-1.5 s, the engine settles 0.15-0.3 s after it comes off |
| POUR · scale | 6 s | 11 s | two bags |
| SCAN | 6 s | 11 s | a par of 3.4-4.8 s, the limit 6.5 s (Street Tips only) |
| LIFT | 7 s | 12 s | a steady human draw clears in 4.8-5.5 s, the limit 7.5 s (Street Tips; the pickpocket's look) |
| COUNT | 8 s | 13 s | a par of 3.5-6.9 s (5.5 s on average), the limit 8-9.7 s |
| SORT | 8 s | 13 s | six cards, about 9 s |
| DIAL | 9 s | 14 s | the limit 10 s |
| NEEDLE | 5 s | 10 s | the dev drill only |

Each figure adds the countdown (0.9-1.2 s) to the play. Sell Dime Bags (20 s, COUNT) can be worked for its first 7 s.
A job too short for any round (under 20 s) simply never offers Work It; no round is shortened below its tested par to
fit one in.

A round started at the last moment and played at a normal pace takes at least 4 s off, or its whole share when that
is the smaller (`perfectCut(run, t)` is what a PERFECT takes off when the round starts at `t`). A slower round can
still run into the clamp: the stamp and the chips then say what was really taken off.

**A practice round runs longer.** An engine's first round (and a SORT deck's, and each of the POUR's two looks': §3)
has the 2 s ghost-finger demo before GO and its engine's softer pace, so it is sized as one: `WORK.practiceMs` is the
extra time an honest round at the practice pace takes, its slowest seeds included.

| Engine | Extra on a practice round | Why | The job needs left |
|---|---|---|---|
| POUR · rpm | + 2 s | the demo; one key, 1.3× slower | 8 s |
| POUR · scale | + 2.5 s | the demo; two fills, 1.3× slower | 10.5 s |
| LIFT | + 2 s | the demo (the same clock) | 11 s |
| SCAN | + 4.5 s | the demo; par ×1.4 | 12.5 s |
| SORT | + 3 s | the demo; every card up 1.5× as long | 13 s |
| COUNT | + 4 s | the demo; a par of 6.5-8.1 s (1.5× a short stack) | 14 s |
| DIAL | + 4.5 s | the demo; 1.3× the time | 15.5 s |

A practice round is the engine's lesson, and it never grades below GOOD, so it opens while a PERFECT at its pace can
still take a second off (`WORK.practiceCutMs`, the least a stamp shows), not 4 s: the very first Work It round a new
boss meets, the practice COUNT on Sell Dime Bags, stays open for the job's first 6 s (a seasoned boss: 7 s). The row's
button, the rail card and the run bar all size it the same way, from the boss's own counters (`s.plays.seen`, the
server's or the view's: `workRound(run, now, lastAny, seen)`, `perfectCut(run, t, lastAny, seen)`,
`nextRound(runs, now, lastAny, { seen })`), so the bar's "Perfect −0:02" is what a PERFECT at the practice pace
really takes off. The practice round itself is never shortened.

`workRound(run, now, lastAny, seen)` → `{ n, done, round, state, at, until }` with `state` one of `none` (no rounds), `done` (all spent),
`lapsed` (too late), `wait` (opens at `at`) or `ready`; `until` is the last moment the round can open (the row's
button goes when it passes).

Who may work: not from County (jail); laying low is fine (the job is already out). Runs started before the plays
foundation have `n: 0` and never get a button; runs started since (`planRun`) have their rounds, so jobs already on
the clock when Work It goes live can be worked at once.

## 2. What a round does

Only through the run modifiers (§12 of the README), inside the one clamp `applyRunMods` (never later than now, never
sooner than now + 1 s, a finished job untouched):

| Grade | Time | Also |
|---|---|---|
| PERFECT | 20% of the planned time ÷ rounds (`roundShare`): every round PERFECT = exactly 20% off | +1 loyalty for each crew member on the job, at most +3 a job (no crew, or a crew all at 100: nothing, and the job keeps its points) |
| GOOD | 60% of a PERFECT's share | |
| MISS | nothing | nothing: the round is spent |
| expired, or a late finish | nothing | nothing: a MISS |

No cash moves: the job pays at Collect as it always did. A 20 s job: PERFECT 4 s off, GOOD 2.4 s (stamped "GOOD
−0:02": the stamp rounds the cut down to the second, so it never claims more than was taken off: a 7.5 s cut on Break
a Deadbeat's Legs says "−0:07"; the chips and the run bar round the same way, and the report carries the exact ms). A 60 s job: PERFECT 6 s a round, 12 s for both. The chips report what really changed: no loyalty chip
when nobody on the crew could gain.

**No heat for a MISS.** PLAN §3.1 had +1 heat on a MISS. Walking away (Esc, the X) is neutral on the stage, and a
round left to expire or finished too late must cost no more than sending nothing (README §6), so that heat only ever
landed on players who played a bad round to its end; a script never paid it. A MISS now costs the round, nothing
more. Walking away after GO does break the PERFECT streak (§3).

**The ceiling.** A perfect bot takes 20% off every worked job, +25% $/min on long jobs. On the shortest ones it is a
little more, +25-27% on 20-45 s jobs: Collect opens a second before the end (an old rule), and that second is not
shaved (Dime Bags cycles in 19 s unworked, 15 s worked: +26.6%). Human play lands at +16-19%.

The practice round (an engine's first counted play) is the foundation's: easier, and never below GOOD. When that
floor is all that made it a GOOD, its stamp says WARM-UP (with the GOOD's cut: "WARM-UP −0:02"), not GOOD, so the
stamp never calls a board of misses good; the grade, the cut and the stats are still a GOOD's.

## 3. The kind (`server/game/kinds/work.js`)

`POST /api/play/start { kind: 'work', ref: runId }`. Checks, in order, each a `GameError` (HTTP 400) that changes
nothing:

| Why | Message | code |
|---|---|---|
| the switch is off (`LIVE.work`) | Not open yet. | `not_open` |
| no such run | That job is not on your books. | `bad_ref` |
| in jail | You can't work a job from County. | `jailed` |
| the racket's engine is not built, or a Nightlife job without Roxie's word | Not open yet. | `not_open` |
| no rounds | This job runs itself. Nothing to work. | `no_round` |
| every round spent | You have worked every round of this job. | `no_round` |
| the job has ended | That job is done. Collect it. | `no_round` |
| too little left for a cut (§1, `minLeftMs`) | Too late to work this one. Let it finish. | `no_round` |
| before the round's mark | Round 2 opens in 0:41. | `wait` |
| inside a gap | Catch your breath. Next round in 0:06. | `wait` |

Then it deals the play on the racket's engine (`prepare`; a SORT round from its racket's deck, `opts: { deck }`), and
**spends the round**:
`run.work.done` gets `'O'` (open) and `run.work.lastAt = now`. The spec carries
`skin: { title, icon, art, kicker: racket name, hint }` and `meta: { round, of }`.

**Practice.** An engine's first counted play is its practice round (the foundation's: easier, the ghost-finger demo,
never below GOOD). A SORT deck has its own tells, so each deck also gets one: the first crates round and the first door
round are both practice, whatever was played before (`s.plays.seen['sort:crates']`, `['sort:door']`, counted beside
the engines). The POUR's two looks are two moves, so each gets one too (`['pour:scale']`, `['pour:rpm']`): a boss whose
first pour was the Running Engine tip or Spark the Wires still meets Bag It's two bags with its demo. The kind asks
`isPractice(s, engine, look)` and `prepare()` counts the look (README §3).

`run.work.done` holds a letter per round started: `'O'` while its play is open, then `'P'`, `'G'` or `'M'` (graded,
expired or late), or `'F'` (forfeited, or refused from County). Only `'P'`, `'G'` and `'M'` are rounds played; `'F'`
is spent all the same.

- **finish**: refuses with "That job is off the books. The round did not count." (`run_gone`) if the job was
  collected meanwhile, and "That round is over." if the round is no longer the open one, before writing anything.
  A boss who went to County since the round was dealt (a bust on another job, from another tab) gets "You are in
  County now. The round did not count." (`jailed`): the round is written `'F'`, nothing else changes. A late finish
  is an expiry. Otherwise: the letter, the shave (`addRunMod` + `applyRunMods`), the loyalty, the stats.
- **forfeit** (Esc, the X, another start, a Collect): `'F'`, no time, report `{ grade: 'FORFEIT', stamp: null,
  effects: [] }`. The round is not given back (its params were public before GO). A forfeit after GO resets the
  PERFECT streak (it is not counted as a round played): a bad round cannot be walked away from to keep a streak.
- **expire**: a MISS, `expired: true`.

Stats on every round played to its end: `rounds`, `perfects`, `perfectStreak`, `bestPerfectStreak`.

Report (`POST /api/play/finish` → `result.report`, with the foundation's `id`, `kind`, `ref`, `score`, `parts` …):

```js
{
  grade: 'PERFECT' | 'GOOD' | 'MISS',
  stamp: 'PERFECT −0:12',            // the grade (WARM-UP for a practice GOOD that was only the floor), and the time taken off when there is any
  effects: [{ k: 'time', v: -12000 }, { k: 'loyalty', v: 1 }],   // what really changed
  run: { runId, endsAt },            // the job's end now (the server's word; the row counts down to it)
  next: { runId, at? } | null        // the job to work next: Next job › on the stage
}
```

`next` (`nextRound` in skins.js, the same pick as the rail card's) is among the rounds ready now or within 10 s (`at`:
the stage burns the button down until then) the one that takes the most time off together with the best round after
it: a job about to lapse goes first when the other can wait, and the bigger cut when only one of the two can be had.
Ties: another job before this one, the soonest to open, the soonest to lapse. Every round it points at can still take
at least 4 s off (§1). `null` when nothing is in reach, from County, or with the switch off: the stage closes by
itself after the stamp.

## 4. Rackets (`shared/play/skins.js WORK_SKINS`)

| Racket · job | Engine · art | Options (`opts`) | Title (stage) | Medal |
|---|---|---|---|---|
| Street (any other job) | COUNT · roll | label `take`, scale 1 | Count the Take | money-stack |
| · Lift Some Wallets (8 s: never gets a round) | LIFT · coat | coat `camel` | Lift a Wallet | robber-hand |
| · Sell Dime Bags | COUNT · roll | label `price`, scale 1 ($35-$100) | Count His Money | money-stack |
| · Boost a Car | POUR · rpm | one bag (one key) | Spark the Wires | car-key |
| · Stick Up a Liquor Store | COUNT · register | label `tape`, scale 2 ($60-$200) | Empty the Drawer | banknote |
| · Break a Deadbeat's Legs | COUNT · roll | label `owes`, scale 2 | Count What He Owes | money-stack |
| Rackets (any other job) | COUNT · envelope | label `owes`, scale 3 ($190-$530) | Count the Envelope | envelope |
| · Run a Card Game | COUNT · roll | label `take`, scale 4 ($500-$2,350) | Count the Pot | money-stack |
| · Loan Shark | COUNT · envelope | label `owes`, scale 3 | Count the Vig | envelope |
| Narcotics | POUR · scale | | Bag It (Carry a Package: Weigh the Package · Cook a Batch: Cut the Batch) | powder-bag |
| Arms | SORT · crates | | Check the Crates | wooden-crate |
| Nightlife | SORT · door | (only once Roxie has given her word) | Work the Door | door-watcher |
| Heists | DIAL · dial | | Crack the Dial | combination-lock |

The hints are the engines' own: a COUNT's says where to slap it (`count.js countHint(label)`: "… Slap it square on
the price"), the running engine's and the LIFT's come from `POUR_LOOKS.rpm` and `LIFT_LOOKS.coat`.

**A job's own round.** `WORK_SKINS[cat].jobs[id]` is a title (Narcotics' two) or a look of its own: `{ engine?, art?,
title?, icon?, hint?, opts? }`. On the racket's engine it keeps what it leaves out (the art, the medal, the hint, and
the racket's `opts` under its own); on another engine it keeps nothing of the racket's look. `workSkin(op).opts` is
what the engine's gen is dealt with: `{ art }` (a SORT round's `{ deck }`), the racket's opts, then the job's. The
server passes them to `prepare`, so the round's params carry the art, the COUNT's label and scale, the rpm reading
(`art: 'rpm'`, `bags: 1`) and the LIFT's coat to the stage. Practice stays per engine (a SORT deck and each POUR look
have their own).

The stage's kicker is the racket's name and the round: "Narcotics · Round 1 of 2" (a one-round job: "Street ·
Work it").

**On or off.** `workSkin(op, state).on` is `engineBuilt(engine)` from `shared/play/index.js` and the racket's gate:
Nightlife has `gate: 'roxie'`, open when `viceOpen(state)` holds (the story flag `vice_open` on the server, the view's
`flags.viceOpen` in the browser: the same function reads both). A Nightlife job can only start once she has given her
word, but an old save may hold one from before that rule: it runs itself, as it always did. `workSkin` also names the
SORT deck (`deck: 'crates' | 'door'`, the art), which reaches `prepare` in its opts; the SORT and DIAL skins take
their title, medal and hint from `shared/play/decks.js`, so the row, the stage and the renderer say the same words.

| Engine | The move | One round |
|---|---|---|
| SORT · crates | six crates, one at a time: swipe right (or LOAD, or →) on good iron, left (KICK BACK, ←) on a gun with its serial still on it, rust or a cracked stock. A thumb that lands on a button may still swipe the card; a button press with no swipe calls as it lifts, timed when it went down. Each card's line ends on its verdict ("Load.", "Back.") only in practice (`decks.js cardLine`). On an upright phone the console is a swipe mat: the swipe cue sits in a card's dashed outline between the hint and the buttons, leaning right or left as the thumb calls (a console under 250 px keeps the one-line cue) | each card up 1.3 s (1.95 s in practice); 6 right PERFECT, 4-5 GOOD; about 9 s |
| SORT · door | six guests at the Paradise Lounge: let in, or turn away the Morals Squad, the Herald's camera, the Vescari rose and the man on Roxie's list. Only men come to the door: the women who work at the Lounge are never on a card | as the crates |
| DIAL | the inside man's slip gives three numbers; turn the dial (drag, or ← →) to each and lift (or Enter) on it: a click every number, a knock one off, a double click on it. A lift further off than the last band (two off, three in practice) is the thumb taking a new grip and sets nothing (`dial.js liftSets`); Enter sets any number | dead on 1.0, one off 0.7, two off 0.3; PERFECT 2.7, GOOD 1.5; 10 s (13 s in practice) |

## 5. The client (`public/js/play/kinds/work.js`)

Hooks (README §17):
- **runExtras** (each job row in On the clock, Operations and the Hideout): a red **Work it** button
  (`data-act="work-it"`, with the racket's medal icon; 44 px tall on any touch screen) and a pip per round (spent:
  a white-hot dot PERFECT, a red dot GOOD, a struck-through ring MISS or given up; ember: ready now; a hollow ring:
  not yet). A hidden countdown in the button (`data-cd` at the round's `until`, `data-cd-on="run"`) redraws the row
  the moment its window closes, so the button never outlives the round. While the next round waits, a chip "Round 2
  · 0:41" counting down (`data-cd-on="run"` redraws the row when it opens). Once every round is spent (or the rest
  lapsed), a "Worked −0:24" chip with the checked shield (the cut rounded down to the second), but only when a round was
  played to its end: a job whose rounds were all given up says nothing. Nothing in jail, nothing on a finished row
  (Collect has the row), nothing on jobs with no rounds. While one round is being dealt, the other Work it buttons
  hold still (`is-held`): one start at a time.
- **The coach mark**: on the first row on the page that gets the button (On the clock, soonest done first), until
  the boss's first round or a tap on it (stored in `localStorage['rl.coach.work']`): "Work it: do the job yourself
  and it finishes sooner."
- **railCards**: with two or more jobs on the clock and a round ready, one "Right now" card: "Work the board", "2 rounds
  ready" and "<job> first", with a Work it › button for the round the server would offer as Next job › (`nextRound`:
  the most time off; with one job the row's button says it all). Beside other cards (160 px) the medal and the title
  share the top line and the rounds ready and the job take the card's width under them (the job on two lines if it
  needs them), so neither is cut off.
- **The row on a phone** (under 760 px): the button or chip takes the right of the row, so the job's clock moves over
  it and the name keeps the room it had before Work It, two lines at most (CSS only, `play-work.css`; the row's
  markup is unchanged).
- **stage**: the kicker, and the mini run bar over the play: the job, its countdown, its progress, a hatched white-hot
  ghost over the stretch a PERFECT would cut and the mark "Perfect −0:04" (played at a normal pace: never sooner
  than the round's own length and the clamp's second). And `given`: walking away from a round (Esc, the X) says
  "Round given up. The job runs on." in a toast once the sheet is gone (the stage's `shut`, README §17).
- **onReport**: the bar's cut flashes and goes dark, its countdown rolls down to the new end; once the sheet is gone
  the row's progress bar lunges forward with a white-hot ghost (400 ms) and its digits roll.
- **The job's clock** (`resultCardHtml`, `fitClock`): after a round with a next step (Next job ›, Done) the result's
  console holds, between the chips and the buttons, the job and "Time left", the time it had struck through beside the
  time it has now (the big figure rolls down once the stamp has landed, then ticks with the job), the share of the job
  worked off so far as a bar toward the 20% stop with "This job is 10% shorter. It stops at 20%." ("That is as short as
  it gets." at the stop, "Nothing came off the clock this round." after a MISS), and a pip per round. It takes only the
  room the console already has, so it never grows the sheet on a desk: a shorter console gets it without the bar and
  the note, then as the clock alone on one line (a 375×667 phone), and a console too short for even that goes without.
  A round with no next step closes the sheet a moment after the stamp, so it gets none.
- **The phone**: the On the clock widget marks each job with a round ready with a lit ember and "Work it" beside its
  clock: a status on the clock's own line, not a button (the whole widget links to Operations), and the widget's
  label counts the rounds to work. A widget too short for two jobs and "+N more" drops that line whole.

The rules on the client are the shared ones (`workRound`), so a button never shows for a round the server would
refuse; the server is still the judge (a refusal is a toast).

## 6. Rules kept

- Ignoring Work It is today's game: no state is written until a round starts, and `run.work` was already on every run.
- Every player-facing string passes `copyCheck` in `test/work.test.js` (the Door under the Nightlife rules).
- The sounds are the stage's own; no new ones.
