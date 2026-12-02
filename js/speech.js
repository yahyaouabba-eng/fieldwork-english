// Text-to-speech with the voices installed on the device (Web Speech API speechSynthesis).
// On iPhone, the system voices work offline once downloaded in Réglages > Accessibilité > Contenu énoncé > Voix.
let voices = [];
let preferred = '';

function refresh() {
  if (!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang));
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refresh();
  speechSynthesis.onvoiceschanged = refresh;
}

export const available = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export function englishVoices() { refresh(); return voices; }
export function setPreferred(name) { preferred = name || ''; }

function pickVoice() {
  if (preferred) { const v = voices.find(x => x.name === preferred); if (v) return v; }
  return voices.find(v => /en[-_]GB/i.test(v.lang)) || voices.find(v => /en[-_]US/i.test(v.lang)) || voices[0] || null;
}

export function speak(text, { rate = 1, lang } = {}) {
  return new Promise(resolve => {
    if (!available() || !text) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = lang ? null : pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = lang || 'en-GB';
    u.rate = rate;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export function speakFr(text, rate = 1) { return speak(text, { rate, lang: 'fr-FR' }); }
export function stop() { if (available()) speechSynthesis.cancel(); }
export const wait = ms => new Promise(r => setTimeout(r, ms));
