// Plugin de Vite: sirve desde el propio dominio los archivos que tesseract.js necesita
// (worker, core WASM y datos del idioma inglés), en /tesseract/<versión>/.
// - En build los emite a dist/ (no se guardan copias en el repo).
// - En desarrollo los sirve directamente desde node_modules.
// - Expone a la app la lista de archivos y sus tamaños como __OCR_ASSETS__.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkgDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
const pkgVersion = (name) => require(`${name}/package.json`).version;

// Variantes del core solo-LSTM (oem 1): el navegador elige una según soporte de SIMD
const CORE_VARIANTS = {
  relaxedsimd: 'tesseract-core-relaxedsimd-lstm.wasm.js',
  simd: 'tesseract-core-simd-lstm.wasm.js',
  basic: 'tesseract-core-lstm.wasm.js',
};

export function getOcrAssets() {
  const tesseractDir = pkgDir('tesseract.js');
  const coreDir = pkgDir('tesseract.js-core');
  const langDir = pkgDir('@tesseract.js-data/eng');
  const version = `${pkgVersion('tesseract.js')}-core${pkgVersion('tesseract.js-core')}-eng${pkgVersion('@tesseract.js-data/eng')}`;
  const base = `/tesseract/${version}/`;

  const files = [
    { key: 'worker', name: 'worker.min.js', src: path.join(tesseractDir, 'dist', 'worker.min.js') },
    ...Object.entries(CORE_VARIANTS).map(([variant, name]) => ({ key: `core-${variant}`, name, src: path.join(coreDir, name) })),
    // Se sirve comprimido (2,9 MB en vez de 5,2 MB); tesseract lo detecta por sus bytes iniciales y lo descomprime
    { key: 'lang', name: 'eng.traineddata.gz', src: path.join(langDir, '4.0.0_best_int', 'eng.traineddata.gz') },
  ].map(f => ({ ...f, url: base + f.name, size: fs.statSync(f.src).size }));

  return { version, base, files };
}

export default function tesseractAssets() {
  const assets = getOcrAssets();
  const byUrl = new Map(assets.files.map(f => [f.url, f]));

  return {
    name: 'bingo-tesseract-assets',

    config() {
      const forApp = {
        version: assets.version,
        base: assets.base,
        files: Object.fromEntries(assets.files.map(f => [f.key, { url: f.url, size: f.size }])),
      };
      return { define: { __OCR_ASSETS__: JSON.stringify(forApp) } };
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = byUrl.get((req.url || '').split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', file.name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.setHeader('Content-Length', String(file.size));
        fs.createReadStream(file.src).pipe(res);
      });
    },

    generateBundle() {
      for (const file of assets.files) {
        this.emitFile({ type: 'asset', fileName: file.url.slice(1), source: fs.readFileSync(file.src) });
      }
    },
  };
}
