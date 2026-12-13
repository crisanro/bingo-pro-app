// Lógica pura del bingo de 75 bolas (5×5, centro libre). Sin React ni navegador.

export const FREE = 'FREE';
export const FREE_INDEX = 12;
export const CARD_SIZE = 25;

export const COLUMN_LETTERS = ['B', 'I', 'N', 'G', 'O'];

export const BINGO_COLUMNS = {
  B: { min: 1, max: 15 },
  I: { min: 16, max: 30 },
  N: { min: 31, max: 45 },
  G: { min: 46, max: 60 },
  O: { min: 61, max: 75 },
};

export const PATTERNS = [
  { id: 'full', name: 'Cartón Lleno', description: 'Todos los números marcados' },
  { id: 'horizontal', name: 'Línea Horizontal', description: 'Cualquier fila completa' },
  { id: 'vertical', name: 'Línea Vertical', description: 'Cualquier columna completa' },
  { id: 'diagonal', name: 'Diagonal', description: 'Cualquier diagonal principal (X)' },
  { id: 'corners', name: '4 Esquinas', description: 'Las cuatro puntas del cartón' },
  { id: 'square_2x2', name: 'Cuadradillo (4 juntos)', description: 'Cualquier bloque de 2x2 números' },
];

export const DEFAULT_PATTERNS = ['full', 'horizontal'];

// Las tablas se guardan por filas: el índice i está en la fila i/5 y la columna i%5
const range5 = [0, 1, 2, 3, 4];
const ROWS = range5.map(r => range5.map(c => r * 5 + c));
const COLS = range5.map(c => range5.map(r => r * 5 + c));
const SQUARES = [0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(c => {
  const i = r * 5 + c;
  return [i, i + 1, i + 5, i + 6];
}));
const ALL_CELLS = Array.from({ length: CARD_SIZE }, (_, i) => i);

// Casillas que completan cada patrón, en el orden en que se reportan las victorias
const PATTERN_SHAPES = [
  ['horizontal', ROWS.map(cells => ({ label: 'Línea Horizontal', cells }))],
  ['vertical', COLS.map(cells => ({ label: 'Línea Vertical', cells }))],
  ['diagonal', [
    { label: 'Diagonal Descendente', cells: [0, 6, 12, 18, 24] },
    { label: 'Diagonal Ascendente', cells: [4, 8, 12, 16, 20] },
  ]],
  ['corners', [{ label: '4 Esquinas', cells: [0, 4, 20, 24] }]],
  ['square_2x2', SQUARES.map(cells => ({ label: 'Cuadradillo', cells }))],
  ['full', [{ label: 'CARTÓN LLENO', cells: ALL_CELLS }]],
];

export const columnLetter = (index) => COLUMN_LETTERS[index % 5];

export const withFreeCenter = (numbers) => numbers.map((n, i) => (i === FREE_INDEX ? FREE : n));

export const emptyCardNumbers = () => withFreeCenter(Array(CARD_SIZE).fill(''));

export const isMarked = (value, called) => value === FREE || called.has(parseInt(value, 10));

const activeShapes = (activePatterns) =>
  PATTERN_SHAPES.filter(([id]) => activePatterns.includes(id)).flatMap(([, shapes]) => shapes);

// Patrones completados por la tabla, sin repetir (p. ej. dos filas = una sola "Línea Horizontal")
export function getWins(numbers, called, activePatterns) {
  const wins = activeShapes(activePatterns)
    .filter(({ cells }) => cells.every(i => isMarked(numbers[i], called)))
    .map(({ label }) => label);
  return [...new Set(wins)];
}

// Mínimo de números que faltan para completar algún patrón activo (0 = ya ganó).
// Sin patrones activos devuelve 25.
export function getRemainingCount(numbers, called, activePatterns) {
  let min = CARD_SIZE;
  for (const { cells } of activeShapes(activePatterns)) {
    const missing = cells.filter(i => !isMarked(numbers[i], called)).length;
    if (missing < min) min = missing;
  }
  return min;
}

// Revisa cada casilla: devuelve 25 mensajes (null = casilla válida)
export function validateCard(numbers) {
  const errors = Array(CARD_SIZE).fill(null);
  const firstIndexOf = new Map();
  numbers.forEach((raw, i) => {
    if (i === FREE_INDEX) return;
    const text = String(raw ?? '').trim();
    if (text === '') {
      errors[i] = 'Vacía';
      return;
    }
    const n = Number(text);
    const letter = columnLetter(i);
    const { min, max } = BINGO_COLUMNS[letter];
    if (!Number.isInteger(n) || n < min || n > max) {
      errors[i] = `${letter} va de ${min} a ${max}`;
      return;
    }
    if (firstIndexOf.has(n)) {
      errors[i] = 'Repetido';
      errors[firstIndexOf.get(n)] = 'Repetido';
    } else {
      firstIndexOf.set(n, i);
    }
  });
  return errors;
}

export const isCardValid = (numbers) => validateCard(numbers).every(e => e === null);

// Deja la tabla lista para guardar: centro FREE y números sin ceros a la izquierda ("07" -> "7")
export const normalizeCardNumbers = (numbers) =>
  numbers.map((n, i) => (i === FREE_INDEX ? FREE : String(Number(String(n).trim()))));

export const cardLabel = (card) => card.name?.trim() || `Tabla #${card.number}`;

export const nextCardNumber = (cards) => cards.reduce((max, c) => Math.max(max, c.number || 0), 0) + 1;

// Ganadores primero, luego los más cercanos a ganar; a igualdad, por orden de creación
export function sortCardsByProximity(cards, called, activePatterns) {
  const remaining = new Map(cards.map(c => [c.id, getRemainingCount(c.numbers, called, activePatterns)]));
  return [...cards].sort((a, b) => (remaining.get(a.id) - remaining.get(b.id)) || (a.id - b.id));
}
