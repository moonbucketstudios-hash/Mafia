# RED LEDGER · Do Your Time

**Not open yet.** The Do Your Time package fills this page in with the feature's spec, and replaces the stub in
`server/game/kinds/yard.js` in the same change. Until then the kind refuses every call with "Not open yet." and none
of its hooks run.

What the foundation already has for it ([README.md](README.md)):
- the kind id `yard`: `POST /api/play/start { kind: 'yard', ref }` while in jail, then finish or forfeit (§2, §3);
- engines: ROTARY and GUARD (stubs) (§7);
- the 24 h ledger for caps on what time served can earn back (§11);
- the phone text `jail.call` (the Consigliere, `jail`) behind the feature switch `LIVE.yard` in
  `shared/play/features.js` (§14).

To ship: replace `kinds/yard.js`, flip `LIVE.yard` to `true` (the text goes out with it), write this page, and add
`test/yard.test.js` with a `copyCheck` over every string the kind shows (§15).
