import React, { Suspense, lazy, useState } from 'react';
import { Camera, Loader2, MousePointer2, X } from 'lucide-react';
import { BINGO_COLUMNS, COLUMN_LETTERS, FREE_INDEX, emptyCardNumbers, validateCard, withFreeCenter } from '../lib/bingo.js';

// El escáner (y tesseract.js) se carga solo al abrirlo; el service worker lo deja guardado para usarlo sin conexión
const ScanCard = lazy(() => import('./ScanCard.jsx'));

const RANGES_HINT = 'B 1–15, I 16–30, N 31–45, G 46–60, O 61–75';

// Crear o editar una tabla: selección rápida por columnas, escáner (cámara o foto) o ingreso manual.
// La tabla solo se guarda si está completa, sin repetidos y con cada número en el rango de su columna.
export default function AddCardModal({ initialNumbers, isEditing, onSave, onClose }) {
  const [step, setStep] = useState('choice');
  const [numbers, setNumbers] = useState(() => (initialNumbers ? withFreeCenter(initialNumbers) : emptyCardNumbers()));
  const [quickSelectCol, setQuickSelectCol] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  // Casillas que el escáner no leyó con seguridad (se resaltan en ámbar hasta que el usuario las toque)
  const [doubtful, setDoubtful] = useState(() => Array(25).fill(false));

  const errors = validateCard(numbers);
  const errorCount = errors.filter(Boolean).length;
  const emptyCount = errors.filter(e => e === 'Vacía').length;
  const doubtfulCount = doubtful.filter(Boolean).length;

  // El escáner rellena la tabla y se pasa al ingreso manual para revisarla
  const handleScanResult = (result) => {
    setNumbers(withFreeCenter(result.numbers));
    setDoubtful(result.doubtful.map((d, i) => i !== FREE_INDEX && d));
    setShowErrors(false);
    setStep('manual');
  };

  const save = () => {
    if (errorCount > 0) {
      setShowErrors(true);
      return;
    }
    onSave(numbers);
  };

  // Pone el número en la primera casilla libre de la columna activa y avanza de columna al llenarla
  const handleQuickSelect = (num) => {
    const next = [...numbers];
    if (next.includes(num.toString())) return;
    for (let row = 0; row < 5; row++) {
      const idx = quickSelectCol + row * 5;
      if (idx === FREE_INDEX) continue;
      if (next[idx] === '') {
        next[idx] = num.toString();
        break;
      }
    }
    setNumbers(next);
    const columnFull = [0, 1, 2, 3, 4].every(r => (quickSelectCol + r * 5) === FREE_INDEX || next[quickSelectCol + r * 5] !== '');
    if (columnFull && quickSelectCol < 4) setQuickSelectCol(quickSelectCol + 1);
  };

  // Tocar una casilla de la vista previa la borra y activa su columna
  const handleQuickCellTap = (index) => {
    if (index === FREE_INDEX) return;
    setQuickSelectCol(index % 5);
    if (numbers[index] !== '') {
      const next = [...numbers];
      next[index] = '';
      setNumbers(next);
    }
  };

  const setManualValue = (index, value) => {
    const next = [...numbers];
    next[index] = value.slice(0, 2);
    setNumbers(next);
    if (doubtful[index]) setDoubtful(doubtful.map((d, i) => (i === index ? false : d)));
  };

  const errorMessage = showErrors && errorCount > 0 && (
    step === 'quick-select' && emptyCount === errorCount
      ? `Faltan ${emptyCount} ${emptyCount === 1 ? 'número' : 'números'} para completar la tabla.`
      : `Revisa las casillas en rojo: no pueden quedar vacías ni repetirse, y cada columna tiene su rango (${RANGES_HINT}).`
  );

  return (
    <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-xl z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-[2.5rem] w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white sticky top-0 z-10">
          <div>
            <h3 className="text-xl font-black text-slate-800">{isEditing ? 'Editar Tabla' : 'Agregar Tabla'}</h3>
            <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-wider">{step === 'scan' ? 'Escaneo con Cámara' : 'Selecciona método'}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="p-2 bg-slate-100 rounded-full"><X size={20}/></button>
        </div>

        <div className="p-6 overflow-y-auto">
          {step === 'choice' && (
            <div className="space-y-4">
              <button onClick={() => setStep('quick-select')} className="w-full flex items-center gap-4 p-6 rounded-3xl bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95 transition text-left">
                <div className="bg-white/20 p-3 rounded-2xl"><MousePointer2 size={24}/></div>
                <div><p className="font-bold text-lg leading-tight">Selección Rápida</p><p className="text-xs opacity-70">Pulsa los números por columnas.</p></div>
              </button>
              <button onClick={() => setStep('scan')} className="w-full flex items-center gap-4 p-6 rounded-3xl border-2 border-slate-100 hover:border-indigo-200 active:scale-95 transition text-left">
                <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600"><Camera size={24}/></div>
                <div><p className="font-bold text-lg text-slate-800 leading-tight">Usar Cámara</p><p className="text-xs text-slate-400">Escanea la tabla con la cámara o una foto.</p></div>
              </button>
              <button onClick={() => setStep('manual')} className="w-full py-4 text-slate-400 font-bold text-xs uppercase tracking-[0.2em] hover:text-indigo-600 transition">Ingreso Manual</button>
            </div>
          )}

          {step === 'scan' && (
            <Suspense fallback={<div className="aspect-[4/5] bg-slate-950 rounded-3xl flex items-center justify-center text-white"><Loader2 className="w-12 h-12 animate-spin" /></div>}>
              <ScanCard onResult={handleScanResult} onCancel={() => setStep('choice')} />
            </Suspense>
          )}

          {step === 'quick-select' && (
            <div>
              <div className="grid grid-cols-5 gap-1 mb-6 bg-slate-50 p-2 rounded-2xl border">
                {numbers.map((n, i) => {
                  // Aquí una casilla vacía es lo normal mientras se llena: solo se marcan números inválidos
                  const invalid = showErrors && errors[i] && errors[i] !== 'Vacía' ? errors[i] : null;
                  const active = i % 5 === quickSelectCol;
                  const color = invalid
                    ? 'bg-red-50 text-red-500 border-2 border-red-300'
                    : active ? 'bg-indigo-100 text-indigo-700 border-2 border-indigo-200' : 'bg-white text-slate-300';
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleQuickCellTap(i)}
                      disabled={i === FREE_INDEX}
                      aria-label={i === FREE_INDEX ? 'Casilla libre' : `Columna ${COLUMN_LETTERS[i % 5]}, ${n ? `número ${n}, tocar para borrar` : 'vacía'}`}
                      title={invalid || undefined}
                      className={`aspect-square flex items-center justify-center text-[10px] font-bold rounded-lg ${color}`}
                    >
                      {i === FREE_INDEX ? '★' : (n || '-')}
                    </button>
                  );
                })}
              </div>
              {errorMessage && <p role="alert" className="-mt-3 mb-4 text-xs font-bold text-red-500 text-center">{errorMessage}</p>}
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: 15 }, (_, i) => BINGO_COLUMNS[COLUMN_LETTERS[quickSelectCol]].min + i).map(num => (
                  <button key={num} onClick={() => handleQuickSelect(num)} disabled={numbers.includes(num.toString())} className="py-3 border-2 rounded-xl font-bold bg-white">{num}</button>
                ))}
              </div>
              <div className="mt-6 flex gap-2">
                <button onClick={() => setQuickSelectCol(Math.max(0, quickSelectCol - 1))} className="flex-1 py-3 text-slate-400 font-bold border rounded-2xl">Atrás</button>
                <button onClick={save} className="flex-[2] bg-indigo-600 text-white font-black rounded-2xl shadow-lg">Confirmar</button>
              </div>
            </div>
          )}

          {step === 'manual' && (
            <div>
              {doubtfulCount > 0 && (
                <p role="status" className="mb-4 text-xs font-bold text-amber-600 text-center">
                  Revisa {doubtfulCount === 1 ? 'la casilla' : `las ${doubtfulCount} casillas`} en ámbar: el escáner no está seguro de {doubtfulCount === 1 ? 'ella' : 'ellas'}.
                </p>
              )}
              <div className="grid grid-cols-5 gap-2 mb-8">
                {numbers.map((n, i) => {
                  if (i === FREE_INDEX) {
                    return <div key={i} className="aspect-square bg-amber-50 rounded-xl flex items-center justify-center text-[8px] font-black text-amber-500">FREE</div>;
                  }
                  const invalid = showErrors && errors[i];
                  const color = invalid
                    ? 'border-red-300 bg-red-50 text-red-600'
                    : doubtful[i] ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-slate-100';
                  return (
                    <input
                      key={i}
                      type="number"
                      inputMode="numeric"
                      value={n}
                      onChange={e => setManualValue(i, e.target.value)}
                      aria-label={`Columna ${COLUMN_LETTERS[i % 5]}, fila ${Math.floor(i / 5) + 1}`}
                      aria-invalid={invalid ? true : undefined}
                      title={invalid || (doubtful[i] ? 'Lectura dudosa: revísala' : undefined)}
                      data-doubtful={doubtful[i] ? 'true' : undefined}
                      className={`w-full aspect-square text-center border-2 rounded-xl font-bold focus:border-indigo-500 outline-none ${color}`}
                    />
                  );
                })}
              </div>
              {errorMessage && <p role="alert" className="-mt-4 mb-4 text-xs font-bold text-red-500 text-center">{errorMessage}</p>}
              <button onClick={save} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black shadow-lg">GUARDAR</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
