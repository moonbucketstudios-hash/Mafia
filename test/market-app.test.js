// The Black Market as a phone app again (#/phone/market, public/js/views/market.js marketApp), rendered from real views:
// the same counter as the Business page (one renderer, marketBody), the heat card with Lay low and Grease side by
// side, the equipment with red Buy buttons wired to the live counters, the payroll card into Contacts.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './client-env.js';

const { newState, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const { UPGRADES } = await load('shared/data.js');
const { store } = await load('public/js/store.js');
const market = await load('public/js/views/market.js');

/** A boss with the burner, `heat` and `stash`, at Street Rat unless `respect` says otherwise. */
function view({ heat = 40, stash = 5000, respect = 0, low = false } = {}) {
  const s = newState({ heat, stash, respect });
  s.upgrades.burners = 1;
  if (low) s.layLowUntil = T0 + 5 * 60_000;
  const v = buildView(s, T0);
  store.view = v; // the live economy (economyAt) reads the boss through the store
  return v;
}
const app = (v) => market.marketApp.render({ view: v, now: T0 });
const page = (v) => market.default.render({ view: v, now: T0 });

describe('the Black Market app', () => {
  test('one renderer for both doors: the page keeps its head, the app has the phone heat card', () => {
    const v = view();
    const a = app(v);
    const p = page(v);
    assert.match(a, /^<div class="view view--market view--market-app">/);
    assert.doesNotMatch(a, /page-head/, 'the navigation bar names the app');
    assert.match(p, /class="page-head/);
    assert.match(a, /class="panel heatcard heatcard--phone heatcard--warm" data-key="m-heat"/);
    assert.match(p, /class="panel heatcard heatcard--warm" data-focus="market"/, 'the tutorial spotlight stays on the page');
    // the same gear, the same actions in both
    for (const id of Object.keys(UPGRADES)) {
      assert.match(a, new RegExp(`data-key="gear-${id}"`), id);
      assert.match(p, new RegExp(`data-key="gear-${id}"`), id);
    }
    assert.equal(market.marketApp.title, 'Black Market');
  });

  test('the heat card: the number live, its level, the gauge, Lay low and Grease the precinct with its price', () => {
    const v = view({ heat: 40 });
    const a = app(v);
    assert.match(a, /<b data-live="heat">40<\/b>/);
    assert.match(a, /data-heat-label>Warm</);
    assert.match(a, /data-heat-gauge/);
    assert.match(a, /<div class="tool tool--low" data-key="m-low">[\s\S]*?data-act="laylow-on"/);
    assert.match(a, /10 min off the street, no new jobs\. Heat cools 3× faster\./, 'a short line in the phone, with what it costs');
    const grease = a.slice(a.indexOf('tool--grease'));
    assert.match(grease, /<button class="btn btn--primary" type="button" data-act="bribe"\s+data-cost="(\d+)" aria-label="Grease the precinct for \$[\d,]+">/, 'red, priced, greyed by live.js while short');
    // laying low: the button counts down and ends it
    const low = app(view({ heat: 40, low: true }));
    assert.match(low, /class="tool tool--low is-on"[\s\S]*?data-act="laylow-off"[\s\S]*?data-cd="/);
    // a little heat but too little to grease: blocked, quiet label (the Lay low tool is still there)
    const cool = app(view({ heat: 6 }));
    assert.match(cool, /data-act="laylow-on"/);
    assert.doesNotMatch(cool, /heatcard--calm/);
    const page2 = page(view({ heat: 2 }));
    assert.match(page2, /data-act="bribe" data-block="1" disabled[^>]*>.*Nobody is looking/, 'the Business page keeps the full card');
  });

  test('nothing to cool: the phone folds the heat card to one row, so the gear comes up the screen', () => {
    const cold = app(view({ heat: 2 }));
    const card = cold.slice(cold.indexOf('data-key="m-heat"') - 80, cold.indexOf('</section>', cold.indexOf('data-key="m-heat"')));
    assert.match(card, /class="panel heatcard heatcard--phone heatcard--calm heatcard--cold" data-key="m-heat"/);
    assert.match(card, /<h2>Heat <b data-live="heat">2<\/b><em data-heat-label>Cold<\/em><\/h2>/, 'the number stays live');
    assert.match(card, /class="heatcalm__chip">[\s\S]*?All quiet<\/span>/);
    assert.doesNotMatch(card, /data-act=|disabled|heatcard__tools|heatcard__gauge/, 'no greyed-out tools');
    assert.ok(cold.indexOf('data-key="m-heat"') < cold.indexOf('data-key="gear-burners"'));
    // laying low (even cold) keeps the tool and its countdown; heat brings the big number back
    assert.match(app(view({ heat: 2, low: true })), /class="tool tool--low is-on"[\s\S]*?data-act="laylow-off"/);
    assert.match(app(view({ heat: 5 })), /heatcard__gauge[\s\S]*?data-act="bribe"/);
  });

  test('equipment: red Buy buttons with the price, locked gear says the rank, nothing reads "Burner first"', () => {
    const v = view({ respect: 70 }); // a Runner: the scanner and the fake IDs are for sale
    const a = app(v);
    const buys = [...a.matchAll(/<button class="btn btn--primary btn--sm" type="button" data-act="gear" data-id="([a-z_]+)" data-level="(\d)" data-cost="(\d+)"/g)];
    assert.ok(buys.length >= 3, 'the gear a Runner can buy');
    assert.ok(buys.some((m) => m[1] === 'burners' && m[2] === '1'), 'Burner Phones sells level 2 once you have the phone');
    assert.match(a, /class="gear is-locked"[\s\S]*?Requires <b>/);
    assert.match(a, /class="pips"><i class="on"><\/i>/, 'level pips');
    assert.doesNotMatch(a, /Burner first|phone-buy|banner--burner/);
  });

  test('the payroll card opens Contacts inside the phone', () => {
    const a = app(view());
    assert.match(a, /<a class="panel paylink" href="#\/phone\/contacts" data-key="paylink">/);
  });
});
