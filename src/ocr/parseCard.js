// Convierte las palabras que reconoce tesseract (texto, confianza y caja) en una tabla 5×5.
// Lógica pura, sin navegador: se prueba en parseCard.test.js.
import { CARD_SIZE, FREE, FREE_INDEX } from '../lib/bingo.js';

// Por debajo de esta confianza (0–100) la casilla se marca como dudosa
export const MIN_CONFIDENCE = 70;

const range5 = [0, 1, 2, 3, 4];

// Columna (0–4) a la que pertenece un número por su rango: B 1–15, I 16–30, N 31–45, G 46–60, O 61–75
export const columnOfValue = (value) => (value >= 1 && value <= 75 ? Math.floor((value - 1) / 15) : -1);

const median = (values) => {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// Recta y = a + b·i por mínimos cuadrados (puntos { i, y }); con un solo punto usa la pendiente dada
const fitLine = (points, fallbackSlope) => {
  if (points.length === 1) return { a: points[0].y - fallbackSlope * points[0].i, b: fallbackSlope };
  const n = points.length;
  const mi = points.reduce((s, p) => s + p.i, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  const sxx = points.reduce((s, p) => s + (p.i - mi) ** 2, 0);
  const sxy = points.reduce((s, p) => s + (p.i - mi) * (p.y - my), 0);
  const b = sxx > 0 ? sxy / sxx : fallbackSlope;
  return { a: my - b * mi, b };
};

const makeToken = (digits, box, confidence, merged) => {
  const value = parseInt(digits, 10);
  return {
    value,
    valid: value >= 1 && value <= 75,
    confidence,
    merged,
    x: (box.x0 + box.x1) / 2,
    y: (box.y0 + box.y1) / 2,
    height: box.y1 - box.y0,
  };
};

// Separa un grupo de dígitos en números de 1–2 cifras. Tesseract a veces junta dos casillas
// vecinas ("1834" = 18 y 34); la caja se reparte en proporción a las cifras.
const splitWord = (digits, bbox, confidence) => {
  if (digits.length <= 2) return [makeToken(digits, bbox, confidence, false)];
  if (digits.length > 4) return [];
  const width = bbox.x1 - bbox.x0;
  const cut = (at) => {
    const xm = bbox.x0 + (width * at) / digits.length;
    return [
      makeToken(digits.slice(0, at), { ...bbox, x1: xm }, confidence, true),
      makeToken(digits.slice(at), { ...bbox, x0: xm }, confidence, true),
    ];
  };
  if (digits.length === 4) return cut(2);
  // 3 cifras: elegir el corte en el que el número de la derecha cae en la columna siguiente
  const options = [cut(1), cut(2)].filter(([left, right]) =>
    left.valid && right.valid && columnOfValue(right.value) === columnOfValue(left.value) + 1);
  return options[0] || [];
};

// Tesseract a veces devuelve una fila entera como una sola "palabra" ("7193452"). Con las cajas
// de cada símbolo se vuelve a separar donde hay un hueco grande entre cifras. La confianza de
// cada trozo es la de su cifra menos segura.
const wordPieces = (word) => {
  const symbols = (word.symbols || []).filter(s => /^\d$/.test(String(s.text || '').trim()) && s.bbox && s.bbox.x1 > s.bbox.x0);
  if (symbols.length < 2) return [{ text: word.text, bbox: word.bbox, confidence: word.confidence ?? 0 }];
  const symbolHeight = median(symbols.map(s => s.bbox.y1 - s.bbox.y0));
  const pieces = [];
  for (const s of [...symbols].sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
    const last = pieces[pieces.length - 1];
    if (last && s.bbox.x0 - last.bbox.x1 <= symbolHeight * 0.5) {
      last.text += s.text.trim();
      last.bbox = {
        x0: Math.min(last.bbox.x0, s.bbox.x0), y0: Math.min(last.bbox.y0, s.bbox.y0),
        x1: Math.max(last.bbox.x1, s.bbox.x1), y1: Math.max(last.bbox.y1, s.bbox.y1),
      };
      last.confidence = Math.min(last.confidence, s.confidence ?? 0);
    } else {
      pieces.push({ text: s.text.trim(), bbox: { ...s.bbox }, confidence: s.confidence ?? 0 });
    }
  }
  return pieces;
};

// Palabras de tesseract → candidatos numéricos con su posición
export function extractTokens(words) {
  const tokens = [];
  for (const word of words) {
    for (const piece of wordPieces(word)) {
      const digits = String(piece.text || '').replace(/\D/g, '');
      const { bbox } = piece;
      if (!digits || !bbox || bbox.x1 <= bbox.x0 || bbox.y1 <= bbox.y0) continue;
      for (const token of splitWord(digits, bbox, piece.confidence)) {
        if (token.value > 0) tokens.push(token);
      }
    }
  }
  // Descartar lo que no tiene el tamaño de los números de la tabla (textos pequeños, manchas)
  const medianHeight = median(tokens.filter(t => t.valid).map(t => t.height));
  if (!Number.isFinite(medianHeight)) return [];
  return tokens.filter(t => t.height >= medianHeight * 0.5 && t.height <= medianHeight * 1.8);
}

// Rejilla uniforme que ocupa toda la imagen (cuando no hay suficientes números para medirla)
export const uniformGrid = (width, height) => ({
  colX: range5.map(c => ((c + 0.5) * width) / 5),
  rowY: range5.map(r => ((r + 0.5) * height) / 5),
  pitchX: width / 5,
  pitchY: height / 5,
});

const nearestIndex = (positions, value, pitch) => {
  let best = -1;
  let bestDistance = Infinity;
  positions.forEach((p, i) => {
    const d = Math.abs(p - value);
    if (d < bestDistance) { best = i; bestDistance = d; }
  });
  return bestDistance <= pitch * 0.6 ? best : -1;
};

// Centros de las 5 columnas: el valor de cada número dice a qué columna pertenece
const findColumns = (tokens) => {
  const points = range5
    .map(c => ({ i: c, xs: tokens.filter(t => t.valid && columnOfValue(t.value) === c).map(t => t.x) }))
    .filter(p => p.xs.length > 0)
    .map(p => ({ i: p.i, y: median(p.xs) }));
  if (points.length < 2) return null;
  const { a, b } = fitLine(points, 0);
  if (!(b > 0)) return null;
  // Si la mediana de una columna se aleja mucho de la recta (lecturas erróneas), se usa la recta
  const colX = range5.map(c => {
    const point = points.find(p => p.i === c);
    const fitted = a + b * c;
    return point && Math.abs(point.y - fitted) <= b * 0.35 ? point.y : fitted;
  });
  return { colX, pitchX: b };
};

// Centros de las 5 filas: se agrupan los números por altura y se eligen las 5 filas que mejor
// encajan con los rangos de columna (así se ignora, por ejemplo, la cabecera "BINGO" mal leída)
const findRows = (tokens, colX, pitchX, imageHeight) => {
  const medianHeight = median(tokens.map(t => t.height));
  const gap = Math.max(medianHeight * 0.6, pitchX * 0.3);
  const sorted = [...tokens].sort((a, b) => a.y - b.y);
  const clusters = [];
  for (const token of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && token.y - last.tokens[last.tokens.length - 1].y <= gap) last.tokens.push(token);
    else clusters.push({ tokens: [token] });
  }
  for (const cluster of clusters) {
    cluster.y = median(cluster.tokens.map(t => t.y));
    // Cada número que encaja con su columna suma entre 0,5 y 1 según la confianza: así, entre dos
    // filas con la misma cantidad de números, gana la de lecturas más seguras (la cabecera "BINGO"
    // leída como "8" suele tener confianza baja)
    cluster.score = cluster.tokens
      .filter(t => t.valid && nearestIndex(colX, t.x, pitchX) === columnOfValue(t.value))
      .reduce((s, t) => s + 0.5 + Math.min(Math.max(t.confidence, 0), 100) / 200, 0);
    cluster.hasN = cluster.tokens.some(t => nearestIndex(colX, t.x, pitchX) === 2);
  }
  const good = clusters.filter(c => c.score > 0);
  if (good.length === 0) return null;

  // Separación entre filas: la mediana de las distancias entre filas consecutivas
  const diffs = good.slice(1).map((c, i) => c.y - good[i].y).filter(d => d > pitchX * 0.4);
  let pitchY = diffs.length ? Math.min(...diffs) : pitchX;
  const nearPitch = diffs.filter(d => d <= pitchY * 1.4);
  if (nearPitch.length) pitchY = median(nearPitch);

  // Índice de fila relativo a la primera fila detectada
  const first = good[0].y;
  const indexed = good.map(c => ({ ...c, index: Math.round((c.y - first) / pitchY) }));
  const span = indexed[indexed.length - 1].index + 1;

  let offset = 0; // fila de la tabla que corresponde al índice 0
  if (span > 5) {
    // Sobran filas: quedarse con las 5 consecutivas con más números coherentes
    let bestScore = -1;
    for (let start = 0; start + 5 <= span; start++) {
      const score = indexed.filter(c => c.index >= start && c.index < start + 5).reduce((s, c) => s + c.score, 0);
      if (score > bestScore) { bestScore = score; offset = -start; }
    }
  } else if (span < 5) {
    // Faltan filas: probar dónde encajan las detectadas (dentro de la imagen y con el centro libre en la N)
    let bestScore = -Infinity;
    for (let o = 0; o + span <= 5; o++) {
      let score = 0;
      for (let row = 0; row < 5; row++) {
        const y = first + (row - o) * pitchY;
        if (y < -pitchY * 0.2 || y > imageHeight + pitchY * 0.2) score -= 5;
      }
      const middle = indexed.find(c => c.index + o === 2);
      if (middle) score += middle.hasN ? -1 : 1;
      if (score > bestScore) { bestScore = score; offset = o; }
    }
  }

  const points = indexed
    .map(c => ({ i: c.index + offset, y: c.y }))
    .filter(p => p.i >= 0 && p.i < 5);
  const { a, b } = fitLine(points, pitchY);
  const step = b > 0 ? b : pitchY;
  const rowY = range5.map(r => {
    const point = points.find(p => p.i === r);
    return point ? point.y : a + step * r;
  });
  return { rowY, pitchY: step };
};

// Calcula la rejilla (centros de filas y columnas) a partir de los números encontrados
export function findGrid(tokens, width, height) {
  const columns = findColumns(tokens);
  if (!columns) return uniformGrid(width, height);
  const rows = findRows(tokens, columns.colX, columns.pitchX, height);
  if (!rows) return uniformGrid(width, height);
  return { ...columns, ...rows };
}

// Coloca cada número en su casilla. Devuelve 25 lecturas { value, confidence, conflict, merged }.
export function assignCells(tokens, grid) {
  const candidates = Array.from({ length: CARD_SIZE }, () => []);
  for (const token of tokens) {
    const col = nearestIndex(grid.colX, token.x, grid.pitchX);
    const row = nearestIndex(grid.rowY, token.y, grid.pitchY);
    if (col < 0 || row < 0) continue;
    candidates[row * 5 + col].push(token);
  }
  return candidates.map((list, index) => {
    if (index === FREE_INDEX || list.length === 0) return null;
    const col = index % 5;
    const fits = (t) => (t.valid && columnOfValue(t.value) === col ? 1 : 0);
    const ranked = [...list].sort((a, b) => fits(b) - fits(a) || b.confidence - a.confidence);
    const best = ranked[0];
    return {
      value: best.value,
      confidence: best.confidence,
      merged: best.merged,
      conflict: ranked.some(t => t.value !== best.value),
    };
  });
}

// ¿Es una lectura buena para esa casilla? (número en el rango de su columna)
export const fitsCell = (reading, index) => Boolean(reading) && columnOfValue(reading.value) === index % 5;

// Combina la lectura de la primera pasada (imagen entera) con la relectura de la casilla sola.
// Si las dos dan el mismo número y cae en el rango de su columna, la casilla queda confirmada.
export function mergeReading(current, retry, index) {
  if (!retry) return current;
  if (!current) return retry;
  const currentFits = fitsCell(current, index);
  const retryFits = fitsCell(retry, index);
  if (retry.value === current.value) {
    return { ...current, confidence: Math.max(current.confidence, retry.confidence), conflict: false, merged: false, confirmed: currentFits };
  }
  if (retryFits && !currentFits) return retry;
  if (currentFits && !retryFits) return current;
  return retry.confidence > current.confidence ? { ...retry, conflict: true } : { ...current, conflict: true };
}

// Resultado final: números para el formulario y qué casillas debe revisar el usuario.
// Dudosa = vacía, fuera del rango de su columna, repetida, con lecturas que no coinciden,
// o leída una sola vez con poca confianza.
export function finalizeCard(readings) {
  const numbers = readings.map((r, i) => (i === FREE_INDEX ? FREE : r ? String(r.value) : ''));
  const counts = new Map();
  numbers.forEach((n, i) => { if (i !== FREE_INDEX && n) counts.set(n, (counts.get(n) || 0) + 1); });
  const doubtful = readings.map((r, i) => {
    if (i === FREE_INDEX) return false;
    if (!r) return true;
    if (!fitsCell(r, i) || r.conflict || counts.get(numbers[i]) > 1) return true;
    return !r.confirmed && (r.merged || r.confidence < MIN_CONFIDENCE);
  });
  return { numbers, doubtful };
}

// Misma rejilla corrida `rows` filas (positivo = hacia abajo)
export const shiftGrid = (grid, rows) => ({ ...grid, rowY: grid.rowY.map(y => y + rows * grid.pitchY) });

// Si toda una fila del borde quedó sin ningún número y la del lado opuesto sí tiene, lo más
// probable es que la rejilla esté corrida una fila (tomó la cabecera o un texto como fila y dejó
// fuera la última). Devuelve hacia dónde correrla (+1 / -1) o 0 si no hace falta.
export function suggestRowShift(readings) {
  const rowCount = (row) => range5.filter(c => row * 5 + c !== FREE_INDEX && readings[row * 5 + c]).length;
  if (rowCount(0) === 0 && rowCount(4) > 0) return 1;
  if (rowCount(4) === 0 && rowCount(0) > 0) return -1;
  return 0;
}

// Primera pasada completa: palabras de tesseract → rejilla + lecturas por casilla
export function parseCard(words, width, height) {
  const tokens = extractTokens(words);
  const grid = findGrid(tokens, width, height);
  const readings = assignCells(tokens, grid);
  return { grid, tokens, readings, ...finalizeCard(readings) };
}
