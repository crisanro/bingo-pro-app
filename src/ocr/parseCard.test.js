import { describe, expect, it } from 'vitest';
import { FREE, FREE_INDEX } from '../lib/bingo.js';
import {
  MIN_CONFIDENCE, columnOfValue, extractTokens, finalizeCard, mergeReading, parseCard, shiftGrid,
  suggestRowShift, uniformGrid,
} from './parseCard.js';

// Tabla de ejemplo (por filas); null = casilla libre
const CARD = [
  [5, 18, 33, 47, 62],
  [12, 22, 40, 55, 70],
  [1, 29, null, 49, 66],
  [9, 16, 44, 60, 75],
  [14, 27, 31, 52, 64],
];
const EXPECTED = CARD.flat().map(v => (v === null ? FREE : String(v)));

// Simula la salida de tesseract: una palabra por casilla, en una rejilla de 100 px que empieza en (50, 80)
const PITCH = 100;
const cellCenter = (row, col, angle = 0) => {
  const x = 50 + col * PITCH + PITCH / 2;
  const y = 80 + row * PITCH + PITCH / 2;
  // Giro alrededor del centro de la tabla para simular una foto un poco torcida
  const cx = 300; const cy = 330;
  const rad = (angle * Math.PI) / 180;
  return {
    x: cx + (x - cx) * Math.cos(rad) - (y - cy) * Math.sin(rad),
    y: cy + (x - cx) * Math.sin(rad) + (y - cy) * Math.cos(rad),
  };
};
const word = (text, x, y, { confidence = 92, width = 14 * String(text).length, height = 40 } = {}) => ({
  text: String(text),
  confidence,
  bbox: { x0: x - width / 2, x1: x + width / 2, y0: y - height / 2, y1: y + height / 2 },
});
const cardWords = ({ angle = 0, skip = [], override = {} } = {}) => {
  const words = [];
  CARD.forEach((row, r) => row.forEach((value, c) => {
    const index = r * 5 + c;
    if (value === null || skip.includes(index)) return;
    const { x, y } = cellCenter(r, c, angle);
    const o = override[index] || {};
    words.push(word(o.text ?? value, x, y, o));
  }));
  return words;
};
const W = 600; const H = 620;

describe('columnOfValue', () => {
  it('ubica cada número en su columna por rango', () => {
    expect([1, 15, 16, 30, 31, 45, 46, 60, 61, 75].map(columnOfValue)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(columnOfValue(0)).toBe(-1);
    expect(columnOfValue(76)).toBe(-1);
  });
});

describe('extractTokens', () => {
  it('ignora texto sin dígitos y lo que no tiene el tamaño de los números', () => {
    const tokens = extractTokens([
      word('12', 100, 100), word('34', 200, 100), word('BINGO', 150, 40),
      word('7', 300, 300, { height: 8 }), // texto pequeño (número de serie, etc.)
    ]);
    expect(tokens.map(t => t.value)).toEqual([12, 34]);
  });

  it('separa dos casillas pegadas en un solo grupo de 4 cifras', () => {
    const tokens = extractTokens([word('1833', 200, 100, { width: 120 }), word('5', 50, 100)]);
    expect(tokens.filter(t => t.merged).map(t => t.value)).toEqual([18, 33]);
  });

  it('separa una fila entera leída como una sola palabra usando las cajas de cada cifra', () => {
    // "7193452" = 7, 19, 34, 52 (tesseract a veces no pone espacios entre casillas)
    const sym = (text, x0, confidence = 95) => ({ text, confidence, bbox: { x0, x1: x0 + 20, y0: 80, y1: 120 } });
    const symbols = [sym('7', 40), sym('1', 140), sym('9', 162), sym('3', 240), sym('4', 262, 30), sym('5', 340), sym('2', 362)];
    const tokens = extractTokens([{ text: '7193452', confidence: 0, bbox: { x0: 40, x1: 382, y0: 80, y1: 120 }, symbols }]);
    expect(tokens.map(t => t.value)).toEqual([7, 19, 34, 52]);
    expect(tokens.map(t => t.confidence)).toEqual([95, 95, 30, 95]);
    expect(tokens.some(t => t.merged)).toBe(false);
  });

  it('separa 3 cifras donde el número de la derecha es de la columna siguiente', () => {
    const tokens = extractTokens([word('129', 200, 100, { width: 90 }), word('40', 50, 100)]);
    expect(tokens.filter(t => t.merged).map(t => t.value)).toEqual([1, 29]);
  });
});

describe('parseCard', () => {
  it('lee una tabla bien alineada sin dudas', () => {
    const result = parseCard(cardWords(), W, H);
    expect(result.numbers).toEqual(EXPECTED);
    expect(result.doubtful.every(d => !d)).toBe(true);
  });

  it('tolera una foto un poco girada', () => {
    const result = parseCard(cardWords({ angle: 4 }), W, H);
    expect(result.numbers).toEqual(EXPECTED);
  });

  it('ignora la cabecera BINGO leída como dígitos', () => {
    const header = ['8', '1', '6', '6', '0'].map((t, c) => word(t, 50 + c * PITCH + PITCH / 2, 30, { confidence: 40 }));
    const result = parseCard([...header, ...cardWords()], W, H);
    expect(result.numbers).toEqual(EXPECTED);
  });

  it('ante un empate de filas, descarta la cabecera leída con poca confianza', () => {
    // Un número por fila y la "B" de la cabecera leída como "8": quedarse con las 6 filas
    // empata 5 a 5; debe ganar la tabla real (y no correrla una fila hacia arriba)
    const keep = [0, 6, 13, 19, 24];
    const header = word('8', cellCenter(0, 0).x, 30, { confidence: 18 });
    const words = [header, ...cardWords({ skip: EXPECTED.map((n, i) => i).filter(i => !keep.includes(i)) })];
    const result = parseCard(words, W, H);
    keep.forEach(i => expect(result.numbers[i]).toBe(EXPECTED[i]));
    expect(result.grid.rowY.map(Math.round)).toEqual([130, 230, 330, 430, 530]);
  });

  it('acepta las palabras en cualquier orden', () => {
    const words = cardWords().reverse();
    expect(parseCard(words, W, H).numbers).toEqual(EXPECTED);
  });

  it('marca como dudosa una casilla con poca confianza', () => {
    const result = parseCard(cardWords({ override: { 6: { confidence: MIN_CONFIDENCE - 10 } } }), W, H);
    expect(result.numbers[6]).toBe('22');
    expect(result.doubtful[6]).toBe(true);
    expect(result.doubtful.filter(Boolean)).toHaveLength(1);
  });

  it('deja vacía y dudosa una casilla que no se pudo leer', () => {
    const result = parseCard(cardWords({ skip: [18] }), W, H);
    expect(result.numbers[18]).toBe('');
    expect(result.doubtful[18]).toBe(true);
  });

  it('marca como dudoso un número fuera del rango de su columna', () => {
    const result = parseCard(cardWords({ override: { 15: { text: '39' } } }), W, H);
    expect(result.numbers[15]).toBe('39');
    expect(result.doubtful[15]).toBe(true);
    expect(result.numbers.filter((n, i) => i !== 15)).toEqual(EXPECTED.filter((n, i) => i !== 15));
  });

  it('marca los repetidos', () => {
    const result = parseCard(cardWords({ override: { 0: { text: '14' } } }), W, H);
    expect(result.doubtful[0]).toBe(true);
    expect(result.doubtful[20]).toBe(true);
  });

  it('recupera dos casillas pegadas y las marca para revisar', () => {
    const { x: x1, y } = cellCenter(0, 1);
    const { x: x2 } = cellCenter(0, 2);
    const words = cardWords({ skip: [1, 2] });
    words.push(word('1833', (x1 + x2) / 2, y, { width: x2 - x1 + 30 }));
    const result = parseCard(words, W, H);
    expect(result.numbers).toEqual(EXPECTED);
    expect(result.doubtful[1]).toBe(true);
    expect(result.doubtful[2]).toBe(true);
  });

  it('ubica bien las filas aunque no se haya leído la fila de arriba', () => {
    const result = parseCard(cardWords({ skip: [0, 1, 2, 3, 4] }), W, H);
    expect(result.numbers.slice(5)).toEqual(EXPECTED.slice(5));
    expect(result.numbers.slice(0, 5)).toEqual(['', '', '', '', '']);
  });

  it('sin números usa una rejilla uniforme y deja todo vacío', () => {
    const result = parseCard([], W, H);
    expect(result.grid).toEqual(uniformGrid(W, H));
    expect(result.numbers.filter(n => n === '')).toHaveLength(24);
    expect(result.numbers[FREE_INDEX]).toBe(FREE);
    expect(result.doubtful.filter(Boolean)).toHaveLength(24);
  });
});

describe('rejilla corrida', () => {
  const reading = { value: 1, confidence: 90, conflict: false, merged: false };
  const withRows = (rows) => Array.from({ length: 25 }, (_, i) => (rows.includes(Math.floor(i / 5)) && i !== FREE_INDEX ? reading : null));

  it('propone bajar la rejilla si la fila de arriba quedó vacía', () => {
    expect(suggestRowShift(withRows([1, 2, 3, 4]))).toBe(1);
  });

  it('propone subirla si la fila de abajo quedó vacía', () => {
    expect(suggestRowShift(withRows([0, 1, 2, 3]))).toBe(-1);
  });

  it('no propone nada si las filas del borde tienen números o todo está vacío', () => {
    expect(suggestRowShift(withRows([0, 1, 2, 3, 4]))).toBe(0);
    expect(suggestRowShift(withRows([0, 4]))).toBe(0);
    expect(suggestRowShift(withRows([]))).toBe(0);
  });

  it('shiftGrid corre las filas un paso y deja las columnas', () => {
    const grid = uniformGrid(500, 500);
    const shifted = shiftGrid(grid, 1);
    expect(shifted.rowY).toEqual(grid.rowY.map(y => y + 100));
    expect(shifted.colX).toEqual(grid.colX);
  });
});

describe('relectura de casillas', () => {
  const good = { value: 22, confidence: 90, conflict: false, merged: false };

  it('prefiere la lectura que encaja en la columna', () => {
    expect(mergeReading({ ...good, value: 2 }, good, 6)).toBe(good);
    expect(mergeReading(good, { ...good, value: 2 }, 6)).toBe(good);
    expect(mergeReading(null, good, 6)).toBe(good);
    expect(mergeReading(good, null, 6)).toBe(good);
  });

  it('si ambas lecturas coinciden, queda confirmada aunque tesseract dé poca confianza', () => {
    const merged = mergeReading({ ...good, confidence: 30, merged: true }, { ...good, confidence: 0 }, 6);
    expect(merged).toMatchObject({ value: 22, confidence: 30, merged: false, conflict: false, confirmed: true });
    expect(finalizeCard(Array.from({ length: 25 }, (_, i) => (i === 6 ? merged : null))).doubtful[6]).toBe(false);
  });

  it('una lectura única con poca confianza queda en duda', () => {
    const single = mergeReading(null, { ...good, confidence: 40 }, 6);
    expect(finalizeCard(Array.from({ length: 25 }, (_, i) => (i === 6 ? single : null))).doubtful[6]).toBe(true);
  });

  it('coincidir en un número fuera de rango no lo confirma', () => {
    const merged = mergeReading({ ...good, value: 2 }, { ...good, value: 2 }, 6);
    expect(finalizeCard(Array.from({ length: 25 }, (_, i) => (i === 6 ? merged : null))).doubtful[6]).toBe(true);
  });

  it('si no coinciden, gana la más segura pero queda en duda', () => {
    const merged = mergeReading({ ...good, value: 23, confidence: 60 }, { ...good, confidence: 85 }, 6);
    expect(merged).toMatchObject({ value: 22, conflict: true });
    expect(finalizeCard(Array.from({ length: 25 }, (_, i) => (i === 6 ? merged : null))).doubtful[6]).toBe(true);
  });
});
