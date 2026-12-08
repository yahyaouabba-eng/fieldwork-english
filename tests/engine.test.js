import test from 'node:test';
import assert from 'node:assert/strict';
import { review, newCard, retrievability, intervalDays } from '../js/fsrs.js';
import { defaultState, buildSession, answer, itemStatus, pickNew, DAY, estimateLevel, rankFor, dayJournal, dayKey, pickVerbs, sayText } from '../js/engine.js';
import { ensurePlan, completeTask, toggleTask, planProgress, weekStrip, ensureVerbTask } from '../js/planning.js';

const T0 = new Date(2026, 11, 2, 8, 0).getTime();
const items = Array.from({ length: 40 }, (_, i) => ({
  id: 'w' + i, track: i % 4 === 0 ? 'pro' : 'gen', zipf: 6 - i * 0.05, en: 'word' + i, fr: 'mot' + i,
  ex: 'This is a simple example number ' + i,
}));

test('FSRS: better ratings give longer intervals', () => {
  const c = newCard();
  const due = [1, 2, 3, 4].map(g => review(c, g, T0).due - T0);
  assert.ok(due[0] < due[1] && due[1] <= due[2] && due[2] < due[3]);
  assert.equal(due[0], 60000);
});

test('FSRS: interval grows after successive Good reviews', () => {
  let c = review(newCard(), 3, T0);
  const first = c.due - T0;
  c = review(c, 3, c.due);
  assert.ok(c.due - c.last > first);
});

test('FSRS: retrievability at interval equals target retention', () => {
  const s = 10;
  assert.ok(Math.abs(retrievability(intervalDays(s, 0.9), s) - 0.9) < 1e-9);
});

test('FSRS: lapse lowers stability and counts', () => {
  let c = review(newCard(), 3, T0);
  c = review(c, 3, c.due);
  const s = c.s;
  c = review(c, 1, c.due);
  assert.ok(c.s < s);
  assert.equal(c.lapses, 1);
});

test('session respects new-per-day limit and interleaves tracks', () => {
  const st = defaultState(T0);
  st.settings.newPerDay = 8;
  const s = buildSession(st, items, { minutes: 30, now: T0 });
  const learned = s.filter(e => e.kind === 'learn');
  assert.ok(learned.length <= 8 && learned.length > 0);
  const picked = pickNew(st, items, 8);
  assert.ok(picked.some(i => i.track === 'pro'));
  assert.ok(picked.some(i => i.track === 'gen'));
});

test('answers update status and daily new count', () => {
  const st = defaultState(T0);
  answer(st, { id: 'w1', dir: 'r', kind: 'learn' }, 3, T0);
  assert.equal(itemStatus(st, 'w1'), 'seen');
  assert.equal(st.newToday.n, 1);
  answer(st, { id: 'w1', dir: 'r', kind: 'flash' }, 1, T0 + 1000);
  assert.equal(st.errors.w1.n, 1);
});

test('due reviews come back in a later session; night mode adds no new items', () => {
  const st = defaultState(T0);
  answer(st, { id: 'w2', dir: 'r', kind: 'learn' }, 3, T0);
  const later = T0 + 10 * DAY;
  const s = buildSession(st, items, { minutes: 5, now: later });
  assert.ok(s.some(e => e.id === 'w2' && e.kind !== 'learn'));
  const night = buildSession(st, items, { minutes: 10, mode: 'night', now: T0 + 3600000 });
  assert.ok(night.every(e => e.kind === 'calm'));
});

test('planning: unchecked tasks are carried to the next day, done ones are not', () => {
  const st = defaultState(T0);
  const p1 = ensurePlan(st, { missionAvailable: true }, T0);
  assert.ok(p1.tasks.length >= 4 && p1.tasks.length <= 6);
  completeTask(st, 'new', T0);
  completeTask(st, 'chunk', T0);
  const open = p1.tasks.filter(t => !t.done).map(t => t.kind);
  const p2 = ensurePlan(st, { missionAvailable: true }, T0 + DAY);
  const carried = p2.tasks.filter(t => t.carried).map(t => t.kind);
  assert.deepEqual(carried.sort(), open.sort().filter(k => carried.includes(k)));
  assert.ok(!carried.includes('new') && !carried.includes('chunk'));
  assert.ok(p2.tasks.length <= 6);
  assert.ok(p2.tasks.slice(0, carried.length).every(t => t.carried), 'carried tasks come first');
});

test('planning: skipped days still carry over, and plan is stable within a day', () => {
  const st = defaultState(T0);
  ensurePlan(st, {}, T0);
  const p3 = ensurePlan(st, {}, T0 + 3 * DAY);
  assert.ok(p3.tasks.some(t => t.carried));
  assert.equal(ensurePlan(st, {}, T0 + 3 * DAY + 3600000), p3);
});

test('planning: toggling awards and removes clues; closed state', () => {
  const st = defaultState(T0);
  const p = ensurePlan(st, {}, T0);
  for (const t of p.tasks) toggleTask(st, t.id, T0);
  assert.equal(st.clues, p.tasks.length);
  assert.ok(planProgress(p).closed);
  toggleTask(st, p.tasks[0].id, T0);
  assert.equal(st.clues, p.tasks.length - 1);
});

test('level and rank helpers', () => {
  assert.equal(estimateLevel(0).level, 'A1');
  assert.equal(estimateLevel(1200).level, 'B1');
  assert.equal(rankFor(35).name, 'Associate Investigator');
});

test('Journal: rebuilds what was learned, reviewed and missed on a given day', () => {
  const s = defaultState(T0);
  answer(s, { kind: 'learn', id: 'w1', dir: 'r' }, 3, T0);
  answer(s, { kind: 'flash', id: 'w2', dir: 'r' }, 1, T0 + 1000);
  const d2 = T0 + DAY;
  answer(s, { kind: 'flash', id: 'w1', dir: 'r' }, 3, d2);
  answer(s, { kind: 'learn', id: 'w3', dir: 'r' }, 4, d2 + 1000);
  const j1 = dayJournal(s, dayKey(T0));
  assert.deepEqual(j1.learned.sort(), ['w1', 'w2']);
  assert.deepEqual(j1.errors, ['w2']);
  const j2 = dayJournal(s, dayKey(d2));
  assert.deepEqual(j2.learned, ['w3']);
  assert.deepEqual(j2.reviewed, ['w1']);
  assert.equal(j2.answers, 2); assert.equal(j2.ok, 2);
  assert.equal(dayJournal(s, dayKey(T0 + 5 * DAY)).answers, 0);
});

test('Week strip: previous week is reachable and past days with activity are marked', () => {
  const s = defaultState(T0);
  answer(s, { kind: 'learn', id: 'w1', dir: 'r' }, 3, T0 - 7 * DAY);
  const prev = weekStrip(s, T0, -1);
  assert.equal(prev.length, 7);
  assert.ok(prev.every(d => d.key < dayKey(T0)));
  assert.equal(prev.find(d => d.key === dayKey(T0 - 7 * DAY)).status, 'partial');
  assert.ok(weekStrip(s, T0, 0).some(d => d.status === 'today'));
});

test('Irregular verbs: own daily task, kept out of new words and of the new-word budget', () => {
  const verbs = [['go', 'went', 'gone', 6], ['be', 'was / were', 'been', 7], ['swim', 'swam', 'swum', 4]].map(([en, past, pp, zipf]) => ({ id: 'v-' + en, type: 'verb', track: 'gen', en, past, pp, fr: en, zipf }));
  const all = [...items, ...verbs];
  const s = defaultState(T0);
  assert.ok(pickNew(s, all, 40).every(it => it.type !== 'verb'));
  assert.deepEqual(pickVerbs(s, all, 2).map(v => v.id), ['v-be', 'v-go']);
  assert.equal(sayText(verbs[1]), 'be, was or were, been');
  answer(s, { kind: 'learn', id: 'v-go', dir: 'r' }, 3, T0);
  assert.equal(s.newToday.n, 0);
  const plan = ensurePlan(s, { verbsLeft: 2, verbsSeen: 1 }, T0);
  const t = plan.tasks.find(x => x.kind === 'verbs');
  assert.equal(t.n, 2); assert.ok(!t.review);
  // a plan created before the feature gets the task once
  const old = { day: 'x', tasks: [] };
  ensureVerbTask(old, { verbsLeft: 0, verbsSeen: 30 });
  assert.equal(old.tasks[0].n, 10); assert.ok(old.tasks[0].review);
  ensureVerbTask(old, { verbsLeft: 0, verbsSeen: 30 });
  assert.equal(old.tasks.length, 1);
});
