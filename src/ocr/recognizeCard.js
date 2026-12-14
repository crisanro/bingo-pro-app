// Lee una tabla de bingo de una imagen con tesseract.js, sin internet: los archivos salen de
// la caché local (ver ocrAssets.js). Primero lee la imagen entera (para ubicar la rejilla) y luego
// relee cada casilla por separado; las lecturas que no coinciden quedan marcadas como dudosas.
import { createWorker, PSM } from 'tesseract.js';
import { getCachedAssetUrls } from './ocrAssets.js';
import { FREE_INDEX } from '../lib/bingo.js';
import { assignCells, finalizeCard, fitsCell, mergeReading, parseCard, shiftGrid, suggestRowShift } from './parseCard.js';

const DIGIT_HEIGHT = 36; // alto de las cifras (px) con el que mejor lee tesseract
const PROBE_SIZE = 1200; // tamaño para medir las cifras antes de reescalar
const FALLBACK_SIZE = 600; // lado mayor si no se pudo medir (tabla ocupando la imagen)
const MIN_SIZE = 300;
const MAX_SIZE = 2400;
const CELL_SCALES = [1, 0.7, 1.4]; // escalas para releer una casilla que no encaja

// Prepara el lector. onProgress(0–1) informa la carga del motor.
// onDebug (opcional, para pruebas) recibe la imagen procesada, las palabras y las lecturas.
export async function createCardReader(onProgress = () => {}, { onDebug } = {}) {
  const assets = await getCachedAssetUrls();
  let onRecognize = null; // avance de la lectura en curso (lo usa readCard)
  let worker;
  try {
    worker = await createWorker('eng', 1, {
      workerPath: assets.worker,
      workerBlobURL: false,
      // tesseract carga ese archivo exacto si la ruta termina en "js"; el fragmento no afecta a la URL blob:
      corePath: `${assets.core}#.js`,
      // Pide `${langPath}/eng.traineddata.gz`: con el fragmento, la URL blob: sigue siendo la del idioma
      langPath: `${assets.lang}#`,
      gzip: true,
      cacheMethod: 'none',
      logger: (m) => {
        if (m.status === 'initializing api') onProgress(m.progress);
        if (m.status === 'recognizing text' && onRecognize) onRecognize(m.progress);
      },
      errorHandler: () => {},
    });
  } finally {
    assets.revoke();
  }
  await worker.setParameters({
    tessedit_char_whitelist: '0123456789',
    user_defined_dpi: '300',
  });

  // Una lectura a la vez: el worker procesa los trabajos en orden
  let busy = Promise.resolve();
  const read = (source, onStep = () => {}) => {
    const run = busy.then(async () => {
      onRecognize = (p) => onStep({ stage: 'reading', progress: p });
      try {
        return await readCard(worker, source, onStep, onDebug);
      } finally {
        onRecognize = null;
      }
    });
    busy = run.catch(() => {});
    return run;
  };

  return { read, close: () => worker.terminate() };
}

// source: { image, crop? }; image es una imagen, canvas o ImageBitmap; crop { x, y, width, height } en px
async function readCard(worker, { image, crop }, onStep, onDebug) {
  const { canvas, digitHeight } = preprocess(image, crop);
  onStep({ stage: 'reading', progress: 0 });

  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  const parsed = parseCard(collectWords(data), canvas.width, canvas.height);

  const cells = onDebug ? [] : null;
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  let grid = parsed.grid;
  let readings = await readCells(worker, canvas, grid, parsed.readings, digitHeight, onStep, cells);

  // Red de seguridad: si una fila del borde quedó vacía, probar la rejilla corrida una fila y
  // quedarse con la que encuentra más números (evita leer todas las filas corridas sin avisar)
  const shift = suggestRowShift(readings);
  if (shift) {
    const shifted = shiftGrid(grid, shift);
    const edgeY = shifted.rowY[shift > 0 ? 4 : 0];
    if (edgeY > 0 && edgeY < canvas.height) {
      const shiftedReadings = await readCells(worker, canvas, shifted, assignCells(parsed.tokens, shifted), digitHeight, onStep, cells);
      if (countFound(shiftedReadings) > countFound(readings)) {
        grid = shifted;
        readings = shiftedReadings;
      }
    }
  }
  onStep({ stage: 'done', progress: 1 });
  const result = finalizeCard(readings);
  onDebug?.({ canvas, words: collectWords(data), parsed, grid, readings, cells, result });
  return result;
}

const countFound = (readings) => readings.filter((r, i) => i !== FREE_INDEX && r).length;

// Segunda pasada: cada casilla se recorta y se lee sola (modo bloque, el que mejor lee una casilla
// aislada). Si coincide con la primera lectura, la casilla queda confirmada. Si la lectura no
// encaja (fuera del rango de la columna o con otra cantidad de cifras que las que se ven en el
// recorte), se reintenta a otras escalas: tesseract a veces pierde una cifra a un tamaño y no a otro.
async function readCells(worker, canvas, grid, firstReadings, digitHeight, onStep, cells) {
  const readings = [...firstReadings];
  const retry = readings.map((r, i) => i).filter(i => i !== FREE_INDEX);
  for (let k = 0; k < retry.length; k++) {
    const index = retry[k];
    onStep({ stage: 'checking', progress: k / retry.length, current: k + 1, total: retry.length });
    const { canvas: cell, expectedDigits, digits } = cropCell(canvas, grid, index, digitHeight);
    const plausible = (attempt) => attempt && fitsCell(attempt, index)
      && (expectedDigits === null || String(attempt.value).length === expectedDigits);
    let cellReading = null;
    if (cell) {
      for (const scale of CELL_SCALES) {
        const { data: cellData } = await worker.recognize(scaleCanvas(cell, scale), {}, { blocks: true, text: false });
        const attempt = bestCellReading(collectWords(cellData));
        cells?.push({ index, scale, expectedDigits, canvas: cell, text: attempt ? String(attempt.value) : '' });
        if (plausible(attempt)) { cellReading = attempt; break; }
        cellReading = cellReading || attempt;
      }
    }
    // Se ven dos cifras pero ninguna lectura las trae ("11" leído como "1"): leer cada cifra sola
    if (digits && !plausible(cellReading)) {
      const attempt = await readDigitByDigit(worker, digits);
      cells?.push({ index, scale: 'cifras', expectedDigits, canvas: cell, text: attempt ? String(attempt.value) : '' });
      if (plausible(attempt)) cellReading = attempt;
    }
    let merged = mergeReading(readings[index], cellReading, index);
    // Si en la casilla se ven más (o menos) cifras que las del número leído ("11" leído como "1"
    // en las dos pasadas), no se da por confirmada aunque las lecturas coincidan
    if (merged && expectedDigits && String(merged.value).length !== expectedDigits) {
      merged = { ...merged, conflict: true, confirmed: false };
    }
    readings[index] = merged;
  }
  return readings;
}

// Lee cada cifra recortada por separado y las une ("1" + "1" = 11)
async function readDigitByDigit(worker, digitCanvases) {
  let text = '';
  let confidence = 100;
  for (const digit of digitCanvases) {
    const { data } = await worker.recognize(digit, {}, { blocks: true, text: false });
    const read = collectWords(data)
      .map(w => ({ digits: String(w.text || '').replace(/\D/g, ''), confidence: w.confidence ?? 0 }))
      .filter(w => w.digits);
    if (read.length !== 1 || read[0].digits.length !== 1) return null;
    text += read[0].digits;
    confidence = Math.min(confidence, read[0].confidence);
  }
  const value = parseInt(text, 10);
  return value > 0 ? { value, confidence, conflict: false, merged: false } : null;
}

const collectWords = (data) => {
  const words = [];
  for (const block of data.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) words.push(...(line.words || []));
    }
  }
  return words;
};

// En una casilla recortada se espera un solo número de 1–2 cifras (a veces llega partido en dos palabras)
const bestCellReading = (words) => {
  const parts = words
    .map(w => ({ digits: String(w.text || '').replace(/\D/g, ''), confidence: w.confidence ?? 0 }))
    .filter(w => w.digits);
  const digits = parts.map(w => w.digits).join('');
  if (digits.length < 1 || digits.length > 2 || parseInt(digits, 10) === 0) return null;
  return { value: parseInt(digits, 10), confidence: Math.min(...parts.map(w => w.confidence)), conflict: false, merged: false };
};

const sourceSize = (image) => ({
  width: image.videoWidth || image.naturalWidth || image.width,
  height: image.videoHeight || image.naturalHeight || image.height,
});

// Dibuja el área reducida en pasos de a la mitad. Safari reduce de una sola vez sin suavizar,
// y así el ruido de la foto sobrevive como puntos sueltos; por pasos, todos los navegadores
// promedian los píxeles igual. Los lienzos intermedios no pasan de MAX_STEP_PIXELS (iOS limita
// el tamaño de los canvas).
const MAX_STEP_PIXELS = 12e6;
function drawArea(ctx, image, area, width, height) {
  const steps = [];
  let w = width;
  let h = height;
  while (w * 2 < area.width && h * 2 < area.height && w * 2 * h * 2 <= MAX_STEP_PIXELS) {
    w *= 2;
    h *= 2;
    steps.unshift({ w, h });
  }
  let src = image;
  let from = area;
  for (const step of steps) {
    const canvas = document.createElement('canvas');
    canvas.width = step.w;
    canvas.height = step.h;
    const stepCtx = canvas.getContext('2d');
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(src, from.x, from.y, from.width, from.height, 0, 0, step.w, step.h);
    src = canvas;
    from = { x: 0, y: 0, width: step.w, height: step.h };
  }
  ctx.drawImage(src, from.x, from.y, from.width, from.height, 0, 0, width, height);
}

// Suavizado 3×3: quita el grano de la foto antes del umbral (igual en todos los navegadores)
function smooth3(gray, width, height) {
  const out = new Float32Array(gray.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1); const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1); const x1 = Math.min(width - 1, x + 1);
      let sum = 0;
      for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) sum += gray[yy * width + xx];
      out[y * width + x] = sum / ((y1 - y0 + 1) * (x1 - x0 + 1));
    }
  }
  return out;
}

// Dibuja el área a la escala dada y la pasa a blanco y negro (1 = tinta)
function binarizeAt(image, area, scale, windowHalf) {
  const width = Math.max(1, Math.round(area.width * scale));
  const height = Math.max(1, Math.round(area.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  drawArea(ctx, image, area, width, height);
  const px = ctx.getImageData(0, 0, width, height).data;
  let gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  }
  gray = smooth3(gray, width, height);
  const black = adaptiveThreshold(gray, width, height, windowHalf ?? Math.round(Math.min(width, height) / 16));
  // Texto claro sobre fondo oscuro: invertir
  let blackCount = 0;
  for (let i = 0; i < black.length; i++) blackCount += black[i];
  if (blackCount > black.length / 2) {
    for (let i = 0; i < black.length; i++) black[i] = black[i] ? 0 : 1;
  }
  return { canvas, ctx, black, width, height };
}

// Prepara la imagen para tesseract:
// 1) blanco y negro con umbral adaptativo (tolera sombras y luz desigual);
// 2) reescala para que las cifras midan ~DIGIT_HEIGHT px (tesseract falla con cifras muy grandes o muy chicas);
// 3) borra las líneas largas de la rejilla.
function preprocess(image, crop) {
  const full = sourceSize(image);
  const area = crop || { x: 0, y: 0, width: full.width, height: full.height };
  const longSide = Math.max(area.width, area.height);

  const probeScale = Math.min(1, PROBE_SIZE / longSide);
  let pass = binarizeAt(image, area, probeScale);
  const digitHeight = estimateDigitHeight(pass.black, pass.width, pass.height);
  const wanted = digitHeight
    ? probeScale * (DIGIT_HEIGHT / digitHeight)
    : FALLBACK_SIZE / longSide; // sin cifras claras: se supone que la tabla ocupa casi toda la imagen
  const scale = Math.min(Math.max(wanted, MIN_SIZE / longSide), MAX_SIZE / longSide, 4);
  pass = binarizeAt(image, area, scale, Math.round(DIGIT_HEIGHT * 1.5));
  // Alto de las cifras ya reescaladas (si se pudo medir), para reconocerlas al recortar casillas
  const finalDigitHeight = digitHeight ? digitHeight * (scale / probeScale) : null;

  const { canvas, ctx, black, width, height } = pass;
  removeLongLines(black, width, height, Math.round(DIGIT_HEIGHT * 3.5));
  const out = ctx.createImageData(width, height);
  for (let i = 0; i < black.length; i++) {
    const v = black[i] ? 0 : 255;
    out.data[i * 4] = v; out.data[i * 4 + 1] = v; out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return { canvas, digitHeight: finalDigitHeight };
}

// Manchas de tinta conectadas: etiqueta por píxel y caja de cada mancha
function labelComponents(black, width, height) {
  const labels = new Int32Array(width * height);
  const boxes = [];
  const stack = [];
  for (let start = 0; start < black.length; start++) {
    if (!black[start] || labels[start]) continue;
    const label = boxes.length + 1;
    const box = { x0: width, y0: height, x1: 0, y1: 0, area: 0 };
    labels[start] = label;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop();
      const x = p % width;
      const y = (p - x) / width;
      box.area++;
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
      if (x > 0 && black[p - 1] && !labels[p - 1]) { labels[p - 1] = label; stack.push(p - 1); }
      if (x < width - 1 && black[p + 1] && !labels[p + 1]) { labels[p + 1] = label; stack.push(p + 1); }
      if (y > 0 && black[p - width] && !labels[p - width]) { labels[p - width] = label; stack.push(p - width); }
      if (y < height - 1 && black[p + width] && !labels[p + width]) { labels[p + width] = label; stack.push(p + width); }
    }
    boxes.push(box);
  }
  return { labels, boxes };
}

// Altura típica de las cifras: la altura más repetida entre las manchas de tinta con forma de carácter
function estimateDigitHeight(black, width, height) {
  const { boxes } = labelComponents(black, width, height);
  const maxH = Math.min(width, height) / 6;
  const heights = boxes
    .map(b => ({ w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1, area: b.area }))
    .filter(b => b.h >= 8 && b.h <= maxH && b.w <= b.h * 1.2 && b.w >= b.h * 0.08 && b.area >= b.w * b.h * 0.12)
    .map(b => b.h)
    .sort((a, b) => a - b);
  if (heights.length < 6) return null;
  // Grupo de alturas parecidas (hasta un 30 % de diferencia) con más manchas: las cifras de la tabla
  let best = { count: 0, from: 0, to: 0 };
  for (let i = 0, j = 0; i < heights.length; i++) {
    while (j < heights.length && heights[j] <= heights[i] * 1.3) j++;
    if (j - i > best.count) best = { count: j - i, from: i, to: j };
  }
  if (best.count < 6) return null;
  return heights[Math.floor((best.from + best.to - 1) / 2)];
}

// Umbral de Bradley: un píxel es tinta si es bastante más oscuro que el promedio de su entorno
function adaptiveThreshold(gray, width, height, windowHalf) {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + rowSum;
    }
  }
  const half = Math.max(8, windowHalf);
  const black = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half); const y1 = Math.min(height, y + half + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half); const x1 = Math.min(width, x + half + 1);
      const sum = integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1]
        - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      black[y * width + x] = gray[y * width + x] < mean * 0.82 ? 1 : 0;
    }
  }
  return black;
}

// Las líneas de la rejilla son tramos de tinta mucho más largos que cualquier cifra
function removeLongLines(black, width, height, minRun) {
  const erase = [];
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const ink = x < width && black[y * width + x];
      if (ink && start < 0) start = x;
      if (!ink && start >= 0) {
        if (x - start >= minRun) for (let k = start; k < x; k++) erase.push(y * width + k);
        start = -1;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      const ink = y < height && black[y * width + x];
      if (ink && start < 0) start = y;
      if (!ink && start >= 0) {
        if (y - start >= minRun) for (let k = start; k < y; k++) erase.push(k * width + x);
        start = -1;
      }
    }
  }
  for (const i of erase) black[i] = 0;
}

// Recorta una casilla quedándose solo con su número: busca, en una ventana algo mayor que la
// casilla, las manchas con tamaño de cifra más cercanas al centro (así tolera que la rejilla
// estimada esté un poco corrida o la tabla girada) y descarta líneas, bordes y casillas vecinas.
function cropCell(source, grid, index, digitHeight) {
  const col = index % 5;
  const row = Math.floor(index / 5);
  const pitch = Math.min(grid.pitchX, grid.pitchY);
  const W = Math.max(1, Math.round(grid.pitchX * 1.5));
  const H = Math.max(1, Math.round(grid.pitchY * 1.5));
  const win = document.createElement('canvas');
  win.width = W;
  win.height = H;
  const winCtx = win.getContext('2d', { willReadFrequently: true });
  winCtx.fillStyle = '#fff';
  winCtx.fillRect(0, 0, W, H);
  winCtx.drawImage(source, Math.round(grid.colX[col] - W / 2), Math.round(grid.rowY[row] - H / 2), W, H, 0, 0, W, H);

  const px = winCtx.getImageData(0, 0, W, H).data;
  const black = new Uint8Array(W * H);
  for (let i = 0; i < black.length; i++) black[i] = px[i * 4] < 128 ? 1 : 0;
  const { labels, boxes } = labelComponents(black, W, H);

  const dh = digitHeight || pitch * 0.4;
  const glyphs = boxes
    .map((b, i) => ({ ...b, label: i + 1, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 }))
    .filter(b => b.h >= dh * 0.55 && b.h <= dh * 1.7 && b.w <= b.h * 2.6 && b.w >= 2
      && b.x0 > 0 && b.y0 > 0 && b.x1 < W - 1 && b.y1 < H - 1);
  const centerDistance = (b) => Math.hypot((b.x0 + b.x1) / 2 - W / 2, (b.y0 + b.y1) / 2 - H / 2);
  const seed = glyphs.sort((a, b) => centerDistance(a) - centerDistance(b))[0];

  // Sin cifra cerca del centro: casilla vacía (o ilegible)
  if (!seed || centerDistance(seed) > pitch * 0.55) return { canvas: null, expectedDigits: 0 };

  // Juntar las cifras del mismo número: en la misma línea y pegadas a las ya elegidas
  const group = [seed];
  const box = { x0: seed.x0, y0: seed.y0, x1: seed.x1, y1: seed.y1 };
  let added = true;
  while (added) {
    added = false;
    for (const g of glyphs) {
      if (group.includes(g)) continue;
      const overlap = Math.min(box.y1, g.y1) - Math.max(box.y0, g.y0);
      const gap = Math.max(g.x0 - box.x1, box.x0 - g.x1);
      if (overlap >= Math.min(g.h, box.y1 - box.y0) * 0.5 && gap <= dh * 0.6) {
        group.push(g);
        box.x0 = Math.min(box.x0, g.x0); box.y0 = Math.min(box.y0, g.y0);
        box.x1 = Math.max(box.x1, g.x1); box.y1 = Math.max(box.y1, g.y1);
        added = true;
      }
    }
  }

  const pad = Math.round(dh);
  const canvas = renderGlyphs(labels, W, group, box, pad);
  // Cifras que se ven: una mancha por cifra (si una mancha es ancha, pueden ser dos cifras pegadas)
  const wideBlob = group.some(g => g.w > g.h * 1.1);
  const expectedDigits = !wideBlob && group.length <= 2 ? group.length : null;
  // Con dos cifras, también cada una por separado (para releerlas si la lectura pierde una)
  const digits = expectedDigits === 2
    ? [...group].sort((a, b) => a.x0 - b.x0).map(g => renderGlyphs(labels, W, [g], g, pad))
    : null;
  return { canvas, expectedDigits, digits };
}

// Copia en negro sobre blanco solo las manchas indicadas, dentro de la caja y con un margen
function renderGlyphs(labels, W, glyphs, box, pad) {
  const keep = new Set(glyphs.map(g => g.label));
  const out = document.createElement('canvas');
  out.width = box.x1 - box.x0 + 1 + pad * 2;
  out.height = box.y1 - box.y0 + 1 + pad * 2;
  const ctx = out.getContext('2d');
  const data = ctx.createImageData(out.width, out.height);
  data.data.fill(255);
  for (let y = box.y0; y <= box.y1; y++) {
    for (let x = box.x0; x <= box.x1; x++) {
      if (!keep.has(labels[y * W + x])) continue;
      const o = ((y - box.y0 + pad) * out.width + (x - box.x0 + pad)) * 4;
      data.data[o] = 0; data.data[o + 1] = 0; data.data[o + 2] = 0;
    }
  }
  ctx.putImageData(data, 0, 0);
  return out;
}

function scaleCanvas(source, scale) {
  if (scale === 1) return source;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
