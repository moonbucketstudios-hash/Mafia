// The Squeeze (PLAN §3.3): hold to collect more, inside the operation report. Package P3 fills these in; until
// then every hook is empty and the game looks exactly as it did. The hooks are described in ./index.js.
export default {
  kind: 'squeeze',
  runExtras: () => '',
  railCards: () => [],
  blockerExtras: () => '',
  pocketPill: () => '',
  outcomeExtra: () => null,
  stage: () => null,
  onReport: null,
  stamps: {},
  actions: {}
};
