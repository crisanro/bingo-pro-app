// Persistencia en localStorage. Cada lectura tolera datos ausentes o corruptos.
import { CARD_SIZE, DEFAULT_PATTERNS, PATTERNS, withFreeCenter } from './bingo.js';

export const STORAGE_KEYS = {
  cards: 'bingo_cards',
  called: 'bingo_called_numbers',
  patterns: 'bingo_active_patterns',
};

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue funcionando en memoria
  }
}

// Tablas guardadas. Repara el centro FREE y asigna un número fijo ("Tabla #n")
// a las tablas antiguas que no lo tenían, según su orden de creación.
export function loadCards() {
  const saved = read(STORAGE_KEYS.cards);
  if (!Array.isArray(saved)) return [];
  const valid = saved.filter(c => c && Array.isArray(c.numbers) && c.numbers.length === CARD_SIZE);
  let next = valid.reduce((max, c) => Math.max(max, Number.isInteger(c.number) ? c.number : 0), 0);
  return valid.map(c => ({
    ...c,
    name: typeof c.name === 'string' ? c.name : '',
    number: Number.isInteger(c.number) ? c.number : ++next,
    numbers: withFreeCenter(c.numbers.map(n => String(n ?? ''))),
  }));
}

export const saveCards = (cards) => write(STORAGE_KEYS.cards, cards);

export function loadCalledNumbers() {
  const saved = read(STORAGE_KEYS.called);
  if (!Array.isArray(saved)) return new Set();
  return new Set(saved.filter(n => Number.isInteger(n) && n >= 1 && n <= 75));
}

export const saveCalledNumbers = (called) => write(STORAGE_KEYS.called, Array.from(called));

export function loadActivePatterns() {
  const saved = read(STORAGE_KEYS.patterns);
  if (!Array.isArray(saved)) return DEFAULT_PATTERNS;
  const known = new Set(PATTERNS.map(p => p.id));
  return saved.filter(id => known.has(id));
}

export const saveActivePatterns = (patterns) => write(STORAGE_KEYS.patterns, patterns);
