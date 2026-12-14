// Persistencia del juego en IndexedDB (con Dexie). Si el navegador no permite IndexedDB
// (algunos modos privados o navegadores bloqueados), se usa localStorage como antes.
// La primera vez se copian a IndexedDB los datos que las versiones anteriores dejaron en
// localStorage; allí quedan como respaldo, sin tocarlos. Cada lectura tolera datos ausentes o corruptos.
import Dexie from 'dexie';
import { CARD_SIZE, DEFAULT_PATTERNS, PATTERNS, withFreeCenter } from './bingo.js';

export const DB_NAME = 'bingo-pro';

// Claves de localStorage (versiones anteriores y modo sin IndexedDB)
export const STORAGE_KEYS = {
  cards: 'bingo_cards',
  called: 'bingo_called_numbers',
  patterns: 'bingo_active_patterns',
};

// ---------- validación (igual para IndexedDB y localStorage) ----------

// Tablas guardadas. Repara el centro FREE, asigna un número fijo ("Tabla #n") a las tablas
// antiguas que no lo tenían, según su orden de creación, y un id único a las que no lo tengan.
export function sanitizeCards(saved) {
  if (!Array.isArray(saved)) return [];
  const valid = saved.filter(c => c && Array.isArray(c.numbers) && c.numbers.length === CARD_SIZE);
  let next = valid.reduce((max, c) => Math.max(max, Number.isInteger(c.number) ? c.number : 0), 0);
  const usedIds = new Set();
  let nextId = valid.reduce((max, c) => (Number.isFinite(c.id) ? Math.max(max, c.id) : max), 0);
  return valid.map((c) => {
    const validId = (Number.isFinite(c.id) || (typeof c.id === 'string' && c.id)) && !usedIds.has(c.id);
    const id = validId ? c.id : ++nextId;
    usedIds.add(id);
    return {
      ...c,
      id,
      name: typeof c.name === 'string' ? c.name : '',
      number: Number.isInteger(c.number) ? c.number : ++next,
      numbers: withFreeCenter(c.numbers.map(n => String(n ?? ''))),
    };
  });
}

export function sanitizeCalledNumbers(saved) {
  if (!Array.isArray(saved)) return new Set();
  return new Set(saved.filter(n => Number.isInteger(n) && n >= 1 && n <= 75));
}

export function sanitizeActivePatterns(saved) {
  if (!Array.isArray(saved)) return DEFAULT_PATTERNS;
  const known = new Set(PATTERNS.map(p => p.id));
  return saved.filter(id => known.has(id));
}

// ---------- localStorage ----------

function readLocal(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue funcionando en memoria
  }
}

const localState = () => ({
  cards: sanitizeCards(readLocal(STORAGE_KEYS.cards)),
  called: sanitizeCalledNumbers(readLocal(STORAGE_KEYS.called)),
  patterns: sanitizeActivePatterns(readLocal(STORAGE_KEYS.patterns)),
});

// ---------- IndexedDB ----------

export function createDb(name = DB_NAME) {
  const db = new Dexie(name);
  // cards: una fila por tabla (clave id); settings: { key, value } para 'called', 'patterns' y 'migrated'
  db.version(1).stores({ cards: 'id', settings: 'key' });
  return db;
}

let db = null; // base abierta, o null si se usa localStorage

// Copia lo que había en localStorage, una sola vez y en una sola transacción
async function importLocalData(database) {
  await database.transaction('rw', database.cards, database.settings, async () => {
    if (await database.settings.get('migrated')) return;
    const { cards, called, patterns } = localState();
    if (cards.length) await database.cards.bulkPut(cards);
    await database.settings.bulkPut([
      { key: 'called', value: Array.from(called) },
      { key: 'patterns', value: patterns },
      { key: 'migrated', value: true },
    ]);
  });
}

// Carga el estado guardado: { cards, called (Set), patterns }.
// dbName permite usar otra base en las pruebas.
export async function loadState({ dbName = DB_NAME } = {}) {
  db?.close();
  db = null;
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('IndexedDB no disponible');
    const database = createDb(dbName);
    await database.open();
    await importLocalData(database);
    const [cards, called, patterns] = await Promise.all([
      database.cards.toArray(),
      database.settings.get('called'),
      database.settings.get('patterns'),
    ]);
    db = database;
    // Pide al navegador que no borre los datos cuando le falte espacio (puede negarse)
    try { await globalThis.navigator?.storage?.persist?.(); } catch { /* sin efecto si no se concede */ }
    return {
      cards: sanitizeCards(cards),
      called: sanitizeCalledNumbers(called?.value),
      patterns: sanitizeActivePatterns(patterns?.value),
    };
  } catch {
    db = null;
    return localState();
  }
}

// Dónde se está guardando: 'indexeddb' o 'localstorage'
export const storageBackend = () => (db ? 'indexeddb' : 'localstorage');

// Las escrituras devuelven una promesa que nunca falla: si no se puede guardar,
// la app sigue funcionando en memoria (como antes con localStorage lleno).
const quiet = (promise) => promise.then(() => {}, () => {});

export function saveCards(cards) {
  if (!db) return quiet(Promise.resolve(writeLocal(STORAGE_KEYS.cards, cards)));
  const database = db;
  return quiet(database.transaction('rw', database.cards, async () => {
    await database.cards.clear();
    await database.cards.bulkPut(cards);
  }));
}

export function saveCalledNumbers(called) {
  const value = Array.from(called);
  if (!db) return quiet(Promise.resolve(writeLocal(STORAGE_KEYS.called, value)));
  return quiet(db.settings.put({ key: 'called', value }));
}

export function saveActivePatterns(patterns) {
  if (!db) return quiet(Promise.resolve(writeLocal(STORAGE_KEYS.patterns, patterns)));
  return quiet(db.settings.put({ key: 'patterns', value: patterns }));
}
