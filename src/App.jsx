import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Plus, Trash2, RotateCcw, Settings, Trophy, Hash, X, CheckCircle2, Camera, Loader2, Sparkles, ChevronRight, MousePointer2, Pencil, Grid2X2, RefreshCw, AlertCircle, Target, Flame } from 'lucide-react';

const getApiKey = () => {
  try {
    return (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GEMINI_API_KEY) 
      || (typeof process !== 'undefined' && process.env && process.env.VITE_GEMINI_API_KEY) 
      || "";
  } catch (e) {
    return "";
  }
};

const apiKey = getApiKey();

const PATTERNS = [
  { id: 'full', name: 'Cartón Lleno', description: 'Todos los números marcados' },
  { id: 'horizontal', name: 'Línea Horizontal', description: 'Cualquier fila completa' },
  { id: 'vertical', name: 'Línea Vertical', description: 'Cualquier columna completa' },
  { id: 'diagonal', name: 'Diagonal', description: 'Cualquier diagonal principal (X)' },
  { id: 'corners', name: '4 Esquinas', description: 'Las cuatro puntas del cartón' },
];

const BINGO_COLUMNS = {
  B: { min: 1, max: 15 },
  I: { min: 16, max: 30 },
  N: { min: 31, max: 45 },
  G: { min: 46, max: 60 },
  O: { min: 61, max: 75 },
};

export default function App() {
  const [cards, setCards] = useState(() => {
    try {
      const saved = localStorage.getItem('bingo_cards');
      return saved ? JSON.parse(saved) : [];
    } catch (e) { return []; }
  });
  
  const [calledNumbers, setCalledNumbers] = useState(() => {
    try {
      const saved = localStorage.getItem('bingo_called_numbers');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch (e) { return new Set(); }
  });

  const [activePatterns, setActivePatterns] = useState(['full', 'horizontal']);
  const [isAddingCard, setIsAddingCard] = useState(false);
  const [editingCardId, setEditingCardId] = useState(null); 
  const [addStep, setAddStep] = useState('choice'); 
  const [quickSelectCol, setQuickSelectCol] = useState(0); 
  const [newCardNumbers, setNewCardNumbers] = useState(Array(25).fill(''));
  const [showSettings, setShowSettings] = useState(false);
  const [showBingoOverlay, setShowBingoOverlay] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const prevWinnersRef = useRef({}); 
  const fileInputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('bingo_cards', JSON.stringify(cards));
  }, [cards]);

  useEffect(() => {
    localStorage.setItem('bingo_called_numbers', JSON.stringify(Array.from(calledNumbers)));
  }, [calledNumbers]);

  // Función para calcular qué tan cerca está una tabla de ganar
  const getCardStatus = (card, called) => {
    const grid = [];
    for (let i = 0; i < 5; i++) grid.push(card.numbers.slice(i * 5, i * 5 + 5));
    const isMarked = (num) => called.has(parseInt(num)) || num === 'FREE';

    let minMissing = Infinity;
    let currentWins = [];

    // Horizontal
    if (activePatterns.includes('horizontal')) {
      for (let r = 0; r < 5; r++) {
        const missing = grid[r].filter(n => !isMarked(n)).length;
        if (missing === 0) currentWins.push('Línea Horizontal');
        minMissing = Math.min(minMissing, missing);
      }
    }
    // Vertical
    if (activePatterns.includes('vertical')) {
      for (let c = 0; c < 5; c++) {
        const col = [0, 1, 2, 3, 4].map(r => grid[r][c]);
        const missing = col.filter(n => !isMarked(n)).length;
        if (missing === 0) currentWins.push('Línea Vertical');
        minMissing = Math.min(minMissing, missing);
      }
    }
    // Diagonal
    if (activePatterns.includes('diagonal')) {
      const d1 = [0, 1, 2, 3, 4].map(i => grid[i][i]);
      const d2 = [0, 1, 2, 3, 4].map(i => grid[i][4 - i]);
      const m1 = d1.filter(n => !isMarked(n)).length;
      const m2 = d2.filter(n => !isMarked(n)).length;
      if (m1 === 0) currentWins.push('Diagonal');
      if (m2 === 0) currentWins.push('Diagonal');
      minMissing = Math.min(minMissing, m1, m2);
    }
    // Corners
    if (activePatterns.includes('corners')) {
      const corners = [grid[0][0], grid[0][4], grid[4][0], grid[4][4]];
      const missing = corners.filter(n => !isMarked(n)).length;
      if (missing === 0) currentWins.push('4 Esquinas');
      minMissing = Math.min(minMissing, missing);
    }
    // Full
    if (activePatterns.includes('full')) {
      const missing = card.numbers.filter(n => !isMarked(n)).length;
      if (missing === 0) currentWins.push('CARTÓN LLENO');
      minMissing = Math.min(minMissing, missing);
    }

    return { 
      missing: minMissing, 
      wins: [...new Set(currentWins)],
      isWinner: currentWins.length > 0 
    };
  };

  // Ordenar tablas por cercanía al bingo
  const sortedCards = useMemo(() => {
    return [...cards].sort((a, b) => {
      const statusA = getCardStatus(a, calledNumbers);
      const statusB = getCardStatus(b, calledNumbers);
      
      // Los ganadores siempre arriba
      if (statusA.isWinner && !statusB.isWinner) return -1;
      if (!statusA.isWinner && statusB.isWinner) return 1;
      
      // Luego por menos números faltantes
      return statusA.missing - statusB.missing;
    });
  }, [cards, calledNumbers, activePatterns]);

  useEffect(() => {
    sortedCards.forEach(card => {
      const status = getCardStatus(card, calledNumbers);
      if (status.isWinner) {
        const prevReasons = prevWinnersRef.current[card.id] || [];
        const newReason = status.wins.find(r => !prevReasons.includes(r));
        if (newReason) {
          setShowBingoOverlay({ 
            name: card.name || `Tabla #${cards.findIndex(x => x.id === card.id) + 1}`, 
            reason: newReason 
          });
        }
      }
    });

    const newWinnersMap = {};
    sortedCards.forEach(c => {
      const status = getCardStatus(c, calledNumbers);
      if (status.isWinner) newWinnersMap[c.id] = status.wins;
    });
    prevWinnersRef.current = newWinnersMap;
  }, [calledNumbers, sortedCards]);

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment' } 
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current.play();
          setCameraActive(true);
        };
      }
    } catch (err) {
      setCameraError("Permiso de cámara denegado o no disponible.");
    }
  };

  const stopCamera = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    setCameraActive(false);
  };

  const saveCard = () => {
    if (editingCardId) {
      setCards(cards.map(c => c.id === editingCardId ? { ...c, numbers: [...newCardNumbers] } : c));
    } else {
      const cardData = { id: Date.now(), name: '', numbers: [...newCardNumbers] };
      cardData.numbers[12] = 'FREE';
      setCards([...cards, cardData]);
    }
    setIsAddingCard(false);
    setEditingCardId(null);
    setAddStep('choice');
    stopCamera();
  };

  const handleQuickSelect = (num) => {
    const nextNumbers = [...newCardNumbers];
    if (nextNumbers.includes(num.toString())) return;
    for (let row = 0; row < 5; row++) {
      const idx = quickSelectCol + (row * 5);
      if (idx === 12) continue;
      if (nextNumbers[idx] === '') {
        nextNumbers[idx] = num.toString();
        break;
      }
    }
    setNewCardNumbers(nextNumbers);
    if ([0,1,2,3,4].every(r => (quickSelectCol + r*5) === 12 || nextNumbers[quickSelectCol + r*5] !== '') && quickSelectCol < 4) {
      setQuickSelectCol(quickSelectCol + 1);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      {/* Notificación de Bingo */}
      {showBingoOverlay && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-indigo-600/90 backdrop-blur-lg p-6" onClick={() => setShowBingoOverlay(null)}>
          <div className="text-center animate-bounce">
            <Trophy className="text-yellow-400 w-24 h-24 mx-auto mb-4" />
            <h2 className="text-6xl font-black text-white mb-2">¡BINGO!</h2>
            <p className="text-2xl text-indigo-100 font-bold">{showBingoOverlay.name}</p>
            <p className="text-xl text-yellow-300 font-black uppercase mt-2">{showBingoOverlay.reason}</p>
            <button className="mt-8 bg-white text-indigo-600 px-8 py-3 rounded-full font-bold shadow-xl">Cerrar</button>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b p-4 sticky top-0 z-40 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-2">
          <div className="bg-indigo-600 p-1.5 rounded-lg text-white"><Trophy size={18}/></div>
          <h1 className="font-black text-lg">Bingo Pro</h1>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setIsAddingCard(true)} className="bg-indigo-600 text-white px-4 py-2 rounded-xl font-bold flex items-center gap-2 shadow-md active:scale-95 transition text-sm">
            <Plus size={16}/> Tabla
          </button>
          <button onClick={() => setShowSettings(true)} className="bg-slate-800 text-white p-2 rounded-xl active:scale-95 transition shadow-md">
            <Settings size={20}/>
          </button>
          <button onClick={() => confirm("¿Reiniciar partida?") && setCalledNumbers(new Set())} className="bg-amber-100 p-2 rounded-xl text-amber-600 active:scale-95 transition">
            <RotateCcw size={20}/>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Panel de Control */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden relative">
            <div className="flex justify-between items-center mb-6">
              <h2 className="font-black text-slate-400 uppercase text-[10px] tracking-widest">Panel de Números</h2>
              <div className="bg-indigo-50 text-indigo-600 text-xs font-black px-3 py-1 rounded-full">{calledNumbers.size}/75</div>
            </div>
            
            <div className="space-y-4">
              {Object.entries(BINGO_COLUMNS).map(([letter, range]) => (
                <div key={letter} className="flex gap-3 items-center">
                  <div className="w-10 h-10 font-black text-white bg-indigo-600 rounded-xl flex items-center justify-center text-sm shadow-sm">{letter}</div>
                  <div className="grid grid-cols-5 gap-1.5 flex-1">
                    {Array.from({ length: 15 }, (_, i) => range.min + i).map(num => (
                      <button
                        key={num}
                        onClick={() => {
                          const next = new Set(calledNumbers);
                          next.has(num) ? next.delete(num) : next.add(num);
                          setCalledNumbers(next);
                        }}
                        className={`h-9 text-xs font-bold rounded-lg transition-all ${calledNumbers.has(num) ? 'bg-indigo-600 text-white shadow-lg scale-110 z-10' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'}`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-900 p-8 rounded-[2rem] text-center shadow-2xl border-4 border-slate-800">
             <span className="text-xs text-slate-500 font-black uppercase tracking-[0.3em] mb-2 block">Último Cantado</span>
             <span className="text-7xl font-black text-white drop-shadow-[0_0_15px_rgba(255,255,255,0.3)]">{Array.from(calledNumbers).pop() || '--'}</span>
          </div>
        </div>

        {/* Tablas Ordenadas */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between px-2">
            <h2 className="font-black text-slate-400 uppercase text-[10px] tracking-widest">Tus Tablas (Ordenadas por prioridad)</h2>
            <div className="flex items-center gap-1 text-[10px] font-black text-indigo-600 bg-indigo-50 px-2 py-1 rounded-md">
              <RefreshCw size={10} className="animate-spin" /> AUTO-ORDENADO
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sortedCards.map((card, idx) => {
              const status = getCardStatus(card, calledNumbers);
              return (
                <div 
                  key={card.id} 
                  className={`p-5 rounded-[2.5rem] border-2 transition-all duration-500 bg-white relative overflow-hidden ${
                    status.isWinner 
                      ? 'border-yellow-400 shadow-[0_0_30px_rgba(250,204,21,0.2)] ring-4 ring-yellow-100 z-20' 
                      : status.missing <= 2 
                        ? 'border-indigo-400 shadow-lg scale-[1.02]' 
                        : 'border-slate-100 shadow-sm opacity-90'
                  }`}
                >
                  {/* Badge de Estatus */}
                  <div className={`absolute top-4 right-4 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-tighter flex items-center gap-1.5 shadow-sm ${
                    status.isWinner ? 'bg-yellow-400 text-yellow-950' : status.missing <= 3 ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {status.isWinner ? (
                      <><Trophy size={12}/> GANADOR: {status.wins[0]}</>
                    ) : (
                      <><Target size={12}/> Faltan: {status.missing}</>
                    )}
                  </div>

                  <div className="mb-4">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">
                      {card.name || `Tabla #${cards.findIndex(c => c.id === card.id) + 1}`}
                    </p>
                    <div className="flex gap-1">
                      <button onClick={() => {setEditingCardId(card.id); setNewCardNumbers([...card.numbers]); setIsAddingCard(true); setAddStep('manual');}} className="p-1.5 text-slate-300 hover:text-indigo-600"><Pencil size={14}/></button>
                      <button onClick={() => setCards(cards.filter(c => c.id !== card.id))} className="p-1.5 text-slate-300 hover:text-red-500"><Trash2 size={14}/></button>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {['B', 'I', 'N', 'G', 'O'].map(l => <div key={l} className="text-center font-black text-slate-200 text-[10px] mb-1">{l}</div>)}
                    {card.numbers.map((n, i) => {
                      const marked = calledNumbers.has(parseInt(n)) || n === 'FREE';
                      return (
                        <div key={i} className={`aspect-square flex items-center justify-center text-sm font-black rounded-2xl transition-all ${
                          marked 
                            ? status.isWinner ? 'bg-yellow-400 text-yellow-950 shadow-md' : 'bg-indigo-600 text-white shadow-md' 
                            : 'bg-slate-50 text-slate-400'
                        }`}>
                          {n === 'FREE' ? <Sparkles size={14} className={status.isWinner ? 'text-yellow-700' : 'text-amber-400'} /> : n}
                        </div>
                      );
                    })}
                  </div>

                  {status.missing === 1 && !status.isWinner && (
                    <div className="mt-4 bg-orange-100 text-orange-600 text-[10px] font-black py-2 rounded-xl text-center uppercase tracking-widest animate-pulse flex items-center justify-center gap-2">
                      <Flame size={12}/> ¡A SOLO UNO DEL BINGO!
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Modales (Mantenidos de la versión anterior pero con estilo mejorado) */}
      {isAddingCard && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-xl z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in duration-200 flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center">
              <h3 className="text-xl font-black text-slate-800">Nueva Tabla</h3>
              <button onClick={() => {setIsAddingCard(false); stopCamera();}} className="p-2 bg-slate-100 rounded-full"><X size={20}/></button>
            </div>
            <div className="p-6 overflow-y-auto">
              {addStep === 'choice' && (
                <div className="space-y-4">
                  <button onClick={() => setAddStep('quick-select')} className="w-full flex items-center gap-4 p-6 rounded-3xl bg-indigo-600 text-white active:scale-95 transition text-left">
                    <MousePointer2 size={24}/>
                    <div><p className="font-bold text-lg">Selección Rápida</p><p className="text-xs opacity-70">Por columnas.</p></div>
                  </button>
                  <button onClick={() => {setAddStep('scan'); startCamera();}} className="w-full flex items-center gap-4 p-6 rounded-3xl border-2 border-slate-100 active:scale-95 transition text-left">
                    <Camera size={24}/>
                    <div><p className="font-bold text-lg">Escanear Cartón</p><p className="text-xs text-slate-400">Usa la cámara e IA.</p></div>
                  </button>
                  <button onClick={() => setAddStep('manual')} className="w-full py-4 text-slate-400 font-bold text-xs uppercase tracking-widest">Ingreso Manual</button>
                </div>
              )}
              {addStep === 'quick-select' && (
                <div>
                   <div className="grid grid-cols-5 gap-1 mb-4">
                    {newCardNumbers.map((n, i) => (
                      <div key={i} className={`aspect-square flex items-center justify-center text-[10px] font-bold rounded-lg ${i % 5 === quickSelectCol ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-50 text-slate-300'}`}>
                        {i === 12 ? '★' : (n || '-')}
                      </div>
                    ))}
                  </div>
                  <p className="text-center font-black text-indigo-600 mb-4">Columna {['B','I','N','G','O'][quickSelectCol]}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {Array.from({ length: 15 }, (_, i) => BINGO_COLUMNS[['B','I','N','G','O'][quickSelectCol]].min + i).map(num => (
                      <button key={num} onClick={() => handleQuickSelect(num)} className="py-3 border-2 border-slate-100 rounded-xl font-bold hover:border-indigo-500">{num}</button>
                    ))}
                  </div>
                  <div className="mt-6 flex gap-2">
                    <button onClick={() => setQuickSelectCol(Math.max(0, quickSelectCol - 1))} className="flex-1 py-3 text-slate-400 font-bold border rounded-2xl">Atrás</button>
                    <button onClick={saveCard} className="flex-[2] bg-indigo-600 text-white font-black rounded-2xl">Guardar</button>
                  </div>
                </div>
              )}
              {addStep === 'manual' && (
                <div>
                  <div className="grid grid-cols-5 gap-2 mb-8">
                    {newCardNumbers.map((n, i) => (
                      i === 12 ? <div key={i} className="aspect-square bg-amber-50 rounded-xl flex items-center justify-center text-[8px] font-black text-amber-500">FREE</div> :
                      <input key={i} type="number" value={n} onChange={e => {
                        const copy = [...newCardNumbers];
                        copy[i] = e.target.value.slice(0, 2);
                        setNewCardNumbers(copy);
                      }} className="w-full aspect-square text-center border-2 border-slate-100 rounded-xl font-bold focus:border-indigo-500 outline-none" />
                    ))}
                  </div>
                  <button onClick={saveCard} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black">GUARDAR TABLA</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl">
            <h3 className="font-black text-xl mb-6 text-slate-800">Patrones de Victoria</h3>
            <div className="space-y-2">
              {PATTERNS.map(p => (
                <button key={p.id} onClick={() => setActivePatterns(prev => prev.includes(p.id) ? prev.filter(i => i !== p.id) : [...prev, p.id])} className={`w-full text-left p-4 rounded-2xl border-2 flex justify-between items-center transition ${activePatterns.includes(p.id) ? 'border-indigo-600 bg-indigo-50' : 'border-slate-100'}`}>
                  <div className="font-bold text-sm">{p.name}</div>
                  {activePatterns.includes(p.id) && <CheckCircle2 className="text-indigo-600" size={20}/>}
                </button>
              ))}
            </div>
            <button onClick={() => setShowSettings(false)} className="w-full mt-8 bg-slate-900 text-white py-4 rounded-2xl font-black uppercase text-xs">Cerrar</button>
          </div>
        </div>
      )}
    </div>
  );
}
