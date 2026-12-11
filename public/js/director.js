// The director decides what interrupts the player, one thing at a time: the first-login tutorial, then queued
// operation reports, then a pending dialogue event. It waits while any other modal (a sheet, a confirm) is open.
// A result carrying a play (/api/play/start: the player asked for it) opens the play stage at once, on top of whatever
// is showing, so the stage is up before an operation report under it closes: pump() never sees a gap, and a dialogue
// event from the same collect waits until the stage is done.
import { store } from './store.js';
import { modalOpen, onModalClosed } from './ui.js';
import { playTutorial, playEvent } from './dialogue.js';
import { showOutcome } from './outcome.js';
import { onResult } from './actions.js';
import { openStage } from './play/stage.js';

const outcomes = [];
let busy = false;
let enabled = false;
let wired = false;
let gen = 0; // bumped on stop: a pump still awaiting a dialogue from an old session must not act afterwards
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
  if (!wired) {
    // Registered once per page load; startDirector runs again after every sign-in.
    wired = true;
    onModalClosed(() => setTimeout(pump, 60));
    onResult((result) => {
      if (!enabled || !result) return;
      if (result.play) openStage(result.play);
      if (result.outcome) outcomes.push({ o: result.outcome, index: 0, total: 1 });
      if (Array.isArray(result.outcomes) && result.outcomes.length) {
        result.outcomes.forEach((o, i) => outcomes.push({ o, index: i, total: result.outcomes.length }));
      }
      pump();
    });
  }
  pump();
}

export function stopDirector() {
  enabled = false;
  gen += 1;
  busy = false;
  outcomes.length = 0;
  tutorialPlayed = false;
  snoozedEventKey = '';
  document.documentElement.classList.remove('event-snoozed');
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
  const my = gen;
  const live = () => enabled && my === gen;
  try {
    // A view and its result arrive together (actions.js act: the view first, then the result): let the result land
    // first, so an operation report queues before a dialogue event and a play's stage is up before anything else.
    await null;
    for (let guard = 0; guard < 50; guard++) {
      const v = store.view;
      if (!v || !live()) break;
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
        if (!live()) break;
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
    // Only the pump of the current session releases the lock; a stale one (stopDirector ran) leaves it alone.
    if (my === gen) busy = false;
  }
}
