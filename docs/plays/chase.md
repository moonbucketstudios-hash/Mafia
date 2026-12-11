# RED LEDGER · The Getaway

**Not open yet.** The Getaway package fills this page in with the feature's spec, and replaces the stub in
`server/game/kinds/chase.js` in the same change. Until then the kind refuses every call with "Not open yet." and
none of its hooks run.

What the foundation already has for it ([README.md](README.md)):
- the kind id `chase`. A bust on a single collect calls the kind's `onCollect` with the bust record on `ctx.bust`
  (`runId, seized, jailBefore, jailUntil, jailAdded, arrested, respectDelta, heatDelta, avgPay`), everything needed to
  give the bust back (§10);
- the open chase lives in `s.plays.chase` and reaches finish and forfeit through the kind's `take` hook (§3, §6);
- the engine JUNCTION (stub) (§7);
- a hidden bag for the refund: `s.hidden.chase` (§5);
- the stats `getaways`, `closeCalls` (§4);
- the phone text `nico.wheel` (Two-Tone, `rank:2`, button: Find recruits) behind the feature switch `LIVE.chase` in
  `shared/play/features.js` (§14).

To ship: replace `kinds/chase.js`, flip `LIVE.chase` to `true` (the text goes out with it), write this page, and add
`test/chase.test.js` with a `copyCheck` over every string the kind shows (§15).
