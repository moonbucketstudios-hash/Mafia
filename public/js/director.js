// The director decides what interrupts the player, one thing at a time: the first-login tutorial, then queued
// operation reports, then a pending dialogue event. It waits while any other modal (a sheet, a confirm) is open.
import { store } from './store.js';
import { modalOpen, onModalClosed } from './ui.js';
import { playTutorial, playEvent } from './dialogue.js';
import { showOutcome } from './outcome.js';
import { onResult } from './actions.js';

const outcomes = [];
let busy = false;
let enabled = false;
let tutorialPlayed = false;
let snoozedEventKey = '';
let changeCb = () => {};

const eventKey = (ev) => (ev ? `${ev.id}:${ev.text.length}:${ev.options.map((o) => o.id).join(',')}` : '');

export function isEventSnoozed() {
  return !!store.view?.event && eventKey(store.view.event) === snoozedEventKey;
}

/** Called when the snooze state changes (the status bar shows a chip for a postponed event). */
export const onDirectorChange = (fn) => { changeCb = fn; };

export function startDirector() {
  enabled = true;
  onModalClosed(() => setTimeout(pump, 60));
  onResult((result) => {
    if (!result) return;
    if (result.outcome) outcomes.push({ o: result.outcome, index: 0, total: 1 });
    if (Array.isArray(result.outcomes) && result.outcomes.length) {
      result.outcomes.forEach((o, i) => outcomes.push({ o, index: i, total: result.outcomes.length }));
    }
    pump();
  });
  pump();
}

export function stopDirector() {
  enabled = false;
  outcomes.length = 0;
  tutorialPlayed = false;
  snoozedEventKey = '';
}

/** Re-opens a postponed event. */
export function openSnoozedEvent() {
  snoozedEventKey = '';
  document.documentElement.classList.remove('event-snoozed');
  changeCb();
  pump();
}

export async function pump() {
  if (!enabled || busy) return;
  busy = true;
  try {
    for (let guard = 0; guard < 50; guard++) {
      const v = store.view;
      if (!v || !enabled) break;
      if (modalOpen()) break;
      if (!v.state.flags?.tutorialDone && !tutorialPlayed) {
        tutorialPlayed = true;
        await playTutorial();
        continue;
      }
      if (outcomes.length) {
        const { o, index, total } = outcomes.shift();
        await showOutcome(o, { index, total });
        continue;
      }
      if (v.event && eventKey(v.event) !== snoozedEventKey) {
        const res = await playEvent(v.event);
        if (res === 'later') {
          snoozedEventKey = eventKey(v.event);
          document.documentElement.classList.add('event-snoozed');
          changeCb();
          break;
        }
        continue;
      }
      if (!v.event && snoozedEventKey) {
        snoozedEventKey = '';
        document.documentElement.classList.remove('event-snoozed');
        changeCb();
      }
      break;
    }
  } finally {
    busy = false;
  }
}
