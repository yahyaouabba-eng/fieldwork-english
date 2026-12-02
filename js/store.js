// Persistence: the whole progress lives in localStorage on the device, saved after every answer.
import { defaultState } from './engine.js';

const KEY = 'fieldwork.state.v1';

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    const d = defaultState();
    return { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
  } catch (e) {
    console.warn('load failed', e);
    return defaultState();
  }
}

export function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    console.warn('save failed', e);
    return false;
  }
}

/** Ask the browser not to evict our data (supported on iOS 15.2+ for installed apps). */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* ignore */ }
  return false;
}

export function exportBlob(state) {
  const payload = { app: 'fieldwork-english', exported: new Date().toISOString(), state };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

export function parseImport(text) {
  const data = JSON.parse(text);
  const st = data && data.app === 'fieldwork-english' ? data.state : data;
  if (!st || typeof st !== 'object' || !st.cards || !st.settings) throw new Error('Fichier de sauvegarde non reconnu');
  return st;
}

export function reset() { localStorage.removeItem(KEY); }
