// Daily "ordre de mission": imperative tasks, with automatic carry-over of unchecked tasks.
import { dayKey, dueKeys, newRemainingToday, DAY } from './engine.js';

export const TASK_KINDS = {
  reviews: { label: n => `Révisions du jour · ${n} cartes`, min: n => Math.max(2, Math.round(n / 5)), sub: 'Moteur FSRS' },
  new: { label: n => `${n} nouveaux mots`, min: n => Math.max(2, Math.round(n * 0.8)), sub: 'Parcours général' },
  pro: { label: n => `${n} termes pro ou fraude`, min: n => Math.max(2, n), sub: 'Finance · Forensic' },
  chunk: { label: () => 'Expression du jour', min: () => 1, sub: 'À dire 3 fois à voix haute' },
  mission: { label: () => 'Mission : étape suivante', min: () => 8, sub: 'Missions' },
  shadow: { label: () => 'Shadowing · 5 phrases', min: () => 4, sub: 'À voix haute' },
  verbs: { label: (n, review) => review ? `Révision · ${n} verbes irréguliers` : `${n} verbes irréguliers`, min: n => Math.max(3, Math.round(n * 0.6)), sub: 'Base · prétérit · participe' },
};

export const VERBS_PER_DAY = 10;

/** Daily irregular-verb task. Added to today's plan if missing (also to a plan created before this feature). */
export function ensureVerbTask(plan, ctx = {}) {
  if (plan.tasks.some(t => t.kind === 'verbs') || plan.verbsChecked) return plan;
  plan.verbsChecked = true;
  const left = ctx.verbsLeft || 0, seen = ctx.verbsSeen || 0;
  if (!left && !seen) return plan;
  const review = !left;
  const n = review ? Math.min(VERBS_PER_DAY, seen) : Math.min(VERBS_PER_DAY, left);
  const k = TASK_KINDS.verbs;
  plan.tasks.push({ id: `${plan.day}-verbs`, kind: 'verbs', n, review, label: k.label(n, review), sub: k.sub, min: k.min(n), done: false, carried: false });
  return plan;
}

function lastPlanBefore(state, today) {
  const keys = Object.keys(state.plans).filter(k => k < today).sort();
  return keys.length ? state.plans[keys[keys.length - 1]] : null;
}

/** Create today's plan if missing. Unchecked tasks from the last plan are carried over first. */
export function ensurePlan(state, ctx = {}, now = Date.now()) {
  const today = dayKey(now);
  if (state.plans[today]) return ensureVerbTask(state.plans[today], ctx);
  const prev = lastPlanBefore(state, today);
  const carried = prev ? prev.tasks.filter(t => !t.done).map(t => ({
    ...t, done: false, doneAt: 0, carried: true, carriedFrom: t.carriedFrom || prev.day,
  })) : [];
  const kinds = new Set(carried.map(t => t.kind));
  const tasks = [...carried];
  const add = (kind, n) => {
    if (kinds.has(kind) || tasks.length >= 7) return;
    kinds.add(kind);
    const k = TASK_KINDS[kind];
    tasks.push({ id: `${today}-${kind}`, kind, n, label: k.label(n), sub: k.sub, min: k.min(n), done: false, carried: false });
  };
  // Anti-snowball: each carried task removes new material from today.
  const lighten = carried.length;
  const due = Math.max(dueKeys(state, now).length, 0);
  if (due > 0) add('reviews', due);
  const newN = Math.max(2, Math.min(newRemainingToday(state, now), state.settings.newPerDay) - 2 * lighten);
  add('new', Math.round(newN * (1 - state.settings.proShare)) || 2);
  if (lighten < 2) add('pro', Math.max(1, Math.round(newN * state.settings.proShare)));
  add('chunk', 1);
  if (ctx.missionAvailable && lighten < 3) add('mission', 1);
  if (lighten < 2) add('shadow', 5);
  const plan = { day: today, tasks, created: now, lightened: lighten };
  ensureVerbTask(plan, ctx);
  state.plans[today] = plan;
  // keep 60 days of history
  const keys = Object.keys(state.plans).sort();
  while (keys.length > 60) delete state.plans[keys.shift()];
  return plan;
}

/** Mark the first open task of `kind` as done. Returns true if a task was ticked. */
export function completeTask(state, kind, now = Date.now()) {
  const plan = state.plans[dayKey(now)];
  if (!plan) return false;
  const t = plan.tasks.find(x => x.kind === kind && !x.done);
  if (!t) return false;
  t.done = true; t.doneAt = now;
  state.clues += 1;
  return true;
}

export function toggleTask(state, id, now = Date.now()) {
  const plan = state.plans[dayKey(now)];
  const t = plan && plan.tasks.find(x => x.id === id);
  if (!t) return;
  t.done = !t.done; t.doneAt = t.done ? now : 0;
  state.clues += t.done ? 1 : -1;
  if (state.clues < 0) state.clues = 0;
}

export function planProgress(plan) {
  const done = plan.tasks.filter(t => t.done).length;
  return { done, total: plan.tasks.length, closed: plan.tasks.length > 0 && done === plan.tasks.length };
}

/** Status of the 7 days of a week (offset 0 = current week, -1 = previous): 'ok' | 'partial' | 'none' | 'today' | 'future'. */
export function weekStrip(state, now = Date.now(), offset = 0) {
  const today = dayKey(now);
  const d = new Date(now + offset * 7 * DAY);
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
  return Array.from({ length: 7 }, (_, i) => {
    const ts = monday + i * DAY + 3600000; // +1h guards against DST edges
    const k = dayKey(ts);
    const p = state.plans[k];
    let status = 'none';
    if (k === today) status = 'today';
    else if (k > today) status = 'future';
    else if (p) status = planProgress(p).closed ? 'ok' : 'partial';
    else if (state.days[k]) status = 'partial';
    return { key: k, date: new Date(ts).getDate(), month: new Date(ts).getMonth(), letter: 'LMMJVSD'[i], status };
  });
}
