// Session runner: full-screen overlay that plays a queue of exercises.
import { answer, dayKey, isVerb, sayText } from './engine.js';
import { previewLabels, newCard } from './fsrs.js';
import { speak, stop as stopSpeech, wait, speakFr } from './speech.js';
import { lw, esc, hideCallout } from './loupe.js';

const shuffle = a => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const norm = s => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();

export function popClue(text = '+1 indice') {
  const p = document.createElement('div');
  p.className = 'pop'; p.textContent = text;
  document.body.appendChild(p);
  setTimeout(() => p.remove(), 1500);
}

function overlay(cls = '') {
  const el = document.createElement('div');
  el.className = 'session ' + cls;
  el.innerHTML = '<div class="session-inner"></div>';
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  return { el, inner: el.querySelector('.session-inner'), close() { stopSpeech(); hideCallout(); el.remove(); document.body.style.overflow = ''; } };
}

function header(i, n, label, canBack) {
  const pct = n ? Math.round(100 * i / n) : 0;
  return `<div class="row gap12"><button class="stop" data-act="quit" aria-label="Quitter">✕</button>${canBack ? '<button class="stop" data-act="prev" aria-label="Carte précédente" style="font-size:26px">‹</button>' : ''}
    <div class="grow prog"><i style="width:${pct}%"></i></div><span class="mono small muted">${label || `${Math.min(i + 1, n)}/${n}`}</span></div>`;
}

function distractors(items, it, field, n = 3) {
  const pool = items.filter(x => x.id !== it.id && x[field] && x.type === it.type && x[field] !== it[field]);
  return shuffle(pool).slice(0, n).map(x => x[field]);
}

/**
 * ctx: { state, items, byId, save, settings, onTask(kind) }
 * opts: { queue, mode: 'standard'|'night'|'transport'|'errors', title, task, practice }
 * practice: free review outside the schedule. Only "forgotten" answers reach FSRS,
 * so studying again never pushes words further away by accident.
 */
export function runSession(ctx, opts) {
  const queue = opts.queue.map(e => ({ ...e, fromErrors: opts.mode === 'errors' }));
  const night = opts.mode === 'night';
  const ov = overlay(night ? 'night' : '');
  const started = Date.now();
  let i = 0, ok = 0, total = 0;
  const requeued = new Set();
  const rate = (night ? 0.8 : 1) * (ctx.state.settings.rate || 1);
  const practice = !!opts.practice;
  let pos = 0; // index of the card on screen (can be behind i when looking back)
  const hdr = (k = i, label) => header(k, queue.length, label, k > 0);
  ov.inner.addEventListener('click', e => { if (e.target.closest('[data-act=prev]') && pos > 0) { e.stopPropagation(); peek(pos - 1); } });

  const finish = (quit) => {
    const sec = Math.round((Date.now() - started) / 1000);
    const dk = dayKey();
    const ds = ctx.state.days[dk] || (ctx.state.days[dk] = { n: 0, ok: 0, sec: 0 });
    ds.sec += sec;
    let ticked = false;
    if (!quit && total > 0 && opts.task) ticked = ctx.onTask(opts.task);
    ctx.save();
    if (quit && total === 0) { ov.close(); ctx.onDone && ctx.onDone(); return; }
    ov.inner.innerHTML = `<div class="done-screen">
      ${night ? '<div style="font-size:54px;color:#F0A35E">☾</div>' : '<div style="font-size:54px">🔍</div>'}
      <h1 class="mt12">${night ? 'Bonne nuit' : quit ? 'Séance interrompue' : practice ? 'Révision libre terminée' : 'Séance terminée'}</h1>
      <p class="mt8">${total} réponses · ${ok} réussies · ${Math.max(1, Math.round(sec / 60))} min</p>
      ${practice ? '<p class="small mt8">Ton calendrier de révisions n\'a pas bougé, sauf pour les mots oubliés : ils reviendront plus tôt.</p>' : ''}
      ${ticked ? '<p class="mt8" style="color:var(--ok);font-weight:700">Tâche du planning pointée · +1 indice</p>' : ''}
      <p class="small muted mt8">Progression enregistrée sur ton téléphone.</p>
      <button class="btn primary mt20" data-act="close" style="width:100%">Retour</button></div>`;
    if (ticked) popClue();
    ov.inner.querySelector('[data-act=close]').onclick = () => { ov.close(); ctx.onDone && ctx.onDone(); };
  };

  const record = (ex, g) => {
    if (!practice || g === 1) answer(ctx.state, ex, g);
    total++; if (g >= 3) ok++;
    if (g === 1 && !requeued.has(ex.id + ex.dir)) { requeued.add(ex.id + ex.dir); queue.splice(Math.min(queue.length, i + 4), 0, { ...ex, kind: ex.kind === 'learn' ? 'flash' : ex.kind }); }
    ctx.save();
  };

  const next = () => { i++; show(); };

  function show() {
    stopSpeech(); hideCallout();
    if (i >= queue.length) return finish(false);
    pos = i;
    const ex = queue[i];
    const it = ctx.byId.get(ex.id);
    if (!it) return next();
    const render = { learn, flash, listen, build, mcq, calm }[ex.kind] || flash;
    render(ex, it);
    ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
  }

  /** Read-only look at an earlier card: nothing is graded again. */
  function peek(k) {
    stopSpeech(); hideCallout();
    pos = k;
    const ex = queue[k], it = ctx.byId.get(ex.id);
    if (!it) return show();
    const later = queue.slice(i + 1).some(e => e.id === it.id);
    ov.inner.innerHTML = hdr(k, `retour ${k + 1}/${queue.length}`) + `<div class="eyebrow mt16">Carte précédente · relis-la tranquillement</div>` + tags(it) + cardFace(it, true, 'r') +
      `<div style="margin-top:auto;padding-top:16px">
        <button class="btn ghost" data-act="again" style="width:100%" ${later ? 'disabled' : ''}>${later ? '✓ Elle reviendra dans cette séance' : '↺ La revoir avant la fin de la séance'}</button>
        <button class="btn primary mt8" data-act="resume" style="width:100%">Reprendre là où j'en étais ›</button></div>`;
    bindSay(it);
    speak(sayText(it), { rate });
    ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
    ov.inner.querySelector('[data-act=resume]').onclick = () => show();
    const again = ov.inner.querySelector('[data-act=again]');
    again.onclick = () => {
      queue.splice(Math.min(queue.length, i + 3), 0, { kind: 'flash', id: it.id, dir: 'r', fromErrors: ex.fromErrors });
      again.disabled = true; again.textContent = '✓ Elle reviendra dans cette séance';
    };
  }

  function noteBox(it) {
    if (!it.note) return '';
    const isWarn = /faux ami|erreur|incorrect|pas /i.test(it.note);
    return `<div class="warnbox" style="${isWarn ? '' : 'background:var(--chip);color:var(--ink2)'}">${isWarn ? '<b>⚠ Attention</b><br>' : ''}${esc(it.note)}</div>`;
  }

  function tags(it) {
    const t = it.track === 'gen' ? 'General English' : it.track === 'pro' ? 'Professional' : 'Fraud vocabulary';
    return `<div class="row gap8 wrap mt16"><span class="chip">${t}</span>${it.domain && it.track !== 'gen' ? `<span class="chip">${esc(it.domain)}</span>` : ''}${it.zipf ? `<span class="chip">Zipf ${it.zipf}</span>` : ''}${it.level ? `<span class="chip">${it.level}</span>` : ''}</div>`;
  }

  function verbFace(it, reveal, dir) {
    const cell = (label, v, hid) => `<div class="vf"><div class="small muted">${label}</div><div class="vv">${hid ? '?' : esc(v)}</div></div>`;
    const front = dir === 'p'
      ? `<div class="row between"><div class="eyebrow">Verbe irrégulier · donne les 3 formes</div></div><div class="word mt8" style="font-size:28px">${esc(it.fr)}</div>`
      : `<div class="row between"><div class="eyebrow">Verbe irrégulier</div><button class="speak" data-act="say" aria-label="Écouter">🔊</button></div>
         <div class="word mt8">${esc(it.en)}</div><div class="small muted mt4">Prétérit ? Participe passé ?</div>`;
    const forms = `<div class="vforms mt12">${cell('Base', it.en, dir === 'p' && !reveal)}${cell('Prétérit', it.past, !reveal)}${cell('Participe', it.pp, !reveal)}</div>`;
    const extra = reveal ? `<div class="sep"></div><div class="row between"><div class="tr">${esc(it.fr)}</div>${dir === 'p' ? '<button class="speak" data-act="say">🔊</button>' : ''}</div>${noteBox(it)}
      ${it.ex ? `<div class="ex">“${lw(it.ex)}”</div>${it.exFr ? `<div class="exfr">${esc(it.exFr)}</div>` : ''}` : ''}` : '';
    return `<div class="card flash">${front}${forms}${extra}</div>`;
  }

  function cardFace(it, reveal, dir) {
    if (isVerb(it)) return verbFace(it, reveal, dir);
    const front = dir === 'p'
      ? `<div class="eyebrow">Comment dit-on…</div><div class="word mt8" style="font-size:28px">${esc(it.fr)}</div>`
      : `<div class="row between"><div class="eyebrow">${esc(it.pos || '')}</div><button class="speak" data-act="say" aria-label="Écouter">🔊</button></div>
         <div class="word mt8">${esc(it.en)}</div>${it.ipa ? `<div class="ipa mono">/${esc(it.ipa)}/</div>` : ''}`;
    const back = dir === 'p'
      ? `<div class="sep"></div><div class="row between"><div class="tr">${esc(it.en)}</div><button class="speak" data-act="say">🔊</button></div>${it.ipa ? `<div class="ipa mono">/${esc(it.ipa)}/</div>` : ''}`
      : `<div class="sep"></div><div class="tr">${esc(it.fr)}</div>`;
    const extra = `${it.def ? `<div class="ex" style="font-size:14px"><b>Simple English:</b> ${lw(it.def)}</div>` : ''}${noteBox(it)}
      ${it.ex && it.ex !== it.en ? `<div class="ex">“${lw(it.ex)}”</div>${it.exFr ? `<div class="exfr">${esc(it.exFr)}</div>` : ''}` : ''}`;
    return `<div class="card flash">${front}${reveal ? back + extra : ''}</div>`;
  }

  function bindSay(it, text) {
    ov.inner.querySelectorAll('[data-act=say]').forEach(b => b.onclick = () => speak(text || sayText(it), { rate }));
  }

  function learn(ex, it) {
    ov.inner.innerHTML = hdr() + `<div class="eyebrow mt16" style="color:var(--ok)">Nouveau · à découvrir</div>` + tags(it) + cardFace(it, true, 'r') +
      `<p class="small muted mt12" style="text-align:center">🔍 Appui long sur un mot anglais pour l'examiner</p>
       <div style="margin-top:auto;padding-top:16px"><button class="btn primary" data-act="ok" style="width:100%">Compris, je le note</button></div>`;
    bindSay(it);
    speak(sayText(it), { rate });
    ov.inner.querySelector('[data-act=ok]').onclick = () => { record(ex, 3); next(); };
  }

  function flash(ex, it) {
    const dir = ex.dir;
    const card = ctx.state.cards[ex.id + ':' + dir] || newCard();
    const labels = practice ? ['revient vite', '', '', ''] : previewLabels(card, Date.now(), ctx.state.settings.retention);
    const draw = (reveal) => {
      ov.inner.innerHTML = hdr() + tags(it) + cardFace(it, reveal, dir) +
        (reveal
          ? `<div class="grades">${['Oublié', 'Difficile', 'Bon', 'Facile'].map((l, k) => `<button class="g${k + 1}" data-g="${k + 1}">${l}<small>${labels[k]}</small></button>`).join('')}</div>`
          : `<p class="small muted mt16" style="text-align:center">${isVerb(it) ? 'Dis les 3 formes à voix haute, puis retourne la carte.' : dir === 'p' ? 'Dis-le à voix haute, puis retourne la carte.' : 'Retrouve le sens avant de retourner la carte.'}</p>
             <div style="margin-top:auto;padding-top:16px"><button class="btn primary" data-act="flip" style="width:100%">Voir la réponse</button></div>`);
      bindSay(it, isVerb(it) && !reveal ? it.en : undefined);
      if (!reveal) ov.inner.querySelector('[data-act=flip]').onclick = () => { draw(true); if (dir === 'p' || isVerb(it)) speak(sayText(it), { rate }); };
      else ov.inner.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { record(ex, +b.dataset.g); next(); });
      ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
    };
    draw(false);
    if (dir === 'r') speak(isVerb(it) ? it.en : sayText(it), { rate });
  }

  function choice(ex, it, { title, prompt, options, correct, big, onShow }) {
    ov.inner.innerHTML = hdr() + `<div class="eyebrow mt16">${title}</div>${prompt}
      <div class="${big ? 'optgrid' : ''}" style="${big ? '' : 'margin-top:14px'}">${options.map((o, k) => `<button class="opt ${big ? 'big' : ''}" data-k="${k}">${esc(o)}</button>`).join('')}</div>
      <div data-fb></div>`;
    onShow && onShow();
    ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
    ov.inner.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      const good = options[+b.dataset.k] === correct;
      ov.inner.querySelectorAll('[data-k]').forEach(x => { x.disabled = true; if (options[+x.dataset.k] === correct) x.classList.add('right'); });
      if (!good) b.classList.add('wrong');
      record(ex, good ? 3 : 1);
      const fb = ov.inner.querySelector('[data-fb]');
      fb.innerHTML = `<div class="feedback ${good ? 'ok' : 'ko'}"><b>${good ? 'Bien vu !' : 'Pas tout à fait.'}</b> ${esc(it.en)} = ${esc(it.fr)}${it.ex && it.ex !== it.en ? `<br><span style="opacity:.85">“${esc(it.ex)}”</span>` : ''}</div>
        <button class="btn ${good ? 'okb' : 'primary'} mt12" data-act="next" style="width:100%">Continuer</button>`;
      fb.querySelector('[data-act=next]').onclick = next;
      if (good) speak(sayText(it), { rate });
    });
  }

  function listen(ex, it) {
    const useSentence = it.ex && it.exFr && it.ex !== it.en;
    const audio = useSentence ? it.ex : it.en;
    const correct = useSentence ? it.exFr : it.fr;
    const options = shuffle([correct, ...distractors(ctx.items, it, useSentence ? 'exFr' : 'fr', 2)]);
    const bars = Array.from({ length: 34 }, (_, k) => `<span style="height:${8 + Math.abs(Math.sin(k * .7)) * 36}px"></span>`).join('');
    choice(ex, it, {
      title: 'Écoute · compréhension', options, correct,
      prompt: `<h2 class="mt4">Qu'as-tu entendu ?</h2><div class="card mt12" style="text-align:center"><div class="wave" data-wave>${bars}</div>
        <div class="row gap12" style="justify-content:center;margin-top:12px"><button class="chip" data-slow>🐢 0,7×</button><button class="speak" data-play style="width:58px;height:58px">▶</button><button class="chip" data-norm>1×</button></div></div>`,
      onShow: () => {
        const w = ov.inner.querySelector('[data-wave]');
        const play = async r => { w.classList.add('playing'); await speak(audio, { rate: r }); w.classList.remove('playing'); };
        ov.inner.querySelector('[data-play]').onclick = () => play(rate);
        ov.inner.querySelector('[data-slow]').onclick = () => play(0.7);
        ov.inner.querySelector('[data-norm]').onclick = () => play(1);
        play(rate);
      },
    });
  }

  function mcq(ex, it) {
    const prod = ex.dir === 'p';
    const correct = prod ? it.en : it.fr;
    const options = shuffle([correct, ...distractors(ctx.items, it, prod ? 'en' : 'fr', 3)]);
    choice(ex, it, {
      title: prod ? 'Comment dit-on' : 'Que signifie', options, correct, big: true,
      prompt: `<div style="text-align:center;margin:26px 0 22px"><div style="font-size:${prod ? 26 : 40}px;font-weight:800;line-height:1.15">${esc(prod ? it.fr : it.en)}</div>
        ${prod ? '' : '<button class="speak mt12" data-act="say" style="margin:12px auto 0">🔊</button>'}</div>`,
      onShow: () => { bindSay(it); if (!prod) speak(sayText(it), { rate }); },
    });
  }

  function build(ex, it) {
    const target = it.ex;
    const words = target.split(/\s+/).filter(Boolean);
    const tiles = shuffle(words.map((w, k) => ({ w, k })));
    const picked = [];
    const draw = (result) => {
      ov.inner.innerHTML = hdr() + `<div class="eyebrow mt16">Construis la phrase</div>
        <div style="font-size:19px;font-weight:700;line-height:1.35;margin-top:6px">« ${esc(it.exFr || it.fr)} »</div>
        <div class="answer-zone tiles">${picked.map(p => `<button class="tile" data-un="${p.k}">${esc(p.w)}</button>`).join('')}</div>
        <div class="tiles mt16">${tiles.map(t => `<button class="tile ${picked.some(p => p.k === t.k) ? 'used' : ''}" data-k="${t.k}">${esc(t.w)}</button>`).join('')}</div>
        ${result ? `<div class="feedback ${result.ok ? 'ok' : 'ko'}"><b>${result.ok ? 'Exact !' : 'Presque.'}</b> ${result.ok ? '' : 'La bonne phrase : '}“${esc(target)}”</div>` : ''}
        <div style="margin-top:auto;padding-top:16px">${result ? '<button class="btn primary" data-act="next" style="width:100%">Continuer</button>' : `<button class="btn primary" data-act="check" style="width:100%" ${picked.length ? '' : 'disabled'}>Vérifier</button>`}</div>`;
      ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
      if (result) { ov.inner.querySelector('[data-act=next]').onclick = next; return; }
      ov.inner.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const t = tiles.find(x => x.k === +b.dataset.k); if (!picked.includes(t)) { picked.push(t); draw(); } });
      ov.inner.querySelectorAll('[data-un]').forEach(b => b.onclick = () => { const idx = picked.findIndex(x => x.k === +b.dataset.un); picked.splice(idx, 1); draw(); });
      ov.inner.querySelector('[data-act=check]').onclick = () => {
        const good = norm(picked.map(p => p.w).join(' ')) === norm(target);
        record(ex, good ? 3 : 1);
        speak(target, { rate });
        draw({ ok: good });
      };
    };
    draw();
  }

  function calm(ex, it) {
    const sentence = it.ex && it.ex !== it.en ? it.ex : it.en;
    ov.inner.innerHTML = `<div class="row between" style="color:#6F7890"><button data-act="quit" style="font-size:14px">Terminer</button><span class="mono small">${i + 1} / ${queue.length}</span></div>
      <div style="text-align:center;margin-top:36px;font-size:46px;color:#F0A35E;opacity:.85">☾</div>
      <div style="text-align:center;font-size:12px;letter-spacing:1.5px;color:#6F7890;margin-top:6px">RÉVISION DU SOIR</div>
      <div class="calm-text" style="margin-top:44px">“${esc(sentence).replace(new RegExp(`(${it.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i'), '<b>$1</b>')}”</div>
      <div style="text-align:center;color:#7D869C;margin-top:18px;font-size:15px;line-height:1.5" data-tr hidden>${esc(it.exFr || it.fr)}</div>
      <div class="row gap12" style="margin-top:auto;padding-top:20px">
        <button class="btn grow" data-g="2" style="background:#16203A;color:#A9B1C4">Encore fragile</button>
        <button class="btn grow" data-g="3" style="background:rgba(240,163,94,.14);color:#F0A35E">Je le sais</button></div>`;
    ov.inner.querySelector('[data-act=quit]').onclick = () => finish(true);
    (async () => { await wait(400); await speak(sentence, { rate: 0.8 }); const t = ov.inner.querySelector('[data-tr]'); if (t) t.hidden = false; })();
    ov.inner.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { record(ex, +b.dataset.g); next(); });
  }

  show();
}

/** Hands-free: French cue, pause to answer aloud, English answer, example. No screen interaction needed. */
export function runHandsFree(ctx, list, task) {
  const ov = overlay('night');
  let stopped = false, n = 0;
  ov.inner.innerHTML = `<div class="row between" style="color:#6F7890"><span class="mono small">MAINS LIBRES</span><span class="mono small" data-n></span></div>
    <div style="text-align:center;margin-top:60px;font-size:54px">🎧</div>
    <div class="calm-text" style="margin-top:30px" data-fr>Prépare-toi…</div>
    <div style="text-align:center;color:#F0A35E;margin-top:18px;font-size:22px;min-height:60px" data-en></div>
    <p class="small" style="text-align:center;color:#6F7890;margin-top:16px">Réponds à voix haute pendant la pause. Garde l'écran allumé : iOS peut couper le son des web apps écran verrouillé.</p>
    <button class="btn mt20" data-act="stop" style="margin-top:auto;background:#16203A;color:#E9DCC7;min-height:80px;font-size:20px">■ Arrêter</button>`;
  const $ = s => ov.inner.querySelector(s);
  $('[data-act=stop]').onclick = () => { stopped = true; stopSpeech(); if (n >= 5 && task) ctx.onTask(task); ctx.save(); ov.close(); ctx.onDone && ctx.onDone(); };
  (async () => {
    let wl = null;
    try { wl = await navigator.wakeLock?.request('screen'); } catch (e) { /* not available */ }
    for (const it of list) {
      if (stopped) break;
      n++; $('[data-n]').textContent = `${n} / ${list.length}`;
      $('[data-fr]').textContent = it.fr; $('[data-en]').textContent = '';
      await speakFr(it.fr, 0.95); if (stopped) break;
      await wait(3500); if (stopped) break;
      $('[data-en]').textContent = it.en;
      await speak(it.en, { rate: 0.9 }); await wait(700);
      if (it.ex && it.ex !== it.en && !stopped) { await speak(it.ex, { rate: 0.9 }); }
      await wait(1500);
    }
    try { wl && wl.release(); } catch (e) { /* ignore */ }
    if (!stopped) { $('[data-fr]').textContent = 'Séance terminée'; if (task) ctx.onTask(task); ctx.save(); }
  })();
}

/** Shadowing: listen, repeat, record yourself, compare. */
export function runShadow(ctx, list, task) {
  const ov = overlay();
  let k = 0, rec = null, chunks = [], url = null, did = 0;
  const canRec = !!(navigator.mediaDevices && window.MediaRecorder);
  const draw = () => {
    const it = list[k];
    if (!it) {
      if (task && did) ctx.onTask(task);
      ctx.save();
      ov.inner.innerHTML = `<div class="done-screen"><div style="font-size:54px">🎙</div><h1 class="mt12">Shadowing terminé</h1><p class="mt8">${did} phrases répétées à voix haute.</p>
        <button class="btn primary mt20" data-act="close" style="width:100%">Retour</button></div>`;
      ov.inner.querySelector('[data-act=close]').onclick = () => { ov.close(); ctx.onDone && ctx.onDone(); };
      return;
    }
    ov.inner.innerHTML = header(k, list.length, `SHADOWING · ${k + 1}/${list.length}`) +
      `<div style="margin-top:40px;font-size:25px;line-height:1.45;font-weight:600;text-align:center">${lw(it.en)}</div>
       <div style="text-align:center;color:var(--muted);margin-top:10px;font-size:14px">${esc(it.fr)}</div>
       <div class="card mt20"><div class="small muted" style="font-weight:600">1. Écoute le modèle, 2. répète en même temps, 3. enregistre-toi et compare.</div>
       <div class="row gap8 mt12"><button class="btn ghost small grow" data-act="model">▶ Modèle</button><button class="btn ghost small grow" data-act="slow">🐢 Lent</button><button class="btn ghost small grow" data-act="mine" ${url ? '' : 'disabled style="opacity:.4"'}>▶ Moi</button></div></div>
       <p class="small muted mt12" style="text-align:center">Auto-évaluation : rythme · liaisons · sons « th » et « h »</p>
       <div style="margin-top:auto;padding-top:16px;display:flex;flex-direction:column;align-items:center;gap:14px">
        ${canRec ? `<button class="mic ${rec ? 'rec' : ''}" data-act="rec" aria-label="Enregistrer">${rec ? '■' : '🎙'}</button>` : '<p class="small muted">Enregistrement non disponible sur ce navigateur : répète à voix haute.</p>'}
        <button class="btn primary" data-act="next" style="width:100%">Phrase suivante</button></div>`;
    const $ = s => ov.inner.querySelector(s);
    $('[data-act=quit]').onclick = () => { if (task && did >= 3) ctx.onTask(task); ctx.save(); ov.close(); ctx.onDone && ctx.onDone(); };
    $('[data-act=model]').onclick = () => speak(it.en, { rate: 1 });
    $('[data-act=slow]').onclick = () => speak(it.en, { rate: 0.7 });
    $('[data-act=mine]').onclick = () => { if (url) new Audio(url).play(); };
    $('[data-act=next]').onclick = () => { did++; k++; url = null; draw(); if (list[k]) speak(list[k].en); };
    const r = $('[data-act=rec]');
    if (r) r.onclick = async () => {
      if (rec) { rec.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = []; rec = new MediaRecorder(stream);
        rec.ondataavailable = e => chunks.push(e.data);
        rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })); rec = null; draw(); new Audio(url).play(); };
        rec.start(); draw();
      } catch (e) { alertToast('Micro refusé : autorise-le dans les réglages de Safari.'); }
    };
  };
  draw();
  if (list[0]) speak(list[0].en);
}

export function alertToast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
