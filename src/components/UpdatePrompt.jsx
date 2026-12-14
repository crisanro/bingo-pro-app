import React from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { X } from 'lucide-react';

// Cada cuánto se busca una versión nueva mientras la app está abierta
const UPDATE_CHECK_MS = 60 * 60 * 1000;

// Registra el service worker y avisa cuando la app queda lista sin conexión
// o cuando hay una versión nueva. El estado del juego vive en IndexedDB (o localStorage),
// así que actualizar (recargar) no pierde tablas ni números cantados.
export default function UpdatePrompt() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      setInterval(() => {
        if (navigator.onLine) registration.update();
      }, UPDATE_CHECK_MS);
    },
  });

  if (!offlineReady && !needRefresh) return null;

  const close = () => {
    setOfflineReady(false);
    setNeedRefresh(false);
  };

  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 left-4 right-4 sm:left-auto sm:w-96 z-[90] bg-slate-900 text-white rounded-2xl shadow-2xl p-4 flex items-center gap-3">
      <div className="flex-1">
        <p className="font-black text-sm">{needRefresh ? 'Nueva versión disponible' : 'Lista para usar sin conexión'}</p>
        <p className="text-xs text-slate-400">
          {needRefresh ? 'Actualiza para usar la última versión. Tus tablas se conservan.' : 'Bingo Pro ya funciona aunque no tengas internet.'}
        </p>
      </div>
      {needRefresh && (
        <button onClick={() => updateServiceWorker(true)} className="bg-indigo-600 px-4 py-2 rounded-xl font-black text-xs uppercase tracking-widest active:scale-95 transition">
          Actualizar
        </button>
      )}
      <button onClick={close} aria-label="Cerrar aviso" className="p-1.5 text-slate-400 hover:text-white rounded-lg transition">
        <X size={18} />
      </button>
    </div>
  );
}
