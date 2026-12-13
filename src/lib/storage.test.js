import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PATTERNS, FREE } from './bingo.js';
import {
  STORAGE_KEYS, loadActivePatterns, loadCalledNumbers, loadCards, saveActivePatterns, saveCards,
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

const numbers = (center = FREE) => Array.from({ length: 25 }, (_, i) => (i === 12 ? center : String(i + 1)));

describe('loadCards', () => {
  it('devuelve [] si no hay datos o están corruptos', () => {
    expect(loadCards()).toEqual([]);
    localStorage.setItem(STORAGE_KEYS.cards, '{no es json');
    expect(loadCards()).toEqual([]);
  });

  it('repara el FREE central perdido', () => {
    localStorage.setItem(STORAGE_KEYS.cards, JSON.stringify([{ id: 1, name: '', numbers: numbers('') }]));
    expect(loadCards()[0].numbers[12]).toBe(FREE);
  });

  it('asigna un número fijo a tablas antiguas, sin pisar los existentes', () => {
    localStorage.setItem(STORAGE_KEYS.cards, JSON.stringify([
      { id: 10, name: '', numbers: numbers() },
      { id: 11, name: 'Mamá', numbers: numbers(), number: 4 },
      { id: 12, numbers: numbers() },
    ]));
    const cards = loadCards();
    expect(cards.map(c => c.number)).toEqual([5, 4, 6]);
    expect(cards[2].name).toBe('');
  });

  it('descarta entradas que no son tablas', () => {
    localStorage.setItem(STORAGE_KEYS.cards, JSON.stringify([null, { id: 1 }, { id: 2, numbers: [1, 2] }, { id: 3, numbers: numbers() }]));
    expect(loadCards().map(c => c.id)).toEqual([3]);
  });

  it('lo guardado se vuelve a leer igual', () => {
    const cards = [{ id: 1, name: 'A', number: 1, numbers: numbers() }];
    saveCards(cards);
    expect(loadCards()).toEqual(cards);
  });
});

describe('loadCalledNumbers', () => {
  it('filtra valores inválidos', () => {
    localStorage.setItem(STORAGE_KEYS.called, JSON.stringify([1, 75, 0, 76, 'x', 2.5, 30]));
    expect([...loadCalledNumbers()]).toEqual([1, 75, 30]);
  });
});

describe('loadActivePatterns', () => {
  it('usa los patrones por defecto si no hay nada guardado', () => {
    expect(loadActivePatterns()).toEqual(DEFAULT_PATTERNS);
  });

  it('persiste la selección, incluida la lista vacía', () => {
    saveActivePatterns(['corners', 'diagonal']);
    expect(loadActivePatterns()).toEqual(['corners', 'diagonal']);
    saveActivePatterns([]);
    expect(loadActivePatterns()).toEqual([]);
  });

  it('ignora patrones desconocidos', () => {
    saveActivePatterns(['corners', 'zigzag']);
    expect(loadActivePatterns()).toEqual(['corners']);
  });
});
