import { describe, expect, it } from 'vitest';
import {
  FREE, FREE_INDEX, cardLabel, emptyCardNumbers, getRemainingCount, getWins, isCardValid,
  nextCardNumber, normalizeCardNumbers, sortCardsByProximity, validateCard, withFreeCenter,
} from './bingo.js';

// Tabla válida, por filas:
//  B   I   N   G   O
//  1  16  31  46  61
//  2  17  32  47  62
//  3  18  FREE 48 63
//  4  19  34  49  64
//  5  20  35  50  65
const CARD = [
  '1', '16', '31', '46', '61',
  '2', '17', '32', '47', '62',
  '3', '18', FREE, '48', '63',
  '4', '19', '34', '49', '64',
  '5', '20', '35', '50', '65',
];
const ALL = ['full', 'horizontal', 'vertical', 'diagonal', 'corners', 'square_2x2'];
const called = (...nums) => new Set(nums);

describe('getWins', () => {
  it('no gana nada sin números cantados', () => {
    expect(getWins(CARD, called(), ALL)).toEqual([]);
  });

  it('detecta línea horizontal usando el FREE central', () => {
    expect(getWins(CARD, called(3, 18, 48, 63), ['horizontal'])).toEqual(['Línea Horizontal']);
  });

  it('detecta línea vertical', () => {
    expect(getWins(CARD, called(1, 2, 3, 4, 5), ['vertical'])).toEqual(['Línea Vertical']);
  });

  it('distingue las dos diagonales', () => {
    expect(getWins(CARD, called(1, 17, 49, 65), ['diagonal'])).toEqual(['Diagonal Descendente']);
    expect(getWins(CARD, called(61, 47, 19, 5), ['diagonal'])).toEqual(['Diagonal Ascendente']);
  });

  it('detecta 4 esquinas', () => {
    expect(getWins(CARD, called(1, 61, 5, 65), ['corners'])).toEqual(['4 Esquinas']);
  });

  it('detecta cuadradillo 2x2, también con el FREE', () => {
    expect(getWins(CARD, called(1, 16, 2, 17), ['square_2x2'])).toEqual(['Cuadradillo']);
    expect(getWins(CARD, called(32, 47, 48), ['square_2x2'])).toEqual(['Cuadradillo']);
  });

  it('detecta cartón lleno', () => {
    const nums = CARD.filter(n => n !== FREE).map(Number);
    expect(getWins(CARD, new Set(nums), ['full'])).toEqual(['CARTÓN LLENO']);
  });

  it('solo cuenta patrones activos y no repite razones', () => {
    const c = called(1, 16, 31, 46, 61, 2, 17, 32, 47, 62);
    expect(getWins(CARD, c, ['vertical'])).toEqual([]);
    expect(getWins(CARD, c, ['horizontal'])).toEqual(['Línea Horizontal']);
  });

  it('reporta en orden: horizontal, vertical, diagonal, esquinas, cuadradillo, lleno', () => {
    const nums = CARD.filter(n => n !== FREE).map(Number);
    expect(getWins(CARD, new Set(nums), ALL)).toEqual([
      'Línea Horizontal', 'Línea Vertical', 'Diagonal Descendente', 'Diagonal Ascendente',
      '4 Esquinas', 'Cuadradillo', 'CARTÓN LLENO',
    ]);
  });

  it('una casilla vacía nunca se marca', () => {
    const broken = [...CARD];
    broken[0] = '';
    expect(getWins(broken, called(16, 31, 46, 61), ['horizontal'])).toEqual([]);
  });
});

describe('getRemainingCount', () => {
  it('devuelve el mínimo de números que faltan entre los patrones activos', () => {
    expect(getRemainingCount(CARD, called(3, 18), ['horizontal'])).toBe(2);
    expect(getRemainingCount(CARD, called(), ['corners'])).toBe(4);
    expect(getRemainingCount(CARD, called(), ['full'])).toBe(24);
  });

  it('incluye el cuadradillo (antes se ignoraba)', () => {
    expect(getRemainingCount(CARD, called(32), ['square_2x2'])).toBe(2);
    expect(getRemainingCount(CARD, called(32, 47, 48), ['square_2x2'])).toBe(0);
  });

  it('devuelve 25 sin patrones activos', () => {
    expect(getRemainingCount(CARD, called(1, 2, 3), [])).toBe(25);
  });
});

describe('validateCard', () => {
  it('acepta una tabla correcta', () => {
    expect(isCardValid(CARD)).toBe(true);
  });

  it('marca casillas vacías, fuera de rango y repetidas', () => {
    const bad = [...CARD];
    bad[0] = '';     // vacía
    bad[1] = '15';   // la columna I va de 16 a 30
    bad[6] = '2';    // también fuera de la I
    bad[3] = '50';   // repetido con el 50 de la G
    const errors = validateCard(bad);
    expect(errors[0]).toBe('Vacía');
    expect(errors[1]).toBe('I va de 16 a 30');
    expect(errors[6]).toBe('I va de 16 a 30');
    expect(errors[3]).toBe('Repetido');
    expect(errors[23]).toBe('Repetido');
    expect(isCardValid(bad)).toBe(false);
  });

  it('ignora el centro y rechaza decimales', () => {
    const t = [...CARD];
    t[FREE_INDEX] = '';
    expect(isCardValid(t)).toBe(true);
    t[0] = '1.5';
    expect(validateCard(t)[0]).toBe('B va de 1 a 15');
  });
});

describe('utilidades', () => {
  it('withFreeCenter y emptyCardNumbers dejan el centro libre', () => {
    expect(withFreeCenter(Array(25).fill('x'))[FREE_INDEX]).toBe(FREE);
    const empty = emptyCardNumbers();
    expect(empty).toHaveLength(25);
    expect(empty.filter(n => n === '')).toHaveLength(24);
    expect(empty[FREE_INDEX]).toBe(FREE);
  });

  it('normalizeCardNumbers quita ceros a la izquierda y fija el FREE', () => {
    const t = [...CARD];
    t[0] = '07';
    t[FREE_INDEX] = '';
    const n = normalizeCardNumbers(t);
    expect(n[0]).toBe('7');
    expect(n[FREE_INDEX]).toBe(FREE);
  });

  it('cardLabel usa el nombre o el número fijo de la tabla', () => {
    expect(cardLabel({ name: 'Mamá', number: 3 })).toBe('Mamá');
    expect(cardLabel({ name: '  ', number: 3 })).toBe('Tabla #3');
    expect(cardLabel({ name: '', number: 7 })).toBe('Tabla #7');
  });

  it('nextCardNumber continúa desde el mayor número existente', () => {
    expect(nextCardNumber([])).toBe(1);
    expect(nextCardNumber([{ number: 2 }, { number: 5 }])).toBe(6);
  });

  it('sortCardsByProximity pone primero a quien está más cerca de ganar', () => {
    const a = { id: 1, numbers: CARD };
    const b = { id: 2, numbers: CARD.map((n, i) => (i < 5 ? String(Number(n) + 5) : n)) };
    // Con 1,16,31,46,61 cantados, la tabla a gana la fila 1; la b no
    const sorted = sortCardsByProximity([b, a], called(1, 16, 31, 46, 61), ['horizontal']);
    expect(sorted.map(c => c.id)).toEqual([1, 2]);
  });
});
