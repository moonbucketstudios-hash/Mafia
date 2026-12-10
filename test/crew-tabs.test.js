// The Crew page's two tabs, Roster | Recruit (public/js/views/crew.js), rendered from real views: the Recruit tab before
// and after the burner, the phone's Recruits app drawn by the same renderer, the Roster without its recruiting card.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { load, src } from './client-env.js';

const { newState, member, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const crew = await load('public/js/views/crew.js');

/** A fresh boss, with the burner if `burner`, and `crewSize` muscle on the books. */
function view({ burner = true, crewSize = 0 } = {}) {
  const s = newState();
  if (burner) s.upgrades.burners = 1;
  for (let i = 0; i < crewSize; i++) s.crew.push(member('muscle', { id: `m${i}` }));
  return { v: buildView(s, T0) };
}

describe('Crew: Roster | Recruit', () => {
  const page = (v, params) => crew.default.render({ view: v, now: T0, params });

  test('the Recruit tab, before the burner, is the way to one: no Hire, the candidates counted', () => {
    const { v } = view({ burner: false });
    const h = page(v, ['recruit']);
    assert.match(h, /class="view view--crew view--crew-recruit"/);
    assert.match(h, /banner--burner/);
    assert.match(h, /href="#\/phone"/, "the burner is bought at Two-Tone's counter");
    assert.match(h, new RegExp(`<b>${v.state.recruits.list.length} faces looking for work</b>`));
    assert.doesNotMatch(h, /data-act="hire"/);
    assert.equal(crew.default.titleFor(['recruit']), 'Recruit');
  });

  test('with the burner it lists the candidates with Hire, drawn by the same renderer as the phone app', () => {
    const { v } = view();
    const n = v.state.recruits.list.length;
    assert.ok(n > 0);
    const tab = page(v, ['recruit']);
    const app = crew.recruitsApp.render({ view: v, now: T0 });
    assert.equal(tab.match(/data-act="hire"/g)?.length, n);
    assert.equal(app.match(/data-act="hire"/g)?.length, n);
    assert.match(tab, /class="rcall rcall--page"/);
    assert.match(app, /class="members members--phone" data-key="r-cands"/);
    assert.doesNotMatch(tab, /banner--burner/);
    for (const r of v.state.recruits.list) {
      assert.match(tab, new RegExp(`data-id="${r.id}"`));
      assert.match(app, new RegExp(`data-id="${r.id}"`));
    }
    assert.match(src('public/js/views/crew.js'), /recruitsApp = \{[\s\S]*?recruitBody\(v, now, \{ frame: 'phone' \}\)/);
  });

  test('the Roster has no big "Find recruits" card; an empty roster links to the Recruit tab', () => {
    const empty = page(view().v, []);
    assert.match(empty, /href="#\/crew\/recruit"/);
    assert.doesNotMatch(empty, /recruit-call|Find recruits|data-act="hire"/);
    const full = page(view({ crewSize: 2 }).v, []);
    assert.doesNotMatch(full, /recruit-call|Find recruits|data-act="hire"/);
    assert.match(full, /data-key="mem-m0"/);
    assert.equal(crew.default.titleFor([]), 'Crew');
    assert.ok(crew.default.resetScroll([], ['recruit']) && !crew.default.resetScroll([], []));
  });

  test('the sub-page bar has the two tabs, the Recruit one with the candidate count', () => {
    const shell = src('public/js/shell.js');
    assert.match(shell, /sub: \[\{ route: 'crew', label: 'Roster'[^\]]*\{ route: 'crew\/recruit', label: 'Recruit'[^\]]*count: 'recruits' \}\]/);
    assert.match(shell, /function subCount\(p, v\) \{[\s\S]*?recruits\?\.list\?\.length[\s\S]*?looking for work/);
  });
});
