import { useEffect, useState } from 'react';

const cameraErrorMessage = (err) => {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'No hay permiso para usar la cámara. Actívalo en el navegador o usa «Subir foto».';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No se encontró una cámara. Usa «Subir foto».';
    case 'NotReadableError':
    case 'AbortError':
      return 'La cámara está ocupada por otra app. Ciérrala e inténtalo de nuevo, o usa «Subir foto».';
    default:
      return 'No se pudo abrir la cámara. Usa «Subir foto».';
  }
};

// Abre la cámara trasera en el <video> indicado mientras enabled sea true, y la apaga al salir.
// status: 'off' | 'starting' | 'ready' | 'error'
export function useCamera(videoRef, enabled) {
  const [state, setState] = useState({ status: 'off', error: null });

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'off', error: null });
      return undefined;
    }
    let stream = null;
    let cancelled = false;
    const video = videoRef.current;
    setState({ status: 'starting', error: null });

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState({ status: 'error', error: 'Este navegador no permite usar la cámara aquí. Usa «Subir foto».' });
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        // Si el usuario salió mientras se pedía permiso, apagar la cámara que acaba de abrirse
        if (cancelled || !video) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        video.srcObject = stream;
        if (video.readyState < 1) {
          await new Promise(resolve => video.addEventListener('loadedmetadata', resolve, { once: true }));
        }
        await video.play().catch(() => {});
        if (!cancelled) setState({ status: 'ready', error: null });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', error: cameraErrorMessage(err) });
      }
    })();

    return () => {
      cancelled = true;
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    };
  }, [enabled, videoRef]);

  return state;
}
