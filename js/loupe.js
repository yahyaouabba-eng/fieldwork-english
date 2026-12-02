// The investigator's magnifying glass: press and hold an English word (class "lw") to examine it.
// A lens follows the finger; releasing on a word opens a callout with its meaning.
let lens, callout, timer = null, active = false, current = null;
let lookup = () => null, onAdd = () => {};

export function initLoupe(opts) {
  lookup = opts.lookup; onAdd = opts.onAdd;
  lens = document.createElement('div');
  lens.className = 'loupe';
  lens.innerHTML = '<div class="handle"></div><div class="lens"></div>';
  callout = document.createElement('div');
  callout.className = 'callout';
  document.body.append(lens, callout);

  document.addEventListener('pointerdown', e => {
    const w = e.target.closest && e.target.closest('.lw');
    if (!w) { if (!e.target.closest('.callout')) hideCallout(); return; }
    clearTimeout(timer);
    const x = e.clientX, y = e.clientY;
    timer = setTimeout(() => { active = true; move(x, y); if (navigator.vibrate) navigator.vibrate(8); }, 280);
  });
  document.addEventListener('pointermove', e => { if (active) { e.preventDefault(); move(e.clientX, e.clientY); } }, { passive: false });
  const end = () => {
    clearTimeout(timer);
    if (!active) return;
    active = false;
    lens.style.display = 'none';
    if (current) showCallout(current);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('contextmenu', e => { if (e.target.closest && e.target.closest('.lw')) e.preventDefault(); });
}

function move(x, y) {
  const el = document.elementFromPoint(x, y);
  const w = el && el.closest && el.closest('.lw');
  document.querySelectorAll('.lw.hit').forEach(n => n.classList.remove('hit'));
  current = w || null;
  if (w) w.classList.add('hit');
  lens.style.display = 'block';
  lens.style.left = Math.max(4, Math.min(window.innerWidth - 154, x - 75)) + 'px';
  lens.style.top = Math.max(4, y - 185) + 'px';
  lens.querySelector('.lens').textContent = w ? w.textContent : '';
}

function clean(word) { return word.toLowerCase().replace(/[^a-z'\- ]/g, '').trim(); }

function showCallout(w) {
  const word = clean(w.dataset.w || w.textContent);
  const info = lookup(word);
  const r = w.getBoundingClientRect();
  callout.innerHTML = info
    ? `<b>${info.en}</b> ${info.ipa ? '/' + info.ipa + '/' : ''}<br>${info.fr}<br><span style="opacity:.7">${info.meta || ''}</span>${info.canAdd ? '<button type="button">+ Ajouter au dossier</button>' : ''}`
    : `<b>${word}</b><br><span style="opacity:.8">Pas encore dans ta bibliothèque.</span>`;
  const btn = callout.querySelector('button');
  if (btn) btn.onclick = () => { onAdd(info.id); hideCallout(); };
  callout.style.display = 'block';
  const left = Math.max(8, Math.min(window.innerWidth - 218, r.left + r.width / 2 - 105));
  const top = r.top > 170 ? r.top - callout.offsetHeight - 10 : r.bottom + 10;
  callout.style.left = left + 'px';
  callout.style.top = top + 'px';
  setTimeout(() => w.classList.remove('hit'), 1200);
}

export function hideCallout() { if (callout) callout.style.display = 'none'; }

/** Wrap each English word of a sentence in a loupe-able span. */
export function lw(sentence) {
  return String(sentence).split(/(\s+)/).map(tok => {
    if (/^\s+$/.test(tok) || !tok) return tok;
    const m = tok.match(/^([^A-Za-z']*)([A-Za-z'\-]+)([^A-Za-z']*)$/);
    if (!m) return esc(tok);
    return `${esc(m[1])}<span class="lw" data-w="${esc(m[2])}">${esc(m[2])}</span>${esc(m[3])}`;
  }).join('');
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
