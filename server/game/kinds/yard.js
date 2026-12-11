// Do Your Time (docs/plays/yard.md): not open yet. The Do Your Time package (P5) replaces this file with the real kind
// and flips its line in shared/play/features.js in the same commit. Until then every call is refused with "Not open
// yet.", and the optional hooks (housekeeping, onCollect, take) are absent, so nothing of it runs in the game.
import { GameError } from '../errors.js';

function notOpen() {
  throw new GameError('Not open yet.', 'not_open');
}

export default {
  kind: 'yard',
  stub: true,
  start: notOpen,
  finish: notOpen,
  forfeit: notOpen,
  expire: notOpen,
  next: notOpen,
  pass: notOpen
};
