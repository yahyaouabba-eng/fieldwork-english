// Fieldwork: app shell, tabs and screens.
import { load, save as persist, requestPersistence, exportBlob, parseImport, reset } from './store.js';
import { retrievability } from './fsrs.js';
import { buildSession, canBuild, counts, itemStatus, dueKeys, dayKey, weeklyProduced, streakDays, estimateLevel, rankFor, RANKS, markKnown, newRemainingToday, dayJournal, pickVerbs, isVerb, sayText, DAY } from './engine.js';
import { ensurePlan, completeTask, toggleTask, planProgress, weekStrip, VERBS_PER_DAY } from './planning.js';
import { runSession, runHandsFree, runShadow, popClue, alertToast } from './session.js';
import { runMission, missionProgress, nextMission } from './missions.js';
import { initLoupe, lw, esc } from './loupe.js';
import { englishVoices, setPreferred, speak } from './speech.js';

const $app = document.getElementById('app');
let state = load();
let items = [], byId = new Map(), missions = [];
const APP_VERSION = '1.4';
let pendingReload = false;
let verbQuery = '', verbFilter = 'all';
let tab = 'today', sub = null, minutes = 10, libQuery = '', libFilter = 'all', weekOff = 0;

const ICON = {
  today: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plan: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8.5 14.5l2 2 4-4"/>',
  path: '<path d="M4 19V5l8 3 8-3v14l-8 3z"/>',
  missions: '<path d="M3 7h7l2 2h9v10H3z"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
};
const LABEL = { today: "Aujourd'hui", plan: 'Planning', path: 'Parcours', missions: 'Missions', progress: 'Progrès' };
const loupeSvg = (s = 20, c = '#E85D2A') => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.6"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l6 6"/></svg>`;
const bar = (v, cls = '') => `<div class="prog ${cls}"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></div>`;

function save() { persist(state); }
function ctx(extra = {}) {
  return { state, items, byId, save, onTask: kind => { const t = completeTask(state, kind); save(); return t; }, onDone: () => render(), ...extra };
}
function applyTheme() {
  const t = state.settings.theme;
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

async function boot() {
  try {
    const [c, m] = await Promise.all([fetch('data/content.json').then(r => r.json()), fetch('data/missions.json').then(r => r.json())]);
    items = c.items; missions = m;
  } catch (e) {
    $app.innerHTML = '<div class="view"><h1>Chargement impossible</h1><p class="mt8">Le contenu n\'a pas pu être chargé. Vérifie ta connexion pour la première ouverture.</p></div>';
    return;
  }
  byId = new Map(items.map(it => [it.id, it]));
  applyTheme();
  setPreferred(state.settings.voice);
  initLoupe({
    lookup: w => {
      const it = items.find(x => x.en.toLowerCase() === w) || items.find(x => x.type === 'word' && (w === x.en.toLowerCase() + 's' || w === x.en.toLowerCase() + 'ed' || w === x.en.toLowerCase() + 'd' || w === x.en.toLowerCase() + 'ing'));
      if (!it) return null;
      const s = itemStatus(state, it.id);
      return { id: it.id, en: it.en, fr: it.fr, ipa: it.ipa, meta: `${it.zipf ? 'Zipf ' + it.zipf + ' · ' : ''}${{ new: 'jamais vu', seen: 'vu', recognized: 'reconnu', produced: 'maîtrisé', known: 'déjà connu' }[s]}`, canAdd: s === 'new' };
    },
    onAdd: id => {
      state.cards[id + ':r'] = { s: 0, d: 0, reps: 0, lapses: 0, last: 0, due: Date.now(), state: 'new' };
      const p = plan(); p.added = [...new Set([...(p.added || []), id])];
      save(); alertToast('Ajouté au dossier : à réviser dès la prochaine séance');
    },
  });
  requestPersistence();
  const h = location.hash.replace('#', '');
  if (LABEL[h]) tab = h;
  if (!state.placementDone) return placement();
  render();
}

function plan() {
  const verbs = items.filter(isVerb);
  const verbsSeen = verbs.filter(it => isSeen(it.id)).length;
  const p = ensurePlan(state, { missionAvailable: !!nextMission(state, missions), verbsLeft: verbs.length - verbsSeen, verbsSeen });
  // remember the expression shown that day, so the journal can show it again later
  if (!p.chunk && items.length) p.chunk = chunkForDay(p.day).id;
  return p;
}

function render() {
  if (pendingReload && !document.querySelector('.session')) return location.reload();
  const p = plan();
  save();
  const open = p.tasks.filter(t => !t.done).length;
  const views = { today, plan: planning, path, missions: missionsView, progress };
  $app.innerHTML = `<main class="view">${(views[tab] || today)()}</main>
    <nav class="tabbar">${Object.keys(LABEL).map(k => `<button class="${k === tab ? 'on' : ''}" data-tab="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICON[k]}</svg>${LABEL[k]}${k === 'plan' && open ? `<span class="badge">${open}</span>` : ''}</button>`).join('')}</nav>`;
  $app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; sub = null; history.replaceState(null, '', '#' + tab); render(); window.scrollTo(0, 0); });
  bind();
}

/* ---------- Actions ---------- */
const ACTIONS = {
  start: () => startSession('standard', minutes),
  dur: el => { minutes = +el.dataset.v; render(); },
  moment: el => moment(el.dataset.v),
  task: el => runTask(el.dataset.v),
  toggle: el => { toggleTask(state, el.dataset.v); const pp = planProgress(plan()); if (pp.closed) popClue('Journée bouclée !'); save(); render(); },
  sub: el => { sub = el.dataset.v; render(); window.scrollTo(0, 0); },
  back: () => { sub = null; render(); },
  mission: el => runMission(ctx(), missions.find(m => m.id === el.dataset.v)),
  track: el => startSession('standard', 10, el.dataset.v),
  errors: () => { const q = buildSession(state, items, { minutes: 5, mode: 'errors' }); if (!q.length) return alertToast('Aucune erreur à revoir pour l\'instant'); runSession(ctx(), { queue: q, mode: 'errors' }); },
  settings: () => { tab = 'progress'; sub = 'settings'; render(); },
  export: () => doExport(),
  import: () => document.getElementById('importFile').click(),
  reset: () => { if (confirm('Effacer toute ta progression sur cet appareil ?')) { reset(); state = load(); location.reload(); } },
  placement: () => placement(),
  say: el => speak(el.dataset.v),
  lib: el => { libFilter = el.dataset.v; render(); },
  chunk: () => runTask('chunk'),
  day: el => { tab = 'plan'; sub = 'day:' + el.dataset.v; render(); window.scrollTo(0, 0); },
  wk: el => { weekOff = Math.min(0, weekOff + +el.dataset.v); render(); },
  replay: el => replayDay(el.dataset.v),
  free: el => freeReview(el.dataset.v),
  verbs: el => learnVerbs(+el.dataset.v || VERBS_PER_DAY, 'verbs'),
  verbreview: () => { const ids = items.filter(it => isVerb(it) && isSeen(it.id)).sort((a, b) => lastSeen(a.id) - lastSeen(b.id)).map(it => it.id); if (!ids.length) return alertToast('Apprends d\'abord quelques verbes.'); freeReview(ids.slice(0, 20)); },
  vfilter: el => { verbFilter = el.dataset.v; render(); },
  update: () => forceUpdate(),
  freelist: () => { const ids = libraryList().filter(it => isSeen(it.id)).map(it => it.id); freeReview(ids); },
  relisten: el => { const ids = dayItems(el.dataset.v); runHandsFree(ctx(), ids.map(id => byId.get(id)), null); },
};

function bind() {
  $app.querySelectorAll('[data-a]').forEach(el => el.addEventListener('click', e => { e.stopPropagation(); ACTIONS[el.dataset.a](el); }));
  const vs = $app.querySelector('#verbSearch');
  if (vs) vs.oninput = () => { verbQuery = vs.value; const pos = vs.selectionStart; render(); const n = $app.querySelector('#verbSearch'); n.focus(); n.setSelectionRange(pos, pos); };
  const s = $app.querySelector('#libSearch');
  if (s) s.oninput = () => { libQuery = s.value; const pos = s.selectionStart; render(); const n = $app.querySelector('#libSearch'); n.focus(); n.setSelectionRange(pos, pos); };
  $app.querySelectorAll('[data-set]').forEach(el => el.onchange = () => {
    const k = el.dataset.set; let v = el.value;
    if (['retention', 'proShare', 'rate'].includes(k)) v = parseFloat(v);
    if (k === 'newPerDay') v = parseInt(v, 10);
    state.settings[k] = v; save();
    if (k === 'theme') applyTheme();
    if (k === 'voice') { setPreferred(v); speak('Hello, this is your new voice.'); }
    render();
  });
}

function startSession(mode, mins, track, task) {
  const q = buildSession(state, items, { minutes: mins, mode, track });
  if (!q.length) {
    if (mode === 'night') return alertToast('Rien à revoir ce soir : tu n\'as rien étudié ces 3 derniers jours.');
    // never a dead end: fall back to a free review of words already seen
    if (seenIds().length) {
      alertToast(mode === 'new-only' ? 'Nouveaux mots du jour déjà faits : révision libre de tes mots à la place.' : 'Rien n\'est dû maintenant : révision libre de tes derniers mots.');
      return freeReview('recent');
    }
    return alertToast('Rien à réviser pour l\'instant : lance d\'abord une séance pour découvrir des mots.');
  }
  if (task === undefined) {
    if (track === 'pro' || track === 'fraud') task = 'pro';
    else if (track === 'gen') task = 'new';
    else if (mode === 'standard' || mode === 'transport') task = q.some(e => e.kind === 'learn') ? 'new' : 'reviews';
    else if (mode === 'reviews-only') task = 'reviews';
    else task = null;
  }
  const onTask = kind => {
    let t = completeTask(state, kind);
    // a full session also covers the reviews task when nothing is due any more
    if (kind !== 'reviews' && dueKeys(state).length === 0) t = completeTask(state, 'reviews') || t;
    save(); return t;
  };
  runSession(ctx({ onTask }), { queue: q, mode, task });
}

function moment(v) {
  if (v === 'wake') return startSession('reviews-only', 5);
  if (v === 'transport') return startSession('transport', 12);
  if (v === 'night') return startSession('night', 8, undefined, null);
  if (v === 'hands') {
    const learnt = items.filter(it => ['seen', 'recognized', 'produced'].includes(itemStatus(state, it.id)));
    const list = (learnt.length >= 5 ? learnt : items.filter(it => it.track === 'gen' && it.type === 'chunk')).sort(() => Math.random() - .5).slice(0, 15);
    return runHandsFree(ctx(), list, null);
  }
  if (v === 'intense') return startSession('standard', 30);
}

function chunkForDay(key) {
  const pool = items.filter(it => it.type === 'chunk');
  const [y, m, d] = key.split('-').map(Number);
  return pool[Math.floor(Date.UTC(y, m - 1, d) / DAY) % pool.length];
}
function chunkOfDay() { return byId.get(plan().chunk) || chunkForDay(dayKey()); }

function runTask(kind) {
  if (kind === 'reviews') return startSession('reviews-only', 10, undefined, 'reviews');
  if (kind === 'new') return startSession('new-only', 8, 'gen', 'new');
  if (kind === 'pro') { const t = state.settings.proShare && Math.random() < .5 ? 'fraud' : 'pro'; return startSession('new-only', 6, t, 'pro'); }
  if (kind === 'mission') { const m = nextMission(state, missions); if (m) return runMission(ctx(), m); return alertToast('Toutes les missions sont terminées'); }
  if (kind === 'shadow') {
    const pool = items.filter(it => it.type === 'chunk').sort(() => Math.random() - .5).slice(0, 5);
    return runShadow(ctx(), pool, 'shadow');
  }
  if (kind === 'verbs') return learnVerbs(VERBS_PER_DAY, 'verbs');
  if (kind === 'chunk') {
    const c = chunkOfDay();
    const q = [{ kind: 'learn', id: c.id, dir: 'r' }];
    return runSession(ctx(), { queue: q, mode: 'standard', task: 'chunk' });
  }
}

/* ---------- Views ---------- */
function greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function dateLabel() { return new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }); }

function today() {
  const due = dueKeys(state).length;
  const newN = newRemainingToday(state);
  const rank = rankFor(state.clues);
  const m = nextMission(state, missions);
  const mp = m && missionProgress(state, m);
  const hour = new Date().getHours();
  const suggested = hour >= 21 || hour < 5 ? 'night' : null;
  const c = chunkOfDay();
  const seen = seenIds().length;
  return `
  <div class="row between"><div><div class="eyebrow">${esc(dateLabel())}</div><h1 class="mt4">${greet()},<br>OBA</h1></div>
    <button class="avatar" data-a="settings" aria-label="Profil">OB</button></div>
  <div class="row gap8 mt12 wrap"><span class="chip on">${esc(rank.name.replace(' Investigator', ''))} · ${state.clues} 🔍</span><span class="chip">${streakDays(state)} / 7 jours actifs</span></div>
  ${suggested ? `<button class="notice mt12" data-a="moment" data-v="night" style="width:100%;background:#16203A;color:#E9DCC7">☾ Il est tard : lance une révision du soir, calme et sans nouveauté.</button>` : ''}
  <div class="hero mt16">
    <svg style="position:absolute;right:-30px;top:-30px;opacity:.12" width="190" height="190" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-width="2"/><circle cx="50" cy="50" r="30" fill="none" stroke="#fff" stroke-width="2"/><circle cx="50" cy="50" r="14" fill="none" stroke="#fff" stroke-width="2"/></svg>
    <div class="eyebrow">Séance du jour</div>
    <div style="font-size:24px;font-weight:750;margin-top:6px">Lancer ma séance</div>
    <div style="font-size:14px;opacity:.75;margin-top:4px">${due} révisions · ${newN} nouveautés possibles</div>
    <div class="durs">${[3, 5, 10, 15, 20, 30].map(v => `<button class="${v === minutes ? 'on' : ''}" data-a="dur" data-v="${v}">${v}</button>`).join('')}</div>
    <button class="btn" data-a="start" style="width:100%">${loupeSvg(22)} Ouvrir l'enquête · ${minutes} min</button>
  </div>
  ${seen ? `<div class="card mt12"><div class="row between"><div><div style="font-weight:800;font-size:16px">↺ Revoir mes mots</div><div class="small muted mt4">Quand tu veux, autant de fois que tu veux · ${seen} mots déjà vus</div></div></div>
    <div class="row gap6 mt12 wrap"><button class="chip on" data-a="free" data-v="recent">Derniers vus</button><button class="chip" data-a="free" data-v="weak">Les plus fragiles</button><button class="chip" data-a="free" data-v="random">Au hasard</button></div></div>` : ''}
  <h3>Moments de vie</h3>
  <div class="moments">
    <button class="moment" data-a="moment" data-v="wake"><span style="font-size:20px">☀</span>Réveil</button>
    <button class="moment" data-a="moment" data-v="transport"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4M16 21l-2-4"/></svg>Transports</button>
    <button class="moment" data-a="moment" data-v="hands"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 15v-3a8 8 0 0116 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>Mains libres</button>
    <button class="moment" data-a="moment" data-v="night"><span style="font-size:20px">☾</span>Nuit</button>
  </div>
  <button class="btn ghost mt12 small" data-a="moment" data-v="intense" style="width:100%">⚡ Mode intensif · 30 min</button>
  ${m ? `<button class="cork" data-a="mission" data-v="${m.id}" style="width:100%;display:block;text-align:left">
    <svg style="position:absolute;inset:0" width="100%" height="140"><path d="M56 56 L174 80 L290 54" stroke="#C0262D" stroke-width="2" fill="none"/></svg>
    <div class="title">${esc(m.title)} · étape ${Math.min(mp.step + 1, mp.total)} / ${mp.total}</div>
    <div class="note" style="left:14px;top:48px;width:88px;transform:rotate(-5deg)" class="mono">${esc(m.case)}<br>${esc(m.place)}</div>
    <div class="note" style="left:140px;top:72px;width:84px;transform:rotate(4deg);background:#FFF6C9;font-weight:600;font-family:Inter,sans-serif">${m.track === 'fraud' ? 'IBAN changed 3 days ago?' : 'Table for two?'}</div>
    <div class="note" style="left:250px;top:46px;width:86px;transform:rotate(-3deg)">${m.track === 'fraud' ? 'VENDOR<br>no TRN ✗' : 'ORDER<br>fish ≠ chicken'}</div>
    <span class="pin" style="left:52px;top:48px"></span><span class="pin" style="left:176px;top:72px"></span><span class="pin" style="left:288px;top:46px"></span>
  </button>` : ''}
  <div class="card mt12"><div class="row between"><div class="small muted" style="font-weight:700">EXPRESSION DU JOUR</div><button data-a="say" data-v="${esc(c.en)}">🔊</button></div>
    <div style="font-size:18px;font-weight:650;margin-top:6px">“${lw(c.en)}”</div><div class="small muted mt4">${esc(c.fr)}</div></div>
  <p class="small muted mt16" style="text-align:center">Fieldwork · version ${APP_VERSION}</p>`;
}

function planning() {
  if (sub && sub.startsWith('day:')) return dayView(sub.slice(4));
  const p = plan();
  const pp = planProgress(p);
  const wk = weekStrip(state, Date.now(), weekOff);
  const carried = p.tasks.filter(t => t.carried && !t.done).length;
  const hour = new Date().getHours();
  return `
  <div class="row between"><div><div class="eyebrow">Planning · ${esc(dateLabel())}</div><h1 class="mt4">${hour >= 19 ? 'Bilan du jour' : 'Ordre de mission'}</h1></div>
    <div style="text-align:right"><div style="font-size:22px;font-weight:800">${pp.done}<span class="muted" style="font-size:15px">/${pp.total}</span></div><div class="small muted">pointées</div></div></div>
  <div class="row between mt12"><button class="chip" data-a="wk" data-v="-1">‹ Semaine</button><span class="small muted">${weekOff ? monthLabel(wk) : 'Touche un jour pour le revoir'}</span><button class="chip" data-a="wk" data-v="1" ${weekOff ? '' : 'disabled style="opacity:.35"'}>Semaine ›</button></div>
  <div class="week">${wk.map(d => `<button ${d.status === 'future' ? 'disabled' : `data-a="day" data-v="${d.key}"`} class="${d.status === 'today' ? 'today' : ''} ${d.status === 'future' ? 'future' : ''}"><div class="l">${d.letter}</div><div class="n">${d.date}</div><div class="s" style="color:${d.status === 'ok' ? 'var(--ok)' : 'var(--acc)'}">${d.status === 'ok' ? '✓' : d.status === 'partial' ? '↻' : d.status === 'today' ? '●' : ''}</div></button>`).join('')}</div>
  ${carried ? `<div class="notice mt12"><span style="font-size:20px">↻</span>${carried} tâche${carried > 1 ? 's' : ''} reportée${carried > 1 ? 's' : ''}. Elle${carried > 1 ? 's passent' : ' passe'} en premier, rien n'est perdu.${p.lightened >= 2 ? ' Journée allégée automatiquement.' : ''}</div>` : ''}
  <div class="mt8">${p.tasks.map(t => `
    <div class="task ${t.done ? 'done' : ''} ${t.carried && !t.done ? 'carried' : ''}">
      <button class="box ${t.done ? 'ok' : ''}" data-a="toggle" data-v="${t.id}" aria-label="Pointer">${t.done ? '✓' : ''}</button>
      <div class="grow"><div class="tt">${esc(t.label)}</div><div class="ts">${t.done ? 'pointée à ' + new Date(t.doneAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : `≈ ${t.min} min · ${esc(t.sub)}${t.carried ? ' · <b style="color:var(--acc)">reportée ↻</b>' : ''}`}</div></div>
      ${t.done ? '' : `<button class="play" data-a="task" data-v="${t.kind}" aria-label="Lancer">▶</button>`}
    </div>`).join('')}</div>
  <div class="row gap12 mt16" style="border:2px dashed var(--line);border-radius:16px;padding:12px">
    <span class="stamp ${pp.closed ? 'closed' : ''}">CASE CLOSED</span>
    <div class="small muted" style="line-height:1.4">${pp.closed ? 'Journée bouclée. Bravo, enquêteur.' : `Pointe les ${pp.total} tâches pour tamponner ta journée. Ce qui reste passera demain.`}</div></div>
  <p class="small muted mt12">Les tâches se pointent toutes seules quand tu termines l'exercice. Tu peux aussi les cocher à la main.</p>`;
}

/** Learn the next irregular verbs (most frequent first). With none left, review the seen ones instead. */
function learnVerbs(n, task) {
  const fresh = pickVerbs(state, items, n);
  const onTask = kind => { const t = completeTask(state, kind); save(); return t; };
  if (!fresh.length) {
    const ids = items.filter(it => isVerb(it) && isSeen(it.id)).sort((a, b) => lastSeen(a.id) - lastSeen(b.id)).slice(0, n).map(it => it.id);
    if (!ids.length) return alertToast('Aucun verbe disponible.');
    return runSession(ctx({ onTask }), { queue: practiceQueue(ids), mode: 'standard', task, practice: true });
  }
  const q = [];
  fresh.forEach(it => q.push({ kind: 'learn', id: it.id, dir: 'r' }));
  // then test each verb once: hide the past and participle
  fresh.forEach(it => q.push({ kind: 'flash', id: it.id, dir: 'r', again: true }));
  runSession(ctx({ onTask }), { queue: q, mode: 'standard', task });
}

function verbsView() {
  const all = items.filter(isVerb).sort((a, b) => (b.zipf || 0) - (a.zipf || 0));
  const seenN = all.filter(it => isSeen(it.id)).length;
  const c = counts(state, all);
  const q = verbQuery.trim().toLowerCase();
  const f = { all: () => true, new: it => !isSeen(it.id), seen: it => isSeen(it.id) }[verbFilter];
  const list = all.filter(f).filter(it => !q || [it.en, it.past, it.pp, it.fr].some(x => x.toLowerCase().includes(q)));
  const mark = it => { const st = itemStatus(state, it.id); return st === 'new' ? '' : st === 'produced' ? '<span style="color:var(--ok)">●</span> ' : st === 'recognized' ? '<span style="color:#5B6B8C">●</span> ' : '<span style="color:var(--acc)">●</span> '; };
  return `<button class="stop" data-a="back">‹ Parcours</button><div class="eyebrow mt8">General English</div><h1 class="mt4">Verbes irréguliers</h1>
    <p class="mt4">${all.length} verbes, du plus fréquent au plus rare. Le Planning t'en donne ${VERBS_PER_DAY} par jour ; ici tu peux en apprendre autant que tu veux.</p>
    <div class="row gap10 mt12"><div class="card grow tight" style="text-align:center"><div class="stat">${seenN}</div><div class="small muted">vus</div></div><div class="card grow tight" style="text-align:center"><div class="stat">${c.produced}</div><div class="small muted">maîtrisés</div></div><div class="card grow tight" style="text-align:center"><div class="stat">${all.length - seenN}</div><div class="small muted">à découvrir</div></div></div>
    <div class="mt12">${bar(100 * seenN / all.length, 'acc')}</div>
    ${seenN < all.length ? `<button class="btn primary mt12" data-a="verbs" data-v="10" style="width:100%">＋ Apprendre 10 verbes de plus</button>` : ''}
    ${seenN ? `<button class="btn ghost mt8" data-a="verbreview" style="width:100%">↺ Réviser mes verbes (${Math.min(20, seenN)})</button>` : ''}
    <div class="search mt16">${loupeSvg(20)}<input id="verbSearch" placeholder="Chercher : go, went, aller…" value="${esc(verbQuery)}" autocomplete="off"><span class="small muted">${list.length}</span></div>
    <div class="row gap6 mt8 wrap">${[['all', 'Tous'], ['new', 'À découvrir'], ['seen', 'Déjà vus']].map(([k, l]) => `<button class="chip ${verbFilter === k ? 'on' : ''}" data-a="vfilter" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="card mt12 tight"><div class="vrow small muted" style="font-weight:700"><span>Base</span><span>Prétérit</span><span>Participe</span><span></span></div></div>
    ${list.map(it => `<div class="card mt6 tight"><div class="vrow"><span class="b">${mark(it)}${esc(it.en)}</span><span>${esc(it.past)}</span><span>${esc(it.pp)}</span><button data-a="say" data-v="${esc(sayText(it))}" aria-label="Écouter">🔊</button></div>
      <div class="small muted mt4">${esc(it.fr)}${it.note ? ` · <span style="color:var(--ink2)">${esc(it.note)}</span>` : ''}</div></div>`).join('')}
    <p class="small muted mt12"><span style="color:var(--acc)">●</span> vu · <span style="color:#5B6B8C">●</span> reconnu · <span style="color:var(--ok)">●</span> maîtrisé. Liste et exemples rédigés pour Fieldwork (brouillon, à relire). Formes britanniques en premier.</p>`;
}

function monthLabel(wk) {
  const f = k => new Date(k + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  return `${f(wk[0].key)} – ${f(wk[6].key)}`;
}

/** Every item worth revisiting for a day: learned, reviewed, added with the loupe, plus the expression of the day. */
function dayItems(key) {
  const p = state.plans[key] || {};
  const j = dayJournal(state, key);
  const chunk = byId.get(p.chunk) || chunkForDay(key);
  return [...new Set([...j.learned, ...j.reviewed, ...(p.added || []), chunk && chunk.id])].filter(id => id && byId.has(id));
}

const isSeen = id => !!(state.cards[id + ':r'] || state.cards[id + ':p']);
const lastSeen = id => Math.max((state.cards[id + ':r'] || {}).last || 0, (state.cards[id + ':p'] || {}).last || 0);

/** Items already met, most recent first (words added with the loupe count too). */
function seenIds() {
  return items.filter(it => isSeen(it.id)).sort((a, b) => lastSeen(b.id) - lastSeen(a.id)).map(it => it.id);
}

/** Practice queue: recall every item, then the reverse direction when it is unlocked. Unknown items are shown first. */
function practiceQueue(ids) {
  const q = [];
  ids.slice(0, 30).forEach((id, i) => {
    const it = byId.get(id);
    if (!it) return;
    if (!isSeen(id) && !state.known[id]) { q.push({ kind: 'learn', id, dir: 'r' }); q.push({ kind: 'flash', id, dir: 'r', again: true }); return; }
    q.push({ kind: it.ex && it.ex !== it.en && i % 3 === 1 ? 'listen' : 'flash', id, dir: 'r' });
    if (state.cards[id + ':p']) q.push({ kind: canBuild(it) && i % 2 === 0 ? 'build' : 'flash', id, dir: 'p' });
  });
  return q;
}

/** Free review, any time, outside the spaced-repetition schedule. which: 'recent' | 'weak' | 'random' | array of ids. */
function freeReview(which) {
  let ids;
  if (Array.isArray(which)) ids = which;
  else {
    const seen = seenIds();
    const now = Date.now();
    const r = id => { const c = state.cards[id + ':r']; return c && c.last ? retrievability((now - c.last) / DAY, c.s) : 0; };
    ids = which === 'weak' ? [...seen].sort((a, b) => (state.errors[b] ? 1 : 0) - (state.errors[a] ? 1 : 0) || r(a) - r(b))
      : which === 'random' ? [...seen].sort(() => Math.random() - .5)
      : seen;
    ids = ids.slice(0, 15);
  }
  const q = practiceQueue(ids);
  if (!q.length) return alertToast('Tu n\'as encore vu aucun mot : lance d\'abord une séance.');
  runSession(ctx(), { queue: q, mode: 'standard', task: null, practice: true });
}

function replayDay(key) {
  const q = practiceQueue(dayItems(key));
  if (!q.length) return alertToast('Rien à refaire pour ce jour-là.');
  runSession(ctx(), { queue: q, mode: 'standard', task: null, practice: true });
}

function dayView(key) {
  const p = state.plans[key];
  const j = dayJournal(state, key);
  const chunk = byId.get(p && p.chunk) || chunkForDay(key);
  const added = ((p && p.added) || []).filter(id => byId.has(id));
  const isToday = key === dayKey();
  const date = new Date(key + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const pct = j.answers ? Math.round(100 * j.ok / j.answers) : 0;
  const row = id => { const it = byId.get(id); return `<div class="card mt8 tight"><div class="row between gap8"><div><span style="font-weight:700;font-size:16px">${lw(it.en)}${isVerb(it) ? ` · ${esc(it.past)} · ${esc(it.pp)}` : ''}</span> <span class="small muted">${esc(it.pos || '')}</span></div><button data-a="say" data-v="${esc(sayText(it))}" aria-label="Écouter">🔊</button></div>
    <div class="small" style="color:var(--ink2)">${esc(it.fr)}${it.ipa ? ` · <span class="mono">/${esc(it.ipa)}/</span>` : ''}</div>${it.ex ? `<div class="small muted mt4">${esc(it.ex)}</div>` : ''}</div>`; };
  const section = (title, ids) => ids.length ? `<h3>${title} · ${ids.length}</h3>${ids.map(row).join('')}` : '';
  const errs = new Set(j.errors);
  const empty = !j.answers && !added.length;
  return `<button class="stop" data-a="back">‹ Planning</button>
  <div class="eyebrow mt8">Journal${isToday ? ' · aujourd\'hui' : ''}</div><h1 class="mt4" style="text-transform:capitalize">${esc(date)}</h1>
  ${p ? `<div class="mt8">${p.tasks.map(t => `<div class="row gap8 small mt4"><span style="width:18px;font-weight:800;color:${t.done ? 'var(--ok)' : 'var(--acc)'}">${t.done ? '✓' : '↻'}</span><span class="grow ${t.done ? '' : 'muted'}">${esc(t.label)}${t.done ? '' : isToday ? ' · à faire' : ' · reportée au lendemain'}</span></div>`).join('')}</div>` : ''}
  ${j.answers ? `<div class="row gap8 mt12"><div class="card tight grow" style="text-align:center"><div style="font-size:22px;font-weight:800">${j.learned.length}</div><div class="small muted">nouveaux</div></div><div class="card tight grow" style="text-align:center"><div style="font-size:22px;font-weight:800">${j.reviewed.length}</div><div class="small muted">révisés</div></div><div class="card tight grow" style="text-align:center"><div style="font-size:22px;font-weight:800">${pct} %</div><div class="small muted">réussite</div></div></div>` : ''}
  ${chunk ? `<div class="card mt12"><div class="row between"><div class="small muted" style="font-weight:700">EXPRESSION DU JOUR</div><button data-a="say" data-v="${esc(chunk.en)}">🔊</button></div>
    <div style="font-size:18px;font-weight:650;margin-top:6px">“${lw(chunk.en)}”</div><div class="small muted mt4">${esc(chunk.fr)}</div>${chunk.note ? `<div class="small mt4" style="color:var(--ink2)">${esc(chunk.note)}</div>` : ''}</div>` : ''}
  ${empty ? `<div class="notice mt12"><span style="font-size:20px">🗂</span>${isToday ? 'Rien d\'étudié encore aujourd\'hui.' : 'Aucune séance enregistrée ce jour-là.'} Tu peux quand même réviser l'expression du jour.</div>` : ''}
  <div class="row gap8 mt16"><button class="btn accent grow" data-a="replay" data-v="${key}">▶ Refaire la séance</button><button class="btn ghost" data-a="relisten" data-v="${key}">🎧 Réécouter</button></div>
  <p class="small muted mt8">Révision libre : refais-la autant de fois que tu veux, ton calendrier ne bouge pas (sauf les mots oubliés, qui reviendront plus tôt).</p>
  ${section('Erreurs du jour', j.errors)}
  ${section('Nouveaux mots et expressions', j.learned.filter(id => !errs.has(id)))}
  ${section('Révisés', j.reviewed.filter(id => !errs.has(id)))}
  ${section('Ajoutés avec la loupe', added.filter(id => !j.learned.includes(id) && !j.reviewed.includes(id)))}`;
}

function path() {
  if (sub === 'verbs') return verbsView();
  if (sub === 'gen' || sub === 'pro' || sub === 'fraud') return trackView(sub);
  if (sub === 'career') return career();
  const cg = counts(state, items, it => it.track === 'gen' && it.type === 'word');
  const cc = counts(state, items, it => it.type === 'chunk');
  const cp = counts(state, items, it => it.track === 'pro' && it.type === 'term');
  const cf = counts(state, items, it => it.track === 'fraud');
  const campus = (id, eyebrow, title, desc, c, dark) => `<button class="card mt12" data-a="sub" data-v="${id}" style="width:100%;text-align:left;${dark ? 'background:#14213D;color:#fff;border-color:#14213D' : ''}">
    <div class="eyebrow" ${dark ? 'style="color:#F7B59A"' : ''}>${eyebrow}</div><div style="font-size:19px;font-weight:800;margin-top:4px">${title}</div>
    <div class="small mt4" style="opacity:.7">${desc}</div><div class="mt12">${bar(100 * c.recognizedAll / Math.max(1, c.total), 'acc')}</div>
    <div class="small mt4" style="opacity:.75">${c.recognizedAll} reconnus · ${c.produced} produits · ${c.total} au total</div></button>`;
  return `<div class="eyebrow">Parcours</div><h1 class="mt4">Tes campus</h1>
    <p class="mt4">L'anglais général reste prioritaire ; le moteur mélange les deux parcours (${Math.round(100 * state.settings.proShare)} % pro).</p>
    ${campus('gen', 'General English', 'Socle de vocabulaire', 'Mots fréquents et expressions du quotidien', counts(state, items, it => it.track === 'gen'), false)}
    ${campus('pro', 'Campus Pro', 'Finance, Audit & Professional English', 'Termes comptables, audit, phrases de réunion', counts(state, items, it => it.track === 'pro'), false)}
    <button class="card mt12" data-a="sub" data-v="verbs" style="width:100%;text-align:left"><div class="eyebrow">General English</div><div style="font-size:19px;font-weight:800;margin-top:4px">Verbes irréguliers</div>
      <div class="small mt4" style="opacity:.7">go · went · gone : la liste complète, ${VERBS_PER_DAY} par jour dans le Planning</div><div class="mt12">${bar(100 * items.filter(it => isVerb(it) && isSeen(it.id)).length / Math.max(1, items.filter(isVerb).length), 'acc')}</div>
      <div class="small mt4" style="opacity:.75">${items.filter(it => isVerb(it) && isSeen(it.id)).length} vus sur ${items.filter(isVerb).length}</div></button>
    ${campus('fraud', 'Forensic Academy', 'Lexique de la fraude (CFE)', 'Vocabulaire des schémas de fraude, enquête, conformité', cf, true)}
    <button class="card mt12" data-a="sub" data-v="career" style="width:100%;text-align:left"><div class="eyebrow">Career Accelerator</div><div style="font-size:19px;font-weight:800;margin-top:4px">Objectif Dubaï · Afrique</div><div class="small muted mt4">Jalons 30 / 60 / 90 / 180 / 365 jours</div></button>
    <p class="small muted mt16">Contenu V1 : ${cg.total} mots, ${cc.total} expressions, ${cp.total + cf.total} termes pro et fraude. Fiches au statut « brouillon » tant qu'elles n'ont pas été relues.</p>`;
}

function trackView(track) {
  const list = items.filter(it => it.track === track);
  const doms = [...new Set(list.map(it => it.domain))];
  const titles = { gen: 'General English', pro: 'Finance & Professional', fraud: 'Forensic Academy' };
  const c = counts(state, items, it => it.track === track);
  return `<button class="stop" data-a="back">‹ Parcours</button>
    <div class="eyebrow mt8">${track === 'fraud' ? 'Lexique organisé par domaines (vocabulaire, pas préparation à l\'examen)' : 'Campus'}</div><h1 class="mt4">${titles[track]}</h1>
    <div class="row gap10 mt12"><div class="card grow tight" style="text-align:center"><div class="stat">${c.recognizedAll}</div><div class="small muted">reconnus</div></div><div class="card grow tight" style="text-align:center"><div class="stat">${c.produced}</div><div class="small muted">produits</div></div><div class="card grow tight" style="text-align:center"><div class="stat">${c.new}</div><div class="small muted">à découvrir</div></div></div>
    <button class="btn primary mt12" data-a="track" data-v="${track}" style="width:100%">${loupeSvg(20, '#fff')} Séance ${titles[track]} · 10 min</button>
    ${doms.map(d => { const di = list.filter(it => it.domain === d); const dc = counts(state, di); return `<div class="${track === 'fraud' ? 'folder' : 'card mt12'}">
      <div class="row between"><div style="font-weight:800">${esc(d)}</div><span class="small" style="font-weight:700">${dc.recognizedAll}/${dc.total}</span></div>
      <div class="small mt4" style="opacity:.75;line-height:1.5">${di.slice(0, 6).map(it => esc(it.en)).join(' · ')}${di.length > 6 ? ' …' : ''}</div>
      <div class="mt8">${bar(100 * dc.recognizedAll / dc.total)}</div></div>`; }).join('')}
    ${track === 'fraud' ? '<p class="small muted mt16">Domaines inspirés du référentiel CFE 2026 de l\'ACFE. Définitions et exemples rédigés pour l\'application : ce ne sont pas des questions d\'examen.</p>' : ''}`;
}

function career() {
  const cg = counts(state, items, it => it.track === 'gen');
  const cpro = counts(state, items, it => it.track !== 'gen');
  const day = Math.max(1, Math.floor((Date.now() - state.created) / DAY) + 1);
  const ms = [
    { d: 30, t: 'Te présenter en 2 min sans notes', c: [['100 expressions ou mots produits', cg.produced >= 100], ['150 termes pro reconnus', cpro.recognizedAll >= 150], ['Mission « Dinner for two » terminée', !!(state.missions['dinner-in-soho'] || {}).done]] },
    { d: 60, t: "Tenir un point d'équipe de 10 min", c: [['15 phrases de réunion produites', counts(state, items, it => it.type === 'chunk' && it.track === 'pro').produced >= 15], ['300 mots reconnus', cg.recognizedAll >= 300], ['Mission « The Suspicious Invoice » terminée', !!(state.missions['suspicious-invoice'] || {}).done]] },
    { d: 90, t: 'Expliquer une anomalie comptable en 3 min', c: [['300 termes pro produits', cpro.produced >= 300], ['B1 estimé', cg.recognizedAll >= 1000]] },
    { d: 180, t: 'Réunion simulée de 15 min · entretien complet', c: [['Test externe n°1 passé', false]] },
    { d: 365, t: 'Lire des supports CFE sans traduire', c: [['Lexique fraude reconnu à 80 %', counts(state, items, it => it.track === 'fraud').recognizedAll >= .8 * items.filter(i => i.track === 'fraud').length]] },
  ];
  const cur = ms.find(m => day <= m.d) || ms[ms.length - 1];
  return `<button class="stop" data-a="back">‹ Parcours</button>
    <div class="eyebrow mt8">Career Accelerator</div><h1 class="mt4">Objectif Dubaï</h1>
    <div class="row gap8 mt8"><span class="chip on">Jour ${day}</span><span class="chip">Forensic Accountant</span></div>
    <div class="row between mt20" style="position:relative">${ms.map(m => `<div style="text-align:center;z-index:1"><div style="width:32px;height:32px;border-radius:50%;margin:0 auto;${m === cur ? 'background:var(--acc);box-shadow:0 0 0 6px rgba(232,93,42,.2)' : day > m.d ? 'background:var(--ink)' : 'background:var(--card);border:3px solid var(--line)'};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800">${day > m.d ? '✓' : ''}</div><div class="small mt4" style="font-weight:700;${m === cur ? 'color:var(--acc)' : ''}">J${m.d}</div></div>`).join('')}
      <div style="position:absolute;left:16px;right:16px;top:15px;height:3px;background:var(--line)"></div></div>
    ${ms.map(m => `<div class="folder" style="${m === cur ? '' : 'opacity:.6'}"><div class="mono">JALON J${m.d}${m === cur ? ' · EN COURS' : ''}</div><div style="font-size:17px;font-weight:800;margin-top:3px">${m.t}</div>
      ${m.c.map(([t, ok]) => `<div class="row gap10 mt8"><span style="width:22px;height:22px;border-radius:6px;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;${ok ? 'background:var(--folderInk);color:var(--folder)' : 'border:2px solid #A68B5B'}">${ok ? '✓' : ''}</span><span style="font-size:13px;font-weight:600">${t}</span></div>`).join('')}</div>`).join('')}
    <p class="small muted mt16">Critères mesurés à partir des exercices réussis. Une estimation pédagogique, pas une garantie d'employabilité.</p>`;
}

function missionsView() {
  return `<div class="eyebrow">Missions</div><h1 class="mt4">Dossiers en cours</h1><p class="mt4">Chaque mission mobilise vocabulaire, écoute et expression. Aide en français désactivable.</p>
    ${missions.map(m => { const p = missionProgress(state, m); return `<button class="folder" data-a="mission" data-v="${m.id}" style="width:100%;text-align:left;display:block">
      <div class="row between"><span class="mono">${esc(m.case)} · ${esc(m.place.toUpperCase())}</span>${p.done ? '<span class="stamp closed" style="font-size:10px">CLOSED</span>' : `<span style="font-weight:800;font-size:12px">${p.pct} %</span>`}</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px">${esc(m.title)}</div><div style="font-size:13px;line-height:1.45;margin-top:4px;opacity:.85">${esc(m.briefFr)}</div>
      <div class="prog mt12" style="background:rgba(0,0,0,.08)"><i style="width:${p.pct}%;background:var(--folderInk)"></i></div></button>`; }).join('')}
    <div class="card mt20" style="opacity:.7"><div style="font-weight:700">Bientôt</div><p class="small mt4">The Missing Funds · The Financial Interview · The Monthly Closing · The Board Presentation · simulateur d'entretien.</p></div>`;
}

function progress() {
  if (sub === 'settings') return settings();
  if (sub === 'library') return library();
  if (sub === 'errors') return errorsView();
  if (sub === 'pro') return proDash();
  const cg = counts(state, items, it => it.track === 'gen');
  const all = counts(state, items);
  const lv = estimateLevel(cg.recognizedAll);
  const wk = weeklyProduced(state, 8);
  const max = Math.max(1, ...wk);
  const rank = rankFor(state.clues);
  const totalMin = Math.round(Object.values(state.days).reduce((a, d) => a + (d.sec || 0), 0) / 60);
  const errN = Object.keys(state.errors).length;
  return `<div class="eyebrow">Progrès</div><h1 class="mt4">Ta progression</h1>
    <div class="row gap6 mt12 wrap"><button class="chip on">Général</button><button class="chip" data-a="sub" data-v="pro">Pro</button><button class="chip" data-a="sub" data-v="errors">Erreurs ${errN ? '· ' + errN : ''}</button><button class="chip" data-a="sub" data-v="library">Bibliothèque</button><button class="chip" data-a="settings">Réglages</button></div>
    <div class="rank mt12"><div class="medal">${loupeSvg(30, '#14213D')}</div><div class="grow"><div class="mono" style="font-size:10px;letter-spacing:1.2px;color:#F7B59A">RANG ACTUEL</div><div style="font-size:18px;font-weight:800">${rank.name}</div>
      <div class="prog mt8" style="background:rgba(255,255,255,.15)"><i style="width:${rank.next ? 100 * (state.clues - rank.min) / (rank.next.min - rank.min) : 100}%;background:#F3C77A"></i></div>
      <div style="font-size:11px;opacity:.75;margin-top:5px">${rank.next ? `${rank.next.min - state.clues} indices avant ${rank.next.name}` : 'Rang maximal'}</div></div></div>
    <div class="row gap10 mt12"><div class="card grow tight"><div class="stat">${all.recognizedAll}</div><div class="small muted">reconnus</div></div><div class="card grow tight"><div class="stat">${all.produced}</div><div class="small muted">produits</div></div><div class="card grow tight"><div class="stat">${totalMin}</div><div class="small muted">minutes</div></div></div>
    <div class="card mt12"><div style="font-weight:700">Éléments produits par semaine</div>
      <div class="bars">${wk.map((v, k) => `<div><span style="font-weight:700;color:var(--ink)">${v || ''}</span><i style="height:${Math.max(2, 80 * v / max)}px"></i>S-${7 - k}</div>`).join('')}</div></div>
    <div class="card mt12"><div style="font-weight:700">Vocabulaire général · ${cg.total} éléments</div>
      <div class="stack"><span style="width:${100 * cg.produced / cg.total}%;background:var(--ink)"></span><span style="width:${100 * (cg.recognized + cg.known) / cg.total}%;background:#5B6B8C"></span><span style="width:${100 * cg.seen / cg.total}%;background:#C9D3E8"></span></div>
      <div class="row gap12 mt8 small wrap"><span>■ produits ${cg.produced}</span><span style="color:#5B6B8C">■ reconnus ${cg.recognized + cg.known}</span><span style="color:#8a9ab8">■ vus ${cg.seen}</span></div></div>
    <div class="rank mt12" style="display:block"><div class="mono" style="font-size:10px;color:#F7B59A;letter-spacing:1px">NIVEAU ESTIMÉ</div>
      <div class="row gap6 mt8 wrap">${['A1', 'A2', 'B1', 'B2', 'C1'].map(l => `<span class="chip" style="${l === lv.level ? 'background:#E85D2A;color:#fff' : 'background:rgba(255,255,255,.1);color:#bbb'}">${l}${l === lv.level && lv.next ? ' · ' + lv.pct + ' % vers ' + lv.next : ''}</span>`).join('')}</div>
      <div style="font-size:11px;opacity:.6;margin-top:8px">Estimation pédagogique fondée sur le vocabulaire reconnu, pas une certification CECRL. Le contenu V1 ne suffit pas encore à dépasser A2+.</div></div>`;
}

function proDash() {
  const skill = (label, f) => { const c = counts(state, items, f); return { label, v: Math.round(100 * (c.produced + .5 * (c.recognized + c.known)) / Math.max(1, c.total)), n: c.produced + c.recognized }; };
  const rows = [
    skill('Accounting & Reporting', it => it.domain === 'Financial reporting'),
    skill('Audit English', it => it.domain === 'Audit'),
    skill('Corporate Finance', it => it.domain === 'Corporate finance'),
    skill('Fraud Vocabulary (CFE)', it => it.track === 'fraud' && it.domain === 'Fraud schemes'),
    skill('Investigation English', it => it.domain === 'Investigation'),
    skill('Compliance', it => it.domain === 'Compliance'),
    skill('Professional Speaking', it => it.type === 'chunk' && it.track === 'pro'),
  ];
  const cpro = counts(state, items, it => it.track !== 'gen');
  const done = missions.filter(m => (state.missions[m.id] || {}).done).length;
  return `<button class="stop" data-a="back">‹ Progrès</button><div class="eyebrow mt8">Progrès · Professional English</div><h1 class="mt4">Employabilité internationale</h1>
    <div class="card mt12 row gap12"><div class="grow"><div class="stat">${cpro.produced}</div><div class="small muted">termes pro produits</div></div><div style="width:1px;align-self:stretch;background:var(--line)"></div><div class="grow"><div class="stat">${done}<span class="muted" style="font-size:16px">/${missions.length}</span></div><div class="small muted">missions</div></div></div>
    <div class="card mt12">${rows.map(r => `<div style="margin:9px 0"><div class="row between small" style="font-weight:600"><span>${r.label}</span><span class="muted">${r.n} éléments · <b style="color:var(--ink)">${r.v} %</b></span></div><div class="prog mt4 ${r.v < 40 ? 'acc' : ''}" style="height:7px"><i style="width:${r.v}%"></i></div></div>`).join('')}</div>
    <p class="small muted mt12" style="text-align:center">Calculé sur les exercices réussis. Estimation pédagogique, pas une certification.</p>`;
}

function errorsView() {
  const list = Object.entries(state.errors).map(([id, e]) => ({ it: byId.get(id), e })).filter(x => x.it).sort((a, b) => b.e.n - a.e.n);
  return `<button class="stop" data-a="back">‹ Progrès</button><div class="eyebrow mt8">Progrès · Erreurs</div><h1 class="mt4">Pièces à conviction</h1>
    <p class="mt4">Tes erreurs sont des indices : elles montrent où creuser.</p>
    ${list.length ? `<button class="btn accent mt12" data-a="errors" style="width:100%">${loupeSvg(20, '#fff')} Corriger en 5 min</button>` : '<div class="card mt12"><p>Aucune erreur enregistrée pour le moment.</p></div>'}
    ${list.slice(0, 40).map(({ it, e }, k) => `<div class="card mt8" style="${k === 0 ? 'border:2px solid var(--acc)' : ''}"><div class="row between"><div><div style="font-weight:700">${esc(it.en)}</div><div class="small muted">${esc(it.fr)}</div></div>
      <div style="width:36px;height:36px;border-radius:50%;background:${k === 0 ? 'var(--acc)' : 'var(--chip)'};color:${k === 0 ? '#fff' : 'var(--ink)'};display:flex;align-items:center;justify-content:center;font-weight:800">${e.n}</div></div>
      ${it.note ? `<div class="small mt8" style="background:var(--chip);border-radius:10px;padding:8px 10px;line-height:1.4">${esc(it.note)}</div>` : ''}</div>`).join('')}`;
}

/** Drop the offline copy and download the latest version. Progress (localStorage) is untouched. */
async function forceUpdate() {
  alertToast('Mise à jour en cours…');
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch (e) { /* reload anyway */ }
  location.replace(location.pathname + '?v=' + Date.now() + '#today');
}

function libraryList() {
  const q = libQuery.trim().toLowerCase();
  const f = { seen: it => isSeen(it.id), all: () => true, verb: isVerb, word: it => it.type === 'word', chunk: it => it.type === 'chunk', pro: it => it.track === 'pro', fraud: it => it.track === 'fraud', fa: it => /faux ami/i.test(it.note || '') }[libFilter];
  const list = items.filter(f).filter(it => !q || it.en.toLowerCase().includes(q) || it.fr.toLowerCase().includes(q));
  return libFilter === 'seen' ? list.sort((x, y) => lastSeen(y.id) - lastSeen(x.id)) : list;
}

function library() {
  const list = libraryList();
  const seenN = list.filter(it => isSeen(it.id)).length;
  const bars2 = it => { const r = state.cards[it.id + ':r'], p = state.cards[it.id + ':p']; const rv = state.known[it.id] ? 100 : r ? Math.min(100, r.s * 5) : 0; const pv = p ? Math.min(100, p.s * 5) : 0; return `<div class="row gap8 mt8"><span class="small muted" style="width:12px">R</span><div class="grow">${bar(rv)}</div><span class="small muted" style="width:12px">P</span><div class="grow">${bar(pv, 'acc')}</div></div>`; };
  return `<button class="stop" data-a="back">‹ Progrès</button><div class="eyebrow mt8">Progrès · Bibliothèque</div><h1 class="mt4">Le fichier</h1>
    <div class="search mt12">${loupeSvg(20)}<input id="libSearch" placeholder="Chercher en anglais ou en français" value="${esc(libQuery)}" autocomplete="off"><span class="small muted">${list.length}</span></div>
    <div class="row gap6 mt8 wrap">${[['all', 'Tout'], ['seen', 'Déjà vus'], ['word', 'Mots'], ['chunk', 'Expressions'], ['verb', 'Verbes'], ['pro', 'Pro'], ['fraud', 'Fraude'], ['fa', 'Faux amis']].map(([k, l]) => `<button class="chip ${libFilter === k ? 'on' : ''}" data-a="lib" data-v="${k}">${l}</button>`).join('')}</div>
    ${seenN ? `<button class="btn accent mt12" data-a="freelist" style="width:100%">↺ Revoir ces mots · ${Math.min(seenN, 30)} déjà vus</button>` : ''}
    ${list.slice(0, 80).map(it => `<div class="card mt8 tight"><div class="row between gap8"><div><span style="font-weight:700;font-size:16px">${esc(it.en)}${isVerb(it) ? ` · ${esc(it.past)} · ${esc(it.pp)}` : ''}</span> <span class="small muted">${esc(it.pos || '')}</span></div><button data-a="say" data-v="${esc(sayText(it))}">🔊</button></div>
      <div class="small" style="color:var(--ink2)">${esc(it.fr)}${it.ipa ? ` · <span class="mono">/${esc(it.ipa)}/</span>` : ''}</div>${bars2(it)}</div>`).join('')}
    ${list.length > 80 ? `<p class="small muted mt12">${list.length - 80} autres résultats : affine ta recherche.</p>` : ''}
    <p class="small muted mt12">R = reconnaissance, P = production. Sources : sélection Fieldwork, fréquences wordfreq (Zipf).</p>`;
}

function settings() {
  const s = state.settings;
  const voices = englishVoices();
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
  const last = state.lastBackup ? new Date(state.lastBackup).toLocaleDateString('fr-FR') : 'jamais';
  return `<button class="stop" data-a="back">‹ Progrès</button>
    <div class="row gap12 mt8"><div class="avatar" style="width:60px;height:60px;font-size:20px">OB</div><div><div style="font-size:21px;font-weight:800">OBA</div><div class="small muted">${rankFor(state.clues).name} · depuis le ${new Date(state.created).toLocaleDateString('fr-FR')}</div></div></div>
    <h3>APPRENTISSAGE</h3><div class="card" style="padding:0 14px">
      <div class="setting"><span>Rétention visée</span><select data-set="retention">${[0.85, 0.9, 0.93, 0.95].map(v => opt(v, Math.round(v * 100) + ' %', s.retention)).join('')}</select></div>
      <div class="setting"><span>Nouveautés max / jour</span><select data-set="newPerDay">${[4, 6, 8, 10, 12, 15].map(v => opt(v, v, s.newPerDay)).join('')}</select></div>
      <div class="setting"><span>Part Pro / Général</span><select data-set="proShare">${[0.2, 0.3, 0.35, 0.4, 0.5].map(v => opt(v, Math.round(v * 100) + ' / ' + Math.round(100 - v * 100), s.proShare)).join('')}</select></div>
      <div class="setting"><span>Refaire le test de positionnement</span><button class="chip" data-a="placement">Lancer</button></div></div>
    <h3>AUDIO ET AFFICHAGE</h3><div class="card" style="padding:0 14px">
      <div class="setting"><span>Voix anglaise</span><select data-set="voice">${opt('', 'Automatique (UK)', s.voice)}${voices.map(v => opt(v.name, `${v.name} · ${v.lang}`, s.voice)).join('')}</select></div>
      <div class="setting"><span>Vitesse</span><select data-set="rate">${[0.8, 0.9, 1, 1.1].map(v => opt(v, v + '×', s.rate)).join('')}</select></div>
      <div class="setting"><span>Thème</span><select data-set="theme">${opt('auto', 'Automatique', s.theme)}${opt('light', 'Clair', s.theme)}${opt('dark', 'Sombre', s.theme)}</select></div></div>
    <p class="small muted mt8">Astuce iPhone : pour une meilleure voix, télécharge une voix anglaise « Améliorée » dans Réglages › Accessibilité › Contenu énoncé › Voix.</p>
    <h3>DONNÉES</h3><div class="card" style="padding:0 14px">
      <div class="setting"><span>Sauvegarde automatique</span><span class="muted small">sur ce téléphone, à chaque réponse</span></div>
      <div class="setting"><span>Dernier export</span><span class="muted small">${last}</span></div>
      <div class="setting"><span>Exporter ma progression</span><button class="chip on" data-a="export">Exporter</button></div>
      <div class="setting"><span>Restaurer une sauvegarde</span><button class="chip" data-a="import">Importer</button></div>
      <div class="setting"><span>Version de l'app · ${APP_VERSION}</span><button class="chip" data-a="update">Mettre à jour</button></div>
      <div class="setting"><span style="color:var(--acc)">Tout effacer</span><button class="chip" data-a="reset">Effacer</button></div></div>
    <input type="file" id="importFile" accept="application/json,.json" hidden>
    <h3>SOURCES ET LICENCES</h3><p class="small">Sélection du vocabulaire et exemples rédigés pour Fieldwork (statut « brouillon », à relire). Fréquences : <b>wordfreq</b> (R. Speer, données CC BY-SA 4.0, incluant SUBTLEX). Domaines fraude inspirés du plan de l'examen CFE 2026 de l'ACFE ; aucun contenu officiel reproduit. Algorithme de répétition : FSRS (open source).</p>
    <p class="small muted mt12">Fieldwork ${APP_VERSION} · ${items.length} éléments · ${missions.length} missions</p>`;
}

async function doExport() {
  const blob = exportBlob(state);
  const name = `fieldwork-sauvegarde-${dayKey()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Sauvegarde Fieldwork' }); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
    state.lastBackup = Date.now(); save(); render();
  } catch (e) { if (e.name !== 'AbortError') alertToast('Export impossible : ' + e.message); }
}

document.addEventListener('change', async e => {
  if (e.target.id !== 'importFile' || !e.target.files[0]) return;
  try {
    const st = parseImport(await e.target.files[0].text());
    if (!confirm('Remplacer ta progression actuelle par cette sauvegarde ?')) return;
    state = { ...load(), ...st }; save(); alertToast('Sauvegarde restaurée'); render();
  } catch (err) { alertToast(err.message); }
});

/* ---------- Placement test ---------- */
function placement() {
  const gen = items.filter(it => it.track === 'gen' && it.type === 'word').sort((a, b) => b.zipf - a.zipf);
  const bands = [gen.slice(0, 60), gen.slice(60, 130), gen.slice(130)];
  const sample = bands.flatMap(b => [...b].sort(() => Math.random() - .5).slice(0, 8));
  const answers = {};
  let k = 0;
  const el = document.createElement('div');
  el.className = 'session'; el.innerHTML = '<div class="session-inner"></div>';
  document.body.appendChild(el);
  const inner = el.querySelector('.session-inner');
  const finish = () => {
    const known = [];
    bands.forEach((b, bi) => {
      const s = sample.slice(bi * 8, bi * 8 + 8);
      const rate = s.filter(it => answers[it.id]).length / s.length;
      if (rate >= 0.85) known.push(...b.map(it => it.id));
      else known.push(...s.filter(it => answers[it.id]).map(it => it.id));
    });
    markKnown(state, known);
    state.placementDone = true; save();
    inner.innerHTML = `<div class="done-screen"><div style="font-size:54px">🔍</div><h1 class="mt12">Dossier ouvert</h1>
      <p class="mt8">${known.length} mots marqués comme déjà connus : ils ne te feront pas perdre de temps. Le moteur les revérifiera de temps en temps.</p>
      <button class="btn primary mt20" data-go style="width:100%">Commencer</button></div>`;
    inner.querySelector('[data-go]').onclick = () => { el.remove(); render(); };
  };
  const intro = () => {
    inner.innerHTML = `<div style="margin:auto 0"><div class="eyebrow">Bienvenue, enquêteur</div><h1 class="mt8">Test de positionnement</h1>
      <p class="mt12">24 mots, 2 minutes. Réponds honnêtement : « Je connais » seulement si tu peux donner le sens sans hésiter. Une vérification suit certains mots.</p>
      <button class="btn accent mt20" data-go style="width:100%">Commencer le test</button>
      <button class="btn ghost mt8" data-skip style="width:100%">Passer, je débute</button></div>`;
    inner.querySelector('[data-go]').onclick = q;
    inner.querySelector('[data-skip]').onclick = () => { state.placementDone = true; save(); el.remove(); render(); };
  };
  const q = () => {
    if (k >= sample.length) return finish();
    const it = sample[k];
    inner.innerHTML = `<div class="row gap12"><div class="grow prog"><i style="width:${100 * k / sample.length}%"></i></div><span class="mono small muted">${k + 1}/${sample.length}</span></div>
      <div style="text-align:center;margin:auto 0"><div style="font-size:40px;font-weight:800">${esc(it.en)}</div><div class="mono muted mt8">/${esc(it.ipa)}/</div></div>
      <div class="row gap10"><button class="btn ghost grow" data-n>Je ne sais pas</button><button class="btn primary grow" data-y>Je connais</button></div>`;
    inner.querySelector('[data-n]').onclick = () => { answers[it.id] = false; k++; q(); };
    inner.querySelector('[data-y]').onclick = () => {
      if (k % 3 !== 0) { answers[it.id] = true; k++; return q(); }
      const opts = [it.fr, ...items.filter(x => x.type === 'word' && x.id !== it.id).sort(() => Math.random() - .5).slice(0, 2).map(x => x.fr)].sort(() => Math.random() - .5);
      inner.innerHTML = `<div class="eyebrow">Vérification</div><h2 class="mt8">« ${esc(it.en)} » signifie…</h2>${opts.map(o => `<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join('')}`;
      inner.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { answers[it.id] = b.dataset.o === it.fr; k++; q(); });
    };
  };
  intro();
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update().catch(() => {});
    // iOS keeps home-screen apps alive in the background: check for a new version each time the app comes back
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || pendingReload) return;
    pendingReload = true;
    // never cut a lesson short: reload once the session overlay is closed
    if (!document.querySelector('.session')) location.reload();
  });
}
boot();
