// Immersive missions: dialogue steps, investigation of a document with the magnifying glass, final report.
import { speak, stop as stopSpeech } from './speech.js';
import { esc, lw, hideCallout } from './loupe.js';
import { popClue } from './session.js';

export function missionProgress(state, m) {
  const s = state.missions[m.id] || { step: 0, found: [], done: false };
  return { ...s, total: m.steps.length, pct: s.done ? 100 : Math.round(100 * s.step / m.steps.length) };
}

export function nextMission(state, missions) {
  return missions.find(m => !(state.missions[m.id] || {}).done) || null;
}

export function runMission(ctx, m) {
  const st = ctx.state.missions[m.id] || (ctx.state.missions[m.id] = { step: 0, found: [], done: false, help: true });
  if (st.done) { st.step = 0; st.found = []; st.done = false; }
  const el = document.createElement('div');
  el.className = 'session';
  el.innerHTML = '<div class="session-inner"></div>';
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  const inner = el.querySelector('.session-inner');
  const close = () => { stopSpeech(); hideCallout(); el.remove(); document.body.style.overflow = ''; ctx.save(); ctx.onDone && ctx.onDone(); };
  let stepTicked = false;

  const top = () => `<div class="row between"><button class="stop" data-act="quit">‹</button><span class="mono small muted">${esc(m.case)} · ${esc(m.place.toUpperCase())}</span>
    <button class="chip" data-act="help">${st.help ? 'Aide FR : oui' : 'Aide FR : non'}</button></div>
    <div class="clues mt12"><span class="small" style="font-weight:700;margin-right:4px">Étapes</span>${m.steps.map((_, k) => `<span class="clue ${k < st.step ? 'on' : ''}" style="${k === st.step ? 'border-color:var(--acc);color:var(--acc)' : ''}">${k < st.step ? '✓' : k + 1}</span>`).join('')}</div>`;

  const bindTop = () => {
    inner.querySelector('[data-act=quit]').onclick = close;
    inner.querySelector('[data-act=help]').onclick = () => { st.help = !st.help; render(); };
  };

  const advance = () => {
    st.step++;
    if (!stepTicked) { stepTicked = ctx.onTask('mission'); }
    if (st.step >= m.steps.length) { st.done = true; ctx.state.clues += 3; }
    ctx.save(); render();
  };

  function intro() {
    inner.innerHTML = top() + `<div class="folder"><div class="mono">${esc(m.track === 'fraud' ? 'FORENSIC ACADEMY' : 'GENERAL ENGLISH')} · ${esc(m.case)}</div>
      <div style="font-size:25px;font-weight:800;margin-top:4px">${esc(m.title)}</div>
      <div style="font-size:14px;line-height:1.5;margin-top:8px">${lw(m.brief)}</div>
      ${st.help ? `<div style="font-size:13px;line-height:1.45;margin-top:8px;opacity:.75">${esc(m.briefFr)}</div>` : ''}</div>
      <p class="small muted mt12">🔍 Appui long sur un mot anglais pour l'examiner.</p>
      <div style="margin-top:auto;padding-top:16px"><button class="btn accent" data-act="go" style="width:100%">Ouvrir le dossier</button></div>`;
    bindTop();
    inner.querySelector('[data-act=go]').onclick = () => { st.started = true; render(); };
  }

  function dialogue(step) {
    const initials = step.speaker.split(' ').slice(0, 2).map(w => w[0]).join('');
    inner.innerHTML = top() + `<div class="row gap10 mt20" style="align-items:flex-start"><div class="who">${esc(initials)}</div>
      <div><div class="small muted" style="font-weight:600">${esc(step.speaker)}</div><div class="bubble mt4">${lw(step.line)} <button data-act="say" style="color:var(--acc)">🔊</button></div>
      ${st.help ? `<div class="small muted mt4">${esc(step.lineFr)}</div>` : ''}</div></div>
      <h3>Ta réponse</h3><div data-opts>${step.options.map((o, k) => `<button class="opt" data-k="${k}">${esc(o.en)}</button>`).join('')}</div><div data-fb></div>`;
    bindTop();
    inner.querySelector('[data-act=say]').onclick = () => speak(step.line);
    speak(step.line);
    answerOptions(step.options);
  }

  function answerOptions(options, sayOnOk) {
    inner.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      const o = options[+b.dataset.k];
      if (o.ok) {
        inner.querySelectorAll('[data-k]').forEach(x => x.disabled = true);
        b.classList.add('right');
        speak(sayOnOk || o.en);
        const fb = inner.querySelector('[data-fb]');
        fb.innerHTML = `<div class="feedback ok"><b>Bien joué.</b> ${esc(o.why)}</div><button class="btn okb mt12" data-act="next" style="width:100%">Continuer</button>`;
        fb.querySelector('[data-act=next]').onclick = advance;
      } else {
        b.classList.add('wrong'); b.disabled = true;
        inner.querySelector('[data-fb]').innerHTML = `<div class="feedback ko"><b>Essaie encore.</b> ${esc(o.why)}</div>`;
      }
    });
  }

  function invoice(step) {
    const inv = step.invoice;
    const found = new Set(st.found);
    const f = (field, text) => `<span class="f ${found.has(field) ? 'found' : ''}" data-field="${field}">${text}</span>`;
    inner.innerHTML = top() + `<h2 class="mt16">Spot the red flags</h2><p class="mt4">${esc(step.intro)}</p>
      <div class="invoice" data-inv>
        <div class="row between"><div class="sup">${esc(inv.supplier)}</div><div>INVOICE</div></div>
        <div style="font-size:11px;margin-top:6px">${esc(inv.address)}<br>TRN: ${f('trn', '— missing —')}</div>
        <div style="font-size:11px;margin-top:8px">Invoice No: ${esc(inv.number)} · PO: —<br>Date: ${esc(inv.date)} · Terms: ${esc(inv.terms)}</div><hr>
        <div class="row between" style="font-size:11px">${f('line', esc(inv.line))}<span>${esc(inv.amount)}</span></div>
        <div class="row between" style="font-size:11px;color:#999"><span>Approval threshold</span><span>${esc(inv.threshold)}</span></div><hr>
        <div class="row between" style="font-weight:700"><span>TOTAL</span>${f('amount', esc(inv.amount))}</div>
        <div style="font-size:11px;margin-top:8px">Pay to IBAN: ${f('iban', esc(inv.iban))}<br><span style="color:#999">Bank details updated: 27 Nov 2026</span></div>
      </div>
      <div class="clues mt16"><span class="small" style="font-weight:700;margin-right:4px">Indices</span>${step.clues.map(c => `<span class="clue ${found.has(c.field) ? 'on' : ''}">${found.has(c.field) ? '🔍' : '?'}</span>`).join('')}</div>
      <div data-q></div>
      <div style="margin-top:auto;padding-top:16px">${found.size === step.clues.length ? '<button class="btn okb" data-act="next" style="width:100%">Tous les indices trouvés · continuer</button>' : '<p class="small muted" style="text-align:center">Garde le doigt appuyé et promène la loupe sur la facture.</p>'}</div>`;
    bindTop();
    const nb = inner.querySelector('[data-act=next]');
    if (nb) nb.onclick = advance;
    magnifier(inner.querySelector('[data-inv]'), field => {
      const clue = step.clues.find(c => c.field === field);
      if (!clue || found.has(field)) return;
      ask(clue, () => { st.found.push(field); ctx.state.clues++; popClue('Indice trouvé ! +1'); ctx.save(); invoice(step); });
    });
  }

  function ask(clue, onRight) {
    const q = inner.querySelector('[data-q]');
    q.innerHTML = `<div class="card mt12"><div class="small muted" style="font-weight:600">${esc(clue.label.toUpperCase())} · ${esc(clue.question)}</div>
      ${clue.options.map((o, k) => `<button class="opt" data-c="${k}">${esc(o)}</button>`).join('')}<div data-cfb></div></div>`;
    q.scrollIntoView({ behavior: 'smooth', block: 'center' });
    q.querySelectorAll('[data-c]').forEach(b => b.onclick = () => {
      if (+b.dataset.c === clue.answer) {
        b.classList.add('right');
        q.querySelector('[data-cfb]').innerHTML = `<div class="feedback ok">${esc(clue.explain)}</div><button class="btn okb mt12" data-ok style="width:100%">Ajouter au dossier</button>`;
        speak(clue.options[clue.answer]);
        q.querySelector('[data-ok]').onclick = onRight;
      } else { b.classList.add('wrong'); b.disabled = true; }
    });
  }

  function report(step) {
    inner.innerHTML = top() + `<div class="eyebrow mt20">Conclusion</div><h2 class="mt4">${esc(step.prompt)}</h2>
      ${st.help ? `<p class="mt4">${esc(step.promptFr)}</p>` : ''}
      <div data-opts>${step.options.map((o, k) => `<button class="opt" data-k="${k}">${esc(o.en)}</button>`).join('')}</div><div data-fb></div>
      <div class="card mt16"><div class="small muted" style="font-weight:600">À DIRE À VOIX HAUTE</div><div style="font-weight:700;margin-top:6px">“${lw(step.speak)}”</div>
      <button class="btn ghost small mt8" data-act="say" style="width:100%">▶ Écouter le modèle</button></div>`;
    bindTop();
    inner.querySelector('[data-act=say]').onclick = () => speak(step.speak);
    answerOptions(step.options);
  }

  function done() {
    inner.innerHTML = `<div class="done-screen"><div class="stamp closed" style="font-size:20px">CASE CLOSED</div>
      <h1 class="mt20">${esc(m.title)}</h1><p class="mt8">Mission terminée · +3 indices</p>
      <button class="btn primary mt20" data-act="quit" style="width:100%">Retour aux missions</button></div>`;
    inner.querySelector('[data-act=quit]').onclick = close;
    popClue('Affaire classée ! +3');
  }

  function render() {
    stopSpeech(); hideCallout();
    if (st.done) return done();
    if (!st.started && st.step === 0) return intro();
    const step = m.steps[st.step];
    ({ dialogue, invoice, report })[step.type](step);
  }
  render();
}

/** Drag a magnifying lens over an element; calls onFound(field) when the finger lifts on a [data-field]. */
function magnifier(container, onFound) {
  let lens = document.querySelector('.inv-loupe');
  if (!lens) {
    lens = document.createElement('div');
    lens.className = 'loupe inv-loupe';
    lens.innerHTML = '<div class="handle"></div><div class="lens" style="font-family:ui-monospace,Menlo,monospace;font-size:19px"></div>';
    document.body.appendChild(lens);
  }
  let on = false, field = null;
  const move = (x, y) => {
    lens.style.display = 'block';
    lens.style.left = Math.max(4, Math.min(window.innerWidth - 154, x - 75)) + 'px';
    lens.style.top = Math.max(4, y - 185) + 'px';
    const el = document.elementFromPoint(x, y);
    const fEl = el && el.closest && el.closest('[data-field]');
    field = fEl ? fEl.dataset.field : null;
    const lineEl = el && el.closest && (fEl || el.closest('div'));
    lens.querySelector('.lens').textContent = lineEl && container.contains(lineEl) ? (fEl ? fEl.textContent : (el.textContent || '').slice(0, 40)) : '';
  };
  container.addEventListener('pointerdown', e => { on = true; container.setPointerCapture(e.pointerId); move(e.clientX, e.clientY); });
  container.addEventListener('pointermove', e => { if (on) move(e.clientX, e.clientY); });
  const end = () => { if (!on) return; on = false; lens.style.display = 'none'; if (field) onFound(field); };
  container.addEventListener('pointerup', end);
  container.addEventListener('pointercancel', end);
}
