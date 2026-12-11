# RED LEDGER · Street Tips

**Not open yet.** The Street Tips package fills this page in with the feature's spec, and replaces the stub in
`server/game/kinds/tips.js` (kind `tip`) in the same change. Until then the kind refuses every call with "Not open
yet." and none of its hooks run.

What the foundation already has for it ([README.md](README.md)):
- the kind id `tip`: `POST /api/play/start { kind: 'tip', ref: offerId }`, `POST /api/play/pass { kind: 'tip', ref }`
  to let an offer go, and `POST /api/play/next { id, choice: 'walk' | 'again' }` for a choice after a finish
  (`s.plays.choice`, 30 s to answer) (§2, §3);
- engines: WHACK and MONTE (stubs) (§7);
- `s.tips = { offer: null, nextAt: 0, lastKind: null, n: 0 }`; `nextAt` 0 means the first tip is scheduled on the next
  presence tick (§4);
- presence: a kind's `housekeeping` may spawn an offer and draw from rng only when `ctx.present` (`GET /api/state`)
  (§9);
- the 24 h ledger for the daily tip cap and the hourly heat relief cap (§11);
- money units: `streetMinute(rank)` (§13);
- the feature switch `LIVE.tip` in `shared/play/features.js` (no phone text) (§14).

To ship: replace `kinds/tips.js`, flip `LIVE.tip` to `true`, write this page, and add `test/tips.test.js` with a
`copyCheck` over every string the kind shows (§15).
