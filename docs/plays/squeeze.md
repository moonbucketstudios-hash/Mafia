# RED LEDGER · The Squeeze

**Not open yet.** The Squeeze package fills this page in with the feature's spec, and replaces the stub in
`server/game/kinds/squeeze.js` in the same change. Until then the kind refuses every call with "Not open yet." and
none of its hooks run.

What the foundation already has for it ([README.md](README.md)):
- the kind id `squeeze`. It has no start: the kind's `onCollect` issues a squeeze after a single collect (after
  `maybeTriggerEvent`; Collect all gets no hook), keeps it in `s.plays.squeeze`, and hands it to the framework by id
  through its `take(s, id, now, action)` hook, so `POST /api/play/finish` and `/forfeit` work on it (§3, §6, §10);
- the engine HOLD (stub) (§7);
- a hidden bag for where it breaks: `s.hidden.squeeze`, or `s.hidden.plays[id]` (then `ctx.hidden` has it) (§5);
- the stats `squeezed`, `squeezeStreak`, `bestSqueezeStreak` (§4);
- the phone text `nico.squeeze` (Two-Tone, `rank:1`) behind the feature switch `LIVE.squeeze` in
  `shared/play/features.js` (§14).

To ship: replace `kinds/squeeze.js`, flip `LIVE.squeeze` to `true` (the text goes out with it), write this page, and
add `test/squeeze.test.js` with a `copyCheck` over every string the kind shows (§15).
