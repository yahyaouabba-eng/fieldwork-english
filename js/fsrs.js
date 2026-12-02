// FSRS-5 scheduler (Free Spaced Repetition Scheduler), default parameters.
// Reference: https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm
// Ratings: 1 = Again (oublié), 2 = Hard (difficile), 3 = Good (bon), 4 = Easy (facile).

export const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY = 86400000;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function retrievability(elapsedDays, stability) {
  if (!stability) return 0;
  return Math.pow(1 + FACTOR * Math.max(0, elapsedDays) / stability, DECAY);
}

export function intervalDays(stability, retention = 0.9) {
  return (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

function initStability(g) { return Math.max(W[g - 1], 0.1); }
function initDifficulty(g) { return clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10); }

function nextDifficulty(d, g) {
  const delta = -W[6] * (g - 3);
  const dp = d + delta * (10 - d) / 9; // linear damping
  return clamp(W[7] * initDifficulty(4) + (1 - W[7]) * dp, 1, 10); // mean reversion
}

function recallStability(d, s, r, g) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}

function forgetStability(d, s, r) {
  const sf = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(sf, s);
}

function shortTermStability(s, g) { return s * Math.exp(W[17] * (g - 3 + W[18])); }

export function newCard() {
  return { s: 0, d: 0, reps: 0, lapses: 0, last: 0, due: 0, state: 'new' };
}

/**
 * Apply a review. Returns a new card object (input is not mutated).
 * Cards answered "Again" come back after 1 minute (relearning inside the session).
 */
export function review(card, rating, now = Date.now(), retention = 0.9) {
  const c = { ...card };
  const g = clamp(Math.round(rating), 1, 4);
  if (c.state === 'new' || !c.s) {
    c.s = initStability(g);
    c.d = initDifficulty(g);
  } else {
    const elapsed = (now - c.last) / DAY;
    if (elapsed < 1) {
      c.s = Math.max(0.1, shortTermStability(c.s, g));
    } else {
      const r = retrievability(elapsed, c.s);
      c.s = g === 1 ? forgetStability(c.d, c.s, r) : recallStability(c.d, c.s, r, g);
    }
    c.d = nextDifficulty(c.d, g);
  }
  c.reps += 1;
  if (g === 1) {
    c.lapses += (card.state === 'review' ? 1 : 0);
    c.state = 'learning';
    c.due = now + 60 * 1000;
  } else {
    const days = clamp(Math.round(intervalDays(c.s, retention)), 1, 36500);
    c.state = 'review';
    c.due = now + days * DAY;
  }
  c.last = now;
  return c;
}

/** Preview of the next interval for each rating, in a short French label. */
export function previewLabels(card, now = Date.now(), retention = 0.9) {
  return [1, 2, 3, 4].map(g => {
    const n = review(card, g, now, retention);
    const ms = n.due - now;
    if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + ' min';
    const d = Math.round(ms / DAY);
    if (d < 31) return d + ' j';
    if (d < 365) return Math.round(d / 30) + ' mois';
    return (d / 365).toFixed(1) + ' an';
  });
}
