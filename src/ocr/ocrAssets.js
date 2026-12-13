// Descarga bajo demanda de los archivos del escáner (tesseract.js) y su caché local.
// Los archivos se guardan en el Cache API ('bingo-ocr'), no en el precache del service worker:
// así no se descargan hasta que el usuario abre el escáner, y después funcionan sin internet
// aunque el service worker todavía no controle la página.
import { relaxedSimd, simd } from 'wasm-feature-detect';

// Lo define vite/tesseract-assets.js: { version, base, files: { clave: { url, size } } }
export const OCR_ASSETS = __OCR_ASSETS__;
export const OCR_CACHE = 'bingo-ocr';

let variantPromise = null;

// Variante del core que puede usar este navegador (la más rápida disponible)
export function pickCoreVariant() {
  if (!variantPromise) {
    variantPromise = (async () => {
      if (await relaxedSimd()) return 'relaxedsimd';
      if (await simd()) return 'simd';
      return 'basic';
    })().catch(() => 'basic');
  }
  return variantPromise;
}

// Los tres archivos que necesita este dispositivo: worker, core e idioma
export async function getRequiredFiles() {
  const variant = await pickCoreVariant();
  return ['worker', `core-${variant}`, 'lang'].map(key => ({ key, ...OCR_ASSETS.files[key] }));
}

// El escáner necesita Cache API (solo existe en HTTPS o localhost), Web Workers y WebAssembly
export const isOcrSupported = () =>
  typeof window !== 'undefined' && 'caches' in window && typeof Worker !== 'undefined' && typeof WebAssembly === 'object';

export async function isOcrReady() {
  if (!isOcrSupported()) return false;
  const cache = await caches.open(OCR_CACHE);
  const files = await getRequiredFiles();
  const found = await Promise.all(files.map(f => cache.match(f.url)));
  return found.every(Boolean);
}

export const formatMB = (bytes) => `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB`;

// Descarga y guarda lo que falte. onProgress recibe { loaded, total } en bytes.
// signal (AbortSignal) permite cancelar la descarga si el usuario cierra el escáner.
export async function downloadOcrAssets(onProgress = () => {}, { signal } = {}) {
  const cache = await caches.open(OCR_CACHE);
  const files = await getRequiredFiles();
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const loadedByUrl = new Map(files.map(f => [f.url, 0]));
  const report = () => {
    // Si el servidor comprime al vuelo, el tamaño real puede variar un poco: nunca pasar del 100 %
    const loaded = files.reduce((sum, f) => sum + Math.min(loadedByUrl.get(f.url), f.size), 0);
    onProgress({ loaded, total });
  };

  await Promise.all(files.map(async (file) => {
    if (await cache.match(file.url)) {
      loadedByUrl.set(file.url, file.size);
      report();
      return;
    }
    const response = await fetch(file.url, { signal });
    if (!response.ok) throw new Error(`No se pudo descargar ${file.url} (${response.status})`);

    const chunks = [];
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loadedByUrl.set(file.url, loadedByUrl.get(file.url) + value.byteLength);
        report();
      }
    } else {
      chunks.push(new Uint8Array(await response.arrayBuffer()));
    }
    const type = file.url.endsWith('.js') ? 'text/javascript' : 'application/octet-stream';
    const blob = new Blob(chunks, { type });
    await cache.put(file.url, new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(blob.size) } }));
    loadedByUrl.set(file.url, file.size);
    report();
  }));

  await removeOldVersions(cache);
  // Pide al navegador que no borre estos datos cuando le falte espacio (puede negarse)
  try { await navigator.storage?.persist?.(); } catch { /* sin efecto si no se concede */ }
}

// Borra todo lo descargado (para volver a bajarlo si los archivos guardados fallan)
export const resetOcrAssets = () => caches.delete(OCR_CACHE);

// Borra archivos de versiones anteriores de tesseract (cambian de carpeta al actualizar)
async function removeOldVersions(cache) {
  const keys = await cache.keys();
  await Promise.all(keys
    .filter(request => !new URL(request.url).pathname.startsWith(OCR_ASSETS.base))
    .map(request => cache.delete(request)));
}

// Devuelve URLs blob: de los archivos guardados, para cargarlos sin depender de la red
// ni del service worker. Hay que llamar a revoke() cuando el worker ya los haya cargado.
export async function getCachedAssetUrls() {
  const cache = await caches.open(OCR_CACHE);
  const files = await getRequiredFiles();
  const blobs = await Promise.all(files.map(async (f) => {
    const response = await cache.match(f.url);
    if (!response) throw new Error('Faltan archivos del escáner');
    return response.blob();
  }));
  const urls = blobs.map(blob => URL.createObjectURL(blob));
  const [worker, core, lang] = urls;
  return { worker, core, lang, revoke: () => urls.forEach(url => URL.revokeObjectURL(url)) };
}
