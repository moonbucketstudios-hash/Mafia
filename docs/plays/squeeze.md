# RED LEDGER · The Squeeze

Hold to collect more, inside the operation report (PLAN §3.3). After a single collect of a clean or sideways job, the
counterpart pays out and swears that is everything. Press and hold: the take climbs, his patience runs out. Let go
before he snaps and you keep the extra; hold too long and he walks with part of the take. Ignore it (Back to work, or
close the report) and you keep exactly today's result: the squeeze lapses with no effect.

Code: `shared/play/hold.js` (the HOLD engine), `server/game/kinds/squeeze.js` (the kind), `public/js/play/kinds/squeeze.js`
(the row in the report), `public/js/play/engines/hold.js` (the art, and the HOLD on the stage for the drill),
`public/css/play-squeeze.css`, `test/squeeze.test.js`. Framework: [README.md](README.md).

## The player's side

1. Collect a single job by hand. The stamp lands as today: CLEAN JOB or SIDEWAYS.
2. If the job qualifies, a squeeze row sits between the report's figures and its buttons (about 330×160 on a 390 px
   phone, 300×175 at 360): the counterpart's face with his tells drawn over it, what he says in a speech bubble, and a 96 px round
   **Hold to squeeze** button. The first squeeze adds a coach line: "Hold to squeeze. Let go before he snaps."
3. The button wakes once the Take figure has counted up (1.1 s). Press and hold (a finger, the mouse, or Space or
   Enter on the focused button): a blood ring fills over 3.2 s, the Take figure and a green "+$" roll up live, a bead
   of sweat slides down his face, and a soft heartbeat knock quickens from one a second to one every 0.35 s (a fixed
   curve from the press: it knows nothing of the snap).
4. **The tell.** At each flare the server dealt, his face goes hot, ink slashes burst round his head, the bubble turns
   jagged with an angry line, the ring flickers, a hard knock lands and the phone buzzes (sound on). One squeeze in
   four flares once as a bluff first; then it is the second flare that counts. On screen a bluff looks exactly like the
   real one.
5. Let go (or reach the full 3.2 s, which lets go for you). A press shorter than 0.25 s is a slip: nothing is sent and
   the button waits for a real hold.
6. The result, a small rubber stamp over his words:
   - **SQUEEZED +N%**: the take on the curve, green sparks, 'coins' (under +10%) or 'cash'. The Steady hands chip goes
     up by one.
   - **HE FOLDED** (a cold one, held the full squeeze): +25% and half the job's respect again, a white flash and
     'rankup'.
   - **HE WALKED** (held up to or past the snap): −10% of the take from the stash, the photo and the ring crack, a
     broken-skull flash, the Take figure drops to the job's take less what he took, in bone, with a 6 px shake (not
     under reduced motion; the loss itself is the crimson −$N on the row), his face goes cold, 'deny' then 'sting'.
     The streak resets.
7. The squeeze stays open 60 s from the collect; the row goes quiet 4 s before that ("Too late. He already put it
   away."). Closing the report before letting go lets it lapse with no effect: a finger still down when the report
   closes sends nothing. A result is never silent: if the report closes while the answer is on its way, or within
   about 1.5 s of the row showing it, a toast says what happened ("The squeeze: $N more into the stash.", "He folded:
   $N more into the stash.", "He walked: $N from your stash.") with its sound.

## Who gets one

- A single collect (`POST /api/ops/collect`) of a CLEAN JOB or SIDEWAYS with a take above 0. **Collect all never
  squeezes**: that is the choice between speed and money.
- From **Runner** (rank 1), once the boss has **3 clean jobs** (`stats.opsSuccess`, counted after this collect: the
  third clean job is the first one squeezed).
- Jobs planned at **20 s or more** (`run.planned`).
- One squeeze per job (runId); **three open at most**: a fourth lets the oldest go, with no effect.
- Never from County (`jail.until > now`): nobody haggles through the glass. A squeeze dealt before a bust that is
  finished from a cell is let go (FORFEIT, no effect).

## Who is squeezed

Always a business or criminal counterpart, and always a man (the copy says "he"):

| Racket | Counterpart | Face |
|---|---|---|
| Street, Arms, Heists | Two-Tone, the fence | `npc: 'fence'` |
| Narcotics | the buyer | a seeded face, look `dealer` |
| Rackets | the shopkeeper paying protection | a seeded face, look `accountant` |
| Nightlife (`vice`) | the club manager, on the house's books | a seeded face, look `boss` |

On Nightlife jobs it is never one of the women who work there, and never Roxie. Every line is in `COUNTERPARTS`
(server/game/kinds/squeeze.js): `open`, `flare`, `paid`, `fold`, `walk`; the tests run all of them through `copyCheck`,
with the Nightlife rules for every counterpart.

## The deal (server, `dealSnap`)

Drawn in `onCollect`, on the injected rng, after `maybeTriggerEvent` (so every new draw comes after the existing ones):

- 15% are **cold**: he never snaps (`L = null`); 35% of those still show one bluff flare in U[300, 2,700] ms.
- The rest: the real flare `T` in U[300, 2,700] ms, the snap `L = T + U[350, 800]` ms; 25% of them (when
  `T − 500 > 300`) flare once first as a bluff in U[300, T − 500].
- Then the face seed (seeded counterparts only), the opening line and the flare line.

The flares are public (they are what the player sees). **Where he snaps (`L`) never leaves the server**: it lives in
`s.hidden.squeeze[id] = { L, at }`, which the view strips, and it comes from the rng, never from a seed.

## Grading (`gradeHold`)

`holdMs` is one whole number of ms, 0-3,600. Against `L`:

- `L !== null && holdMs ≥ L` → **WALKED**: `−min(stash, round(base × 0.10))`, the stash never below 0 (no `spend()`).
- else `holdMs ≥ 3,200` → **FOLDED**: `+round(base × 0.25)`, respect `+round(job respect × 0.5)`.
- else **SQUEEZED**: `+round(base × 0.20 × (holdMs / 3,200)^0.8)`.

A snap later than the full hold never comes: a full hold on one of those folds too (as in the tuning sim).

**Steady hands.** Every SQUEEZED or FOLDED adds one to `stats.squeezeStreak` (`bestSqueezeStreak` keeps the best);
WALKED resets it. From ×5 every squeeze also adds `max(1, round(job respect × 0.05))` respect. `stats.squeezed` adds
up the extra cash. A rank-up from the respect goes through `checkRankUp` and comes back as `rankUp` in the report.

EVs (test/squeeze.test.js runs them on `dealSnap` and `gradeHold`): a bot that lets go 349 ms after the last flare
makes about +13.5%; an attentive human about +12% (one who lets go 450 ms after the first flare, about +10%); the best
blind hold under +7%. All under the +20% cap (+25% on a fold).

The flare list is public and comes whole with the outcome, before the press. So a client that reads it knows the
count: with two flares the first is the bluff, and an empty list is a cold one (a full hold folds). A bot that also
uses that (let go 349 ms after the last flare, hold the full squeeze on an empty list) makes about +14% (9.7% folds,
no walks). Its only real edge is reaction time and that one bit; the bound holds. Dealing the flares along the row's
timeline instead would hide the count, if it ever matters.

## Server

- **No start**: `POST /api/play/start { kind: 'squeeze' }` is `400 code:"no_start"`.
- **`onCollect(s, run, outcome, now, ctx)`**: deals as above and puts the public record in `s.plays.squeeze`:
  `{ id: 'q<seq>', kind: 'squeeze', engine: 'hold', runId, opId, base, respect, flares: [ms], full: 3200, issuedAt,
  until: issuedAt + 60,000, who, line, flare }`, with
  `who = { as: 'fence', name: 'Two-Tone', npc: 'fence' }` or `{ as: 'buyer'|'shop'|'club', name, seed, look }`.
  The outcome gets `squeeze: { id, runId, base, flares, full, until, issuedAt, who, line, flare, coach, streak }`
  (`coach`: no HOLD played yet, `plays.seen.hold`; `streak`: `stats.squeezeStreak`).
- **`take(s, id)`** hands the framework the play (only records with `kind: 'squeeze'`): engine `hold`, params
  `{ v, full, max, cap, exp, flares, limitMs: until − issuedAt, practice: false }`, `goAt: issuedAt`,
  `deadline: until`. It is spliced off the list: single use.
- **`POST /api/play/finish { id, inputs: { holdMs } }`** → `{ report }`:
  - a finish later than `until + 2 s` (the framework's grace) is **EXPIRED**, no effect (`late: true`);
  - a malformed hold, or one longer than the time since the collect plus 300 ms, is **refused**
    (`report.refused = 'That squeeze did not count.'`, grade null, no effect, the squeeze spent);
  - no `holdMs` at all, or a finish while the boss is in County, is **FORFEIT**, no effect;
  - otherwise `{ grade: 'SQUEEZED'|'FOLDED'|'WALKED', stamp: 'Squeezed +14%'|'He folded'|'He walked', pct, holdMs, cash,
    respect, effects: [{ k: 'cash', v }, { k: 'respect', v }] (non-zero only), line (his closing line), streak, best,
    steady, runId, rankUp }`, plus the framework's `id, kind, parts, score`. The Log gets one line (Leaned on Two-Tone
    over Sell Dime Bags. +$105 more.) and `plays.seen.hold` goes up by one.
  - a second finish or forfeit is `400 code:"play_gone"`.
- **`POST /api/play/forfeit { id }`** → FORFEIT, no effect. The client never sends it: closing the report just lets
  the squeeze lapse.
- **`housekeeping`** (no draws): a squeeze 5 s past `until` goes with no effect; a secret nothing points at goes; a
  squeeze whose secret is missing goes. `s.hidden.squeeze` is deleted when it is empty.
- **Migration**: the foundation's defaults (`plays.squeeze: []`, the three stats at 0) cover old saves.

## Client

`outcomeExtra(o)` returns the row only when `LIVE.squeeze` is on, `o.squeeze` is there, the job was CLEAN or SIDEWAYS
and more than 4 s are left. The button sets `touch-action: none`, `user-select: none`, `-webkit-touch-callout: none`,
blocks the context menu and captures the pointer (gesture.js `capture`), so a thumb that drifts off still counts; the
hold is timed from the events' own timestamps. The finish goes out with `post('/play/finish', …, { quiet: true,
timeoutMs: 8000 })`, the view is applied, and the row shows the server's answer (never its own guess). The Take
figure in the report's stats shows the base plus the squeeze, and the report's line follows it: a line that names the
take ("$144 richer") names the squeezed total ("$170 richer"), live through the hold and after the result (`lineAt`). Every word on the row is in `SQUEEZE_UI` (copy-checked
in the tests).

Sounds (only the existing set): the heartbeat is 'knock' at gain 0.3, cut to its first two raps (`cut: 0.26`,
`free: true` so the beat is not held back by the knock's usual gap); a flare is a full 'knock'; results as above.
Vibration only while sound is on. Under reduced motion every animation stops; the stamp and the cracks are shown
still.

With Street Tips: a squeeze is a side play in the report, never a stage play, so a tip taken later never forfeits
it and a squeeze graded while a tip's round is on the stage leaves that round alone. A tip that arrives while the
report is open waits its turn: no buzz or toast over the hold, and its pocket pill steps aside until the report
closes ([tips.md](tips.md) §5).

The stage renderer (`engines/hold.js`) plays the HOLD for the dev drill and the sandbox (`hold:face`): the same face,
tells and ring (the sweat bead starts at his temple and runs down his cheek with a short trail as the tension
climbs); a drill deals demo flares from its seed and grades how far you held (no snap).

## Phone

`LIVE.squeeze` is on: Two-Tone's text `nico.squeeze` (`when: 'rank:1'`) arrives at Runner, the rank the squeeze opens
at: "A fence always keeps a little more in his sock. Next time you collect, lean on him. Let go before he snaps."
