import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, Download, ImagePlus, Loader2, WifiOff } from 'lucide-react';
import { FREE_INDEX } from '../lib/bingo.js';
import { useCamera } from '../hooks/useCamera.js';
import { downloadOcrAssets, formatMB, getRequiredFiles, isOcrReady, isOcrSupported, resetOcrAssets } from '../ocr/ocrAssets.js';
import { createCardReader } from '../ocr/recognizeCard.js';

// Recorte de la imagen del vídeo que cae dentro del recuadro guía (el vídeo se muestra con object-cover)
function guideCrop(video, box, guide) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const b = box.getBoundingClientRect();
  const g = guide.getBoundingClientRect();
  const scale = Math.max(b.width / vw, b.height / vh);
  const offsetX = (b.width - vw * scale) / 2;
  const offsetY = (b.height - vh * scale) / 2;
  // Un pequeño margen para no cortar los números que tocan el borde del recuadro
  const margin = g.width * 0.04;
  const x = Math.max(0, (g.left - b.left - offsetX - margin) / scale);
  const y = Math.max(0, (g.top - b.top - offsetY - margin) / scale);
  const width = Math.min(vw - x, (g.width + margin * 2) / scale);
  const height = Math.min(vh - y, (g.height + margin * 2) / scale);
  return { x, y, width, height };
}

// Copia el cuadro actual del vídeo, para que la lectura no cambie aunque la cámara se mueva
function snapshot(video, crop) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(crop.width);
  canvas.height = Math.round(crop.height);
  canvas.getContext('2d').drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function loadImageFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* algunos navegadores no aceptan opciones: se prueba con <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const scanLabel = (scan) => {
  if (scan.stage === 'checking') return `Revisando casilla ${scan.current} de ${scan.total}…`;
  return 'Buscando los números…';
};
const scanPercent = (scan) => Math.round((scan.stage === 'checking' ? 0.3 + scan.progress * 0.7 : scan.progress * 0.3) * 100);

function StatusPanel({ icon: Icon, spin, title, children }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center text-white p-8 text-center">
      <Icon className={`w-12 h-12 mb-4 ${spin ? 'animate-spin' : ''}`} />
      {title && <p className="font-black text-xl mb-2 uppercase">{title}</p>}
      {children}
    </div>
  );
}

function ProgressBar({ percent }) {
  return (
    <div className="w-full h-2 bg-white/20 rounded-full overflow-hidden mt-4" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full bg-white rounded-full" style={{ width: `${percent}%` }} />
    </div>
  );
}

// Escáner de tablas: descarga el lector la primera vez (con progreso), luego funciona sin internet.
export default function ScanCard({ onResult, onCancel }) {
  const [setup, setSetup] = useState({ status: 'checking' });
  const [setupAttempt, setSetupAttempt] = useState(0);
  const [engine, setEngine] = useState('idle');
  const [engineAttempt, setEngineAttempt] = useState(0);
  const [scan, setScan] = useState(null);
  const [readError, setReadError] = useState(null);
  const [totalSize, setTotalSize] = useState(null);

  const boxRef = useRef(null);
  const videoRef = useRef(null);
  const guideRef = useRef(null);
  const fileInputRef = useRef(null);
  const readerRef = useRef(null);

  const filesReady = setup.status === 'ready';
  const camera = useCamera(videoRef, filesReady);

  // 1) Comprobar si el lector ya está descargado; si no, descargarlo (o avisar si no hay conexión)
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      if (!isOcrSupported()) {
        setSetup({ status: 'unsupported' });
        return;
      }
      const files = await getRequiredFiles();
      const total = files.reduce((sum, f) => sum + f.size, 0);
      setTotalSize(total);
      if (await isOcrReady()) {
        if (!controller.signal.aborted) setSetup({ status: 'ready' });
        return;
      }
      if (!navigator.onLine) {
        setSetup({ status: 'offline' });
        return;
      }
      setSetup({ status: 'downloading', loaded: 0, total });
      try {
        // Se actualiza la pantalla solo cuando cambia el porcentaje (llegan cientos de trozos)
        let lastPercent = -1;
        await downloadOcrAssets(({ loaded }) => {
          const percent = Math.floor((loaded / total) * 100);
          if (controller.signal.aborted || percent === lastPercent) return;
          lastPercent = percent;
          setSetup({ status: 'downloading', loaded, total });
        }, { signal: controller.signal });
        if (!controller.signal.aborted) setSetup({ status: 'ready' });
      } catch {
        if (!controller.signal.aborted) setSetup({ status: navigator.onLine ? 'download-error' : 'offline' });
      }
    })().catch(() => {
      if (!controller.signal.aborted) setSetup({ status: 'download-error' });
    });
    return () => controller.abort();
  }, [setupAttempt]);

  // 2) Con los archivos listos, preparar el motor de lectura (mientras se abre la cámara)
  useEffect(() => {
    if (!filesReady) return undefined;
    let cancelled = false;
    let reader = null;
    setEngine('loading');
    createCardReader()
      .then((r) => {
        reader = r;
        if (cancelled) { r.close(); return; }
        readerRef.current = r;
        setEngine('ready');
      })
      .catch(() => { if (!cancelled) setEngine('error'); });
    return () => {
      cancelled = true;
      readerRef.current = null;
      reader?.close();
    };
  }, [filesReady, engineAttempt]);

  const retrySetup = () => setSetupAttempt(n => n + 1);

  // Si el motor no arranca, los archivos guardados pueden estar dañados: con conexión se vuelven a bajar
  const retryEngine = async () => {
    if (navigator.onLine) {
      await resetOcrAssets().catch(() => {});
      setSetup({ status: 'checking' });
      retrySetup();
    }
    setEngineAttempt(n => n + 1);
  };

  const runRead = async (source) => {
    const reader = readerRef.current;
    if (!reader) return;
    setReadError(null);
    setScan({ stage: 'reading', progress: 0 });
    try {
      const result = await reader.read(source, step => setScan(step.stage === 'done' ? null : step));
      const found = result.numbers.filter((n, i) => i !== FREE_INDEX && n !== '').length;
      if (found < 5) {
        setReadError('No se encontraron los números. Acerca la tabla para que llene el recuadro, con buena luz y sin reflejos.');
      } else {
        onResult(result);
        return;
      }
    } catch {
      setReadError('No se pudo leer la imagen. Inténtalo de nuevo.');
    }
    setScan(null);
    videoRef.current?.play().catch(() => {});
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const image = snapshot(video, guideCrop(video, boxRef.current, guideRef.current));
    video.pause();
    runRead({ image });
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const image = await loadImageFile(file);
      await runRead({ image });
    } catch {
      setReadError('No se pudo abrir esa imagen. Prueba con otra foto.');
    }
  };

  const canRead = filesReady && engine === 'ready' && !scan;
  const sizeText = totalSize ? formatMB(totalSize) : 'unos 7 MB';

  return (
    <div className="space-y-4">
      <div ref={boxRef} className="relative aspect-[4/5] bg-slate-950 rounded-3xl overflow-hidden shadow-2xl flex flex-col items-center justify-center">
        {filesReady && (
          <>
            <video ref={videoRef} autoPlay playsInline muted className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${camera.status === 'ready' ? 'opacity-100' : 'opacity-0'}`} />
            {camera.status !== 'error' && (
              <>
                <div ref={guideRef} aria-hidden="true" className="absolute left-[10%] right-[10%] top-1/2 -translate-y-1/2 aspect-square rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.55)]" />
                <p className="absolute top-4 inset-x-4 text-center text-white text-xs font-bold">Encuadra solo los 25 números dentro del recuadro</p>
              </>
            )}
            {camera.status === 'error' && (
              <StatusPanel icon={Camera}>
                <p className="text-sm opacity-80">{camera.error}</p>
              </StatusPanel>
            )}
            {engine === 'loading' && !scan && (
              <p className="absolute bottom-4 inset-x-4 text-center text-white text-xs font-bold flex items-center justify-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Preparando el lector…
              </p>
            )}
            {engine === 'error' && (
              <div className="absolute inset-0 bg-slate-950 flex">
                <StatusPanel icon={AlertCircle} title="Error">
                  <p className="text-sm opacity-80">No se pudo iniciar el lector de tablas.</p>
                  <button onClick={retryEngine} className="mt-6 px-6 py-3 bg-white text-slate-900 rounded-2xl font-black text-sm">Reintentar</button>
                </StatusPanel>
              </div>
            )}
            {scan && (
              <div className="absolute inset-0 bg-indigo-600/90 backdrop-blur-md flex" role="status">
                <StatusPanel icon={Loader2} spin title="Leyendo Tabla">
                  <p className="text-sm opacity-80">{scanLabel(scan)}</p>
                  <ProgressBar percent={scanPercent(scan)} />
                </StatusPanel>
              </div>
            )}
          </>
        )}

        {setup.status === 'checking' && <StatusPanel icon={Loader2} spin />}

        {setup.status === 'downloading' && (
          <div className="absolute inset-0 bg-indigo-600 flex" role="status">
            <StatusPanel icon={Download} title="Descargando lector">
              <p className="text-sm opacity-80">Solo se descarga la primera vez. Después el escáner funciona sin internet.</p>
              <ProgressBar percent={Math.round((setup.loaded / setup.total) * 100)} />
              <p className="text-xs font-bold mt-2">
                {formatMB(setup.loaded)} de {formatMB(setup.total)} · {Math.round((setup.loaded / setup.total) * 100)} %
              </p>
            </StatusPanel>
          </div>
        )}

        {setup.status === 'offline' && (
          <StatusPanel icon={WifiOff} title="Sin conexión">
            <p className="text-sm opacity-80">
              Para usar el escáner, la primera vez hay que descargar el lector de tablas ({sizeText}).
              Conéctate a internet e inténtalo de nuevo; después funcionará sin conexión.
            </p>
            <button onClick={retrySetup} className="mt-6 px-6 py-3 bg-white text-slate-900 rounded-2xl font-black text-sm">Reintentar</button>
          </StatusPanel>
        )}

        {setup.status === 'download-error' && (
          <StatusPanel icon={AlertCircle} title="Error">
            <p className="text-sm opacity-80">No se pudo descargar el lector de tablas. Revisa tu conexión e inténtalo de nuevo.</p>
            <button onClick={retrySetup} className="mt-6 px-6 py-3 bg-white text-slate-900 rounded-2xl font-black text-sm">Reintentar</button>
          </StatusPanel>
        )}

        {setup.status === 'unsupported' && (
          <StatusPanel icon={AlertCircle} title="No disponible">
            <p className="text-sm opacity-80">
              El escáner no funciona en este navegador o en esta dirección (necesita https).
              Puedes agregar la tabla con Selección Rápida o Ingreso Manual.
            </p>
          </StatusPanel>
        )}
      </div>

      {readError && <p role="alert" className="text-xs font-bold text-red-500 text-center">{readError}</p>}

      {filesReady && (
        <div className="flex gap-2">
          <button onClick={capture} disabled={!canRead || camera.status !== 'ready'} className="flex-1 bg-indigo-600 disabled:bg-slate-300 text-white py-4 rounded-2xl font-black shadow-lg flex items-center justify-center gap-2 active:scale-95 transition"><Camera size={20}/> CAPTURAR</button>
          <button onClick={() => fileInputRef.current?.click()} disabled={!canRead} aria-label="Subir foto" title="Subir foto" className="p-4 bg-slate-100 disabled:opacity-50 text-slate-600 rounded-2xl active:scale-95"><ImagePlus size={24}/></button>
          <input type="file" ref={fileInputRef} onChange={handleFile} className="hidden" accept="image/*" />
        </div>
      )}
      <button onClick={onCancel} className="w-full py-2 text-slate-400 font-bold text-[10px] uppercase tracking-widest">Cancelar</button>
    </div>
  );
}
