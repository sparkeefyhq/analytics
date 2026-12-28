import assert from 'node:assert/strict';
import { test } from 'node:test';
import { biggest, dropOf, stepsOf } from '../src/steps';

const screen = (name: string, reached: number, stopped: number, checkpoint: number | null = 1) => ({ screen: name, name, checkpoint, reached, stopped, ms: null, some: false });

test('setup path: still in setup only goes down and ends at the people who finished', () => {
  // 20 start. 2 stop at A, 4 at B, returning users skip B so C is reached by more people, 1 stops on an old screen. 13 finish.
  const d = { started: 20, screens: [screen('A', 20, 2), screen('B', 10, 4), screen('C', 14, 0), screen('Home', 13, 0, 9), screen('Old', 3, 1, null)] };
  const steps = stepsOf(d);
  assert.deepEqual(steps.map((s) => [s.screen, s.left, s.lost, s.big]), [['A', 18, 2, true], ['B', 14, 6, true], ['C', 14, 6, false], ['Old', 13, 7, true], ['Home', 13, 7, false]]);
  assert.deepEqual(biggest(d.screens).map((s) => s.screen), ['B', 'A', 'Old']);
  assert.deepEqual(stepsOf({ started: 0, screens: [] }), []);
});

test('dropped and went on always add up to 100', () => {
  assert.deepEqual([dropOf(0, 20), dropOf(4, 15), dropOf(1, 18), dropOf(5, 5)], [{ dropped: '0%', wentOn: '100%' }, { dropped: '27%', wentOn: '73%' }, { dropped: '6%', wentOn: '94%' }, { dropped: '100%', wentOn: '0%' }]);
  assert.deepEqual([dropOf(1, 400), dropOf(399, 400), dropOf(0, 0)], [{ dropped: '<1%', wentOn: '>99%' }, { dropped: '>99%', wentOn: '<1%' }, { dropped: '–', wentOn: '–' }]);
  for (let d = 1; d <= 60; d += 1) for (let n = 0; n <= d; n += 1) { const r = dropOf(n, d); assert.equal(parseInt(r.dropped, 10) + parseInt(r.wentOn, 10), 100, `${n} of ${d}`); }
});

test('an install whose link had no name is told apart from one that sent no source', async () => {
  const { sourceName, NO_LINK_NAME } = await import('../server/screens');
  assert.equal(sourceName({}), NO_LINK_NAME);
  assert.notEqual(NO_LINK_NAME, 'Not known');
  assert.equal(sourceName({ install_source: 'google-play' }), 'Play Store');
  assert.equal(sourceName({ install_source: 'whatsapp', install_campaign: 'group_1' }), 'Campaign: group 1');
});
