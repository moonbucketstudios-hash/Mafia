# RED LEDGER · Work It

**Not open yet.** The Work It package fills this page in with the feature's spec, and replaces the stub in
`server/game/kinds/work.js` in the same change (the Sort and Dial engines follow in a package of their own). Until
then the kind refuses every call with "Not open yet." and none of its hooks run.

What the foundation already has for it ([README.md](README.md)):
- the kind id `work`: `POST /api/play/start { kind: 'work', ref: runId }`, then finish or forfeit (§2);
- engines: NEEDLE and POUR (built), SORT and DIAL (stubs) (§7);
- every run started from now on has `run.planned`, `run.mods` and `run.work = { n, done: [], lastAt: 0 }`, with `n`
  from the job's length (0 under 20 s, 1, 2 or 3); runs started before get `n: 0` (§4, §12);
- `addRunMod(run, 'shave', …)` and `applyRunMods(run, now)` for the time a round takes off, inside the one clamp (§12);
- collecting a job forfeits its open Work It play; Collect all does too (§10);
- the stats `rounds`, `perfects`, `perfectStreak`, `bestPerfectStreak` (§4);
- the feature switch `LIVE.work` in `shared/play/features.js` (Work It has no phone text) (§14).

To ship: replace `kinds/work.js`, flip `LIVE.work` to `true`, write this page, and add `test/work.test.js` with a
`copyCheck` over every string the kind shows (§15).
