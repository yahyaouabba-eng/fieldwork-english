// Learning engine: card bookkeeping, item status, session composition.
// Pure functions over a plain `state` object so they can be unit-tested in Node.
import { newCard, review, retrievability } from './fsrs.js';

export const DAY = 86400000;

export function dayKey(ts = Date.now()) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function defaultState(now = Date.now()) {
  return {
    v: 1,
    created: now,
    settings: { retention: 0.9, newPerDay: 8, proShare: 0.35, theme: 'auto', rate: 1, voice: '' },
    cards: {},
    log: [],
    errors: {},
    plans: {},
    clues: 0,
    missions: {},
    placementDone: false,
    known: {},
    newToday: { day: '', n: 0 },
    days: {},
    lastBackup: 0,
  };
}

const cardKey = (id, dir) => `${id}:${dir}`;

/** Irregular verbs: "go, went, gone" read aloud; "/" alternatives read as "or". */
export const isVerb = it => !!it && it.type === 'verb';
export const sayText = it => isVerb(it) ? [it.en, it.past, it.pp].map(f => f.replace(/\s*\/\s*/g, ' or ')).join(', ') : it.en;

/** Next irregular verbs never seen, most frequent first. */
export function pickVerbs(state, items, n) {
  return items.filter(it => isVerb(it) && itemStatus(state, it.id) === 'new').sort((a, b) => (b.zipf || 0) - (a.zipf || 0)).slice(0, Math.max(0, n));
}

export function getCard(state, id, dir) {
  return state.cards[cardKey(id, dir)];
}

/** 'new' | 'seen' | 'recognized' | 'produced' | 'known' */
export function itemStatus(state, id) {
  if (state.known[id]) return 'known';
  const r = getCard(state, id, 'r');
  const p = getCard(state, id, 'p');
  // one lucky answer is not mastery: require at least two successful reviews
  if (p && p.state === 'review' && p.s >= 2 && p.reps >= 2) return 'produced';
  if (r && r.state === 'review' && r.s >= 2 && r.reps >= 2) return 'recognized';
  if (r || p) return 'seen';
  return 'new';
}

export function counts(state, items, filter = () => true) {
  const c = { total: 0, new: 0, seen: 0, recognized: 0, produced: 0, known: 0 };
  for (const it of items) {
    if (!filter(it)) continue;
    c.total++;
    c[itemStatus(state, it.id)]++;
  }
  // produced items are also recognized; known counts as recognized for the learner
  c.recognizedAll = c.recognized + c.produced + c.known;
  return c;
}

export function dueKeys(state, now = Date.now()) {
  return Object.entries(state.cards)
    .filter(([, c]) => c.due <= now)
    .map(([k, c]) => ({ key: k, card: c, r: retrievability((now - c.last) / DAY, c.s) }))
    .sort((a, b) => a.r - b.r)
    .map(x => x.key);
}

export function newRemainingToday(state, now = Date.now()) {
  const day = dayKey(now);
  const used = state.newToday.day === day ? state.newToday.n : 0;
  return Math.max(0, state.settings.newPerDay - used);
}

/** Pick never-seen items, interleaving general and professional tracks by proShare. */
export function pickNew(state, items, n, opts = {}) {
  if (n <= 0) return [];
  // irregular verbs have their own daily task: keep them out of the general new-word flow
  const fresh = items.filter(it => !isVerb(it) && itemStatus(state, it.id) === 'new' && (!opts.track || it.track === opts.track));
  const gen = fresh.filter(it => it.track === 'gen').sort((a, b) => (b.zipf || 0) - (a.zipf || 0));
  const pro = fresh.filter(it => it.track !== 'gen');
  const out = [];
  const share = opts.track ? 0 : state.settings.proShare;
  let proDebt = 0;
  while (out.length < n && (gen.length || pro.length)) {
    proDebt += share;
    if ((proDebt >= 1 && pro.length) || !gen.length) { out.push(pro.shift()); proDebt -= 1; }
    else out.push(gen.shift());
  }
  return out;
}

const tokenCount = s => (s || '').split(/\s+/).filter(Boolean).length;
export const canBuild = it => it.ex && tokenCount(it.ex) >= 4 && tokenCount(it.ex) <= 12;

/**
 * Compose a session.
 * mode: 'standard' | 'night' | 'transport' | 'errors' | 'new-only' | 'reviews-only'
 * Returns an array of exercises { kind, id, dir }.
 */
export function buildSession(state, items, { minutes = 10, mode = 'standard', now = Date.now(), track } = {}) {
  const byId = new Map(items.map(it => [it.id, it]));
  const perMin = mode === 'night' ? 3 : 5;
  const cap = Math.max(4, Math.round(minutes * perMin));
  const out = [];

  if (mode === 'errors') {
    const ids = Object.entries(state.errors).sort((a, b) => b[1].n - a[1].n).map(([id]) => id).filter(id => byId.has(id));
    for (const id of ids.slice(0, cap)) {
      out.push({ kind: 'flash', id, dir: 'r' });
      out.push({ kind: canBuild(byId.get(id)) ? 'build' : 'flash', id, dir: 'p' });
    }
    return out.slice(0, cap);
  }

  let due = mode === 'new-only' ? [] : dueKeys(state, now);
  if (mode === 'night') {
    // calm review of recently studied items only
    due = Object.entries(state.cards).filter(([, c]) => now - c.last < 3 * DAY).map(([k]) => k);
  }
  if (track) due = due.filter(k => byId.get(k.split(':')[0])?.track === track);
  let i = 0;
  for (const key of due) {
    if (out.length >= Math.ceil(cap * (mode === 'reviews-only' || mode === 'night' ? 1 : 0.75))) break;
    const [id, dir] = key.split(':');
    const it = byId.get(id);
    if (!it) continue;
    let kind = 'flash';
    if (mode === 'transport') kind = 'mcq';
    else if (mode === 'night') kind = 'calm';
    else if (dir === 'r' && it.ex && i % 3 === 1) kind = 'listen';
    else if (dir === 'p' && canBuild(it) && i % 2 === 1) kind = 'build';
    out.push({ kind, id, dir });
    i++;
  }

  if (mode !== 'night' && mode !== 'reviews-only') {
    const room = cap - out.length;
    const n = Math.min(newRemainingToday(state, now), Math.max(0, Math.ceil(room / 3)), Math.ceil(minutes / 1.5));
    for (const it of pickNew(state, items, n, { track })) {
      out.push({ kind: 'learn', id: it.id, dir: 'r' });
      out.push({ kind: mode === 'transport' ? 'mcq' : 'flash', id: it.id, dir: 'r', again: true });
    }
  }
  return out;
}

/** Record an answer. rating 1..4. Returns updated card. */
export function answer(state, ex, rating, now = Date.now()) {
  const key = cardKey(ex.id, ex.dir);
  const prev = state.cards[key] || newCard();
  const isNew = !state.cards[ex.id + ':r'] && !state.cards[ex.id + ':p'];
  const next = review(prev, rating, now, state.settings.retention);
  state.cards[key] = next;
  if (isNew && !ex.id.startsWith('v-')) {
    const day = dayKey(now);
    if (state.newToday.day !== day) state.newToday = { day, n: 0 };
    state.newToday.n++;
  }
  // unlock production once recognition is stable enough
  if (ex.dir === 'r' && rating >= 3 && !state.cards[ex.id + ':p'] && next.reps >= 2) {
    state.cards[ex.id + ':p'] = { ...newCard(), due: now + DAY };
  }
  if (rating === 1) {
    const e = state.errors[ex.id] || { n: 0, last: 0 };
    e.n++; e.last = now; e.kind = ex.kind;
    state.errors[ex.id] = e;
  } else if (state.errors[ex.id] && rating >= 3 && ex.fromErrors) {
    state.errors[ex.id].n = Math.max(0, state.errors[ex.id].n - 1);
    if (!state.errors[ex.id].n) delete state.errors[ex.id];
  }
  state.log.push({ t: now, id: ex.id, d: ex.dir, g: rating, k: ex.kind });
  if (state.log.length > 20000) state.log.splice(0, state.log.length - 20000);
  const dk = dayKey(now);
  const ds = state.days[dk] || (state.days[dk] = { n: 0, ok: 0, sec: 0 });
  ds.n++; if (rating >= 3) ds.ok++;
  return next;
}

/**
 * What happened on a given day, rebuilt from the review log.
 * learned = items seen for the first time that day; reviewed = older items practised that day.
 */
export function dayJournal(state, key) {
  const firstDay = new Map();
  const per = new Map();
  for (const l of state.log) {
    const k = dayKey(l.t);
    if (!firstDay.has(l.id)) firstDay.set(l.id, k);
    if (k !== key) continue;
    const e = per.get(l.id) || { id: l.id, n: 0, ok: 0, ko: 0 };
    e.n++; if (l.g >= 3) e.ok++; if (l.g === 1) e.ko++;
    per.set(l.id, e);
  }
  const all = [...per.values()];
  return {
    learned: all.filter(e => firstDay.get(e.id) === key).map(e => e.id),
    reviewed: all.filter(e => firstDay.get(e.id) !== key).map(e => e.id),
    errors: all.filter(e => e.ko > 0).map(e => e.id),
    answers: all.reduce((a, e) => a + e.n, 0),
    ok: all.reduce((a, e) => a + e.ok, 0),
  };
}

export function markKnown(state, ids) {
  for (const id of ids) state.known[id] = 1;
}

/** Weekly counts of items that became "produced" — approximated by successful production reviews. */
export function weeklyProduced(state, weeks = 8, now = Date.now()) {
  const out = Array(weeks).fill(0);
  const seen = new Set();
  for (const l of state.log) {
    if (l.d !== 'p' || l.g < 3 || seen.has(l.id)) continue;
    seen.add(l.id);
    const w = Math.floor((now - l.t) / (7 * DAY));
    if (w < weeks) out[weeks - 1 - w]++;
  }
  return out;
}

export function streakDays(state, now = Date.now()) {
  let n = 0;
  for (let i = 0; i < 7; i++) if (state.days[dayKey(now - i * DAY)]) n++;
  return n;
}

/** Pedagogical level estimate from recognised general vocabulary. Not a certification. */
export function estimateLevel(recognizedGeneral) {
  const bands = [['A1', 0], ['A2', 300], ['B1', 1000], ['B2', 2200], ['C1', 3500]];
  let cur = bands[0];
  for (const b of bands) if (recognizedGeneral >= b[1]) cur = b;
  const idx = bands.indexOf(cur);
  const next = bands[idx + 1];
  const pct = next ? Math.round(100 * (recognizedGeneral - cur[1]) / (next[1] - cur[1])) : 100;
  return { level: cur[0], next: next ? next[0] : null, pct };
}

export const RANKS = [
  { name: 'Analyst', min: 0 },
  { name: 'Associate Investigator', min: 30 },
  { name: 'Senior Investigator', min: 120 },
  { name: 'Manager', min: 300 },
  { name: 'Director', min: 600 },
];

export function rankFor(clues) {
  let r = RANKS[0], next = RANKS[1];
  for (let i = 0; i < RANKS.length; i++) if (clues >= RANKS[i].min) { r = RANKS[i]; next = RANKS[i + 1] || null; }
  return { ...r, next, index: RANKS.indexOf(r) };
}
