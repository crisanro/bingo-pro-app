import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PATTERNS, FREE } from './bingo.js';
import {
  STORAGE_KEYS, createDb, loadState, sanitizeActivePatterns, sanitizeCalledNumbers, sanitizeCards,
  saveActivePatterns, saveCalledNumbers, saveCards, storageBackend,
} from './storage.js';

// localStorage mínimo en memoria para el entorno de Node
beforeEach(() => {
  const data = new Map();
  globalThis.localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
  };
});

// Cada prueba usa su propia base, para que no se mezclen los datos
let dbCount = 0;
const freshDbName = () => `bingo-test-${++dbCount}`;

const numbers = (center = FREE) => Array.from({ length: 25 }, (_, i) => (i === 12 ? center : String(i + 1)));

describe('sanitizeCards', () => {
  it('devuelve [] si no hay datos o no son una lista', () => {
    expect(sanitizeCards(null)).toEqual([]);
    expect(sanitizeCards({})).toEqual([]);
  });

  it('repara el FREE central perdido', () => {
    expect(sanitizeCards([{ id: 1, name: '', numbers: numbers('') }])[0].numbers[12]).toBe(FREE);
  });

  it('asigna un número fijo a tablas antiguas, sin pisar los existentes', () => {
    const cards = sanitizeCards([
      { id: 10, name: '', numbers: numbers() },
      { id: 11, name: 'Mamá', numbers: numbers(), number: 4 },
      { id: 12, numbers: numbers() },
    ]);
    expect(cards.map(c => c.number)).toEqual([5, 4, 6]);
    expect(cards[2].name).toBe('');
  });

  it('descarta entradas que no son tablas', () => {
    expect(sanitizeCards([null, { id: 1 }, { id: 2, numbers: [1, 2] }, { id: 3, numbers: numbers() }]).map(c => c.id)).toEqual([3]);
  });

  it('da un id único a las tablas sin id o con id repetido', () => {
    const ids = sanitizeCards([
      { id: 5, numbers: numbers() }, { numbers: numbers() }, { id: 5, numbers: numbers() },
    ]).map(c => c.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(5);
  });
});

describe('sanitizeCalledNumbers y sanitizeActivePatterns', () => {
  it('filtra números cantados inválidos', () => {
    expect([...sanitizeCalledNumbers([1, 75, 0, 76, 'x', 2.5, 30])]).toEqual([1, 75, 30]);
    expect(sanitizeCalledNumbers(null).size).toBe(0);
  });

  it('usa los patrones por defecto si no hay nada guardado e ignora los desconocidos', () => {
    expect(sanitizeActivePatterns(null)).toEqual(DEFAULT_PATTERNS);
    expect(sanitizeActivePatterns([])).toEqual([]);
    expect(sanitizeActivePatterns(['corners', 'zigzag'])).toEqual(['corners']);
  });
});

describe('IndexedDB', () => {
  it('sin datos: estado vacío con los patrones por defecto', async () => {
    const state = await loadState({ dbName: freshDbName() });
    expect(storageBackend()).toBe('indexeddb');
    expect(state.cards).toEqual([]);
    expect(state.called.size).toBe(0);
    expect(state.patterns).toEqual(DEFAULT_PATTERNS);
  });

  it('lo guardado se vuelve a leer igual al reabrir', async () => {
    const dbName = freshDbName();
    await loadState({ dbName });
    const cards = [
      { id: 1, name: 'A', number: 1, numbers: numbers() },
      { id: 2, name: '', number: 2, numbers: numbers() },
    ];
    await saveCards(cards);
    await saveCalledNumbers(new Set([3, 40, 75]));
    await saveActivePatterns(['corners', 'diagonal']);

    const state = await loadState({ dbName });
    expect(state.cards).toEqual(cards);
    expect([...state.called]).toEqual([3, 40, 75]);
    expect(state.patterns).toEqual(['corners', 'diagonal']);
  });

  it('guarda la lista de patrones vacía y las tablas borradas', async () => {
    const dbName = freshDbName();
    await loadState({ dbName });
    await saveCards([{ id: 1, name: '', number: 1, numbers: numbers() }, { id: 2, name: '', number: 2, numbers: numbers() }]);
    await saveCards([{ id: 2, name: '', number: 2, numbers: numbers() }]);
    await saveActivePatterns([]);
    const state = await loadState({ dbName });
    expect(state.cards.map(c => c.id)).toEqual([2]);
    expect(state.patterns).toEqual([]);
  });

  it('las escrituras seguidas quedan en orden (gana la última)', async () => {
    const dbName = freshDbName();
    await loadState({ dbName });
    const card = (id) => ({ id, name: '', number: id, numbers: numbers() });
    saveCards([card(1)]);
    saveCards([card(1), card(2)]);
    await saveCards([card(1), card(2), card(3)]);
    expect((await loadState({ dbName })).cards.map(c => c.id)).toEqual([1, 2, 3]);
  });

  it('copia una sola vez los datos de localStorage y los deja como respaldo', async () => {
    const legacyCards = JSON.stringify([{ id: 10, name: 'Mamá', numbers: numbers('') }, { id: 11, numbers: numbers() }]);
    localStorage.setItem(STORAGE_KEYS.cards, legacyCards);
    localStorage.setItem(STORAGE_KEYS.called, JSON.stringify([5, 22]));
    localStorage.setItem(STORAGE_KEYS.patterns, JSON.stringify(['corners']));
    const dbName = freshDbName();

    const state = await loadState({ dbName });
    expect(state.cards.map(c => [c.id, c.name, c.number, c.numbers[12]])).toEqual([[10, 'Mamá', 1, FREE], [11, '', 2, FREE]]);
    expect([...state.called]).toEqual([5, 22]);
    expect(state.patterns).toEqual(['corners']);
    expect(localStorage.getItem(STORAGE_KEYS.cards)).toBe(legacyCards);

    // Después de copiar, los cambios van a IndexedDB y no se vuelve a importar localStorage
    await saveCards([]);
    const again = await loadState({ dbName });
    expect(again.cards).toEqual([]);
    expect([...again.called]).toEqual([5, 22]);
  });

  it('lee bien una base escrita directamente (datos corruptos incluidos)', async () => {
    const dbName = freshDbName();
    const raw = createDb(dbName);
    await raw.open();
    await raw.cards.bulkPut([{ id: 1, numbers: numbers('') }, { id: 2, numbers: 'no' }]);
    await raw.settings.bulkPut([{ key: 'migrated', value: true }, { key: 'called', value: [1, 99] }, { key: 'patterns', value: 'x' }]);
    raw.close();
    const state = await loadState({ dbName });
    expect(state.cards.map(c => c.id)).toEqual([1]);
    expect(state.cards[0].numbers[12]).toBe(FREE);
    expect([...state.called]).toEqual([1]);
    expect(state.patterns).toEqual(DEFAULT_PATTERNS);
  });
});

describe('sin IndexedDB', () => {
  const realIndexedDB = globalThis.indexedDB;
  afterEach(() => { globalThis.indexedDB = realIndexedDB; });

  it('usa localStorage para leer y guardar', async () => {
    globalThis.indexedDB = undefined;
    localStorage.setItem(STORAGE_KEYS.called, JSON.stringify([7]));
    const state = await loadState({ dbName: freshDbName() });
    expect(storageBackend()).toBe('localstorage');
    expect([...state.called]).toEqual([7]);

    await saveCards([{ id: 1, name: 'A', number: 1, numbers: numbers() }]);
    await saveActivePatterns([]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.cards))[0].name).toBe('A');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.patterns))).toEqual([]);
  });

  it('si localStorage tiene JSON roto, arranca vacío', async () => {
    globalThis.indexedDB = undefined;
    localStorage.setItem(STORAGE_KEYS.cards, '{no es json');
    expect((await loadState({ dbName: freshDbName() })).cards).toEqual([]);
  });
});
