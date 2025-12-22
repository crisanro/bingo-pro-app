import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, RotateCcw, Settings, Trophy, Hash, X, CheckCircle2, Camera, Loader2, Sparkles, ChevronRight, MousePointer2, Pencil, Grid2X2, RefreshCw, AlertCircle } from 'lucide-react';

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
  { id: 'square_2x2', name: 'Cuadradillo (4 juntos)', description: 'Cualquier bloque de 2x2 números' },
];

const BINGO_COLUMNS = {
  B: { min: 1, max: 15 },
  I: { min: 16, max: 30 },
  N: { min: 31, max: 45 },
  G: { min: 46, max: 60 },
  O: { min: 61, max: 75 },
};

export default function App() {
  // PERSISTENCIA DE TABLAS
  const [cards, setCards] = useState(() => {
    try {
      const saved = localStorage.getItem('bingo_cards');
      return saved ? JSON.parse(saved) : [];
    } catch (e) { return []; }
  });
  
  // PERSISTENCIA DE NÚMEROS CANTADOS (Nuevo)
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
  const [winners, setWinners] = useState([]);
  const [showBingoOverlay, setShowBingoOverlay] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  
  // Cámara en vivo
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const prevWinnersRef = useRef({}); 
  const fileInputRef = useRef(null);

  // Guardar tablas cuando cambian
  useEffect(() => {
    localStorage.setItem('bingo_cards', JSON.stringify(cards));
  }, [cards]);

  // Guardar números cantados cuando cambian
  useEffect(() => {
    localStorage.setItem('bingo_called_numbers', JSON.stringify(Array.from(calledNumbers)));
  }, [calledNumbers]);

  const checkWinner = (card, called) => {
    const wins = [];
    const grid = [];
    for (let i = 0; i < 5; i++) grid.push(card.numbers.slice(i * 5, i * 5 + 5));
    const isMarked = (num) => called.has(parseInt(num)) || num === 'FREE';

    if (activePatterns.includes('horizontal')) {
      for (let r = 0; r < 5; r++) if (grid[r].every(isMarked)) wins.push('Línea Horizontal');
    }
    if (activePatterns.includes('vertical')) {
      for (let c = 0; c < 5; c++) if ([0, 1, 2, 3, 4].every(r => isMarked(grid[r][c]))) wins.push('Línea Vertical');
    }
    if (activePatterns.includes('diagonal')) {
      if ([0, 1, 2, 3, 4].every(i => isMarked(grid[i][i]))) wins.push('Diagonal Descendente');
      if ([0, 1, 2, 3, 4].every(i => isMarked(grid[i][4 - i]))) wins.push('Diagonal Ascendente');
    }
    if (activePatterns.includes('corners')) {
      if (isMarked(grid[0][0]) && isMarked(grid[0][4]) && isMarked(grid[4][0]) && isMarked(grid[4][4])) wins.push('4 Esquinas');
    }
    if (activePatterns.includes('square_2x2')) {
      let foundSquare = false;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          if (isMarked(grid[r][c]) && isMarked(grid[r][c+1]) && isMarked(grid[r+1][c]) && isMarked(grid[r+1][c+1])) {
            foundSquare = true;
            break;
          }
        }
        if (foundSquare) break;
      }
      if (foundSquare) wins.push('Cuadradillo');
    }
    if (activePatterns.includes('full')) {
      if (card.numbers.every(isMarked)) wins.push('CARTÓN LLENO');
    }
    return [...new Set(wins)];
  };

  useEffect(() => {
    const currentWinnersData = cards.map(c => ({ 
      id: c.id, 
      reasons: checkWinner(c, calledNumbers),
      name: c.name || `Tabla #${cards.findIndex(x => x.id === c.id) + 1}`
    })).filter(w => w.reasons.length > 0);
    
    let alertFound = null;

    currentWinnersData.forEach(winner => {
      const prevReasons = prevWinnersRef.current[winner.id] || [];
      const newReason = winner.reasons.find(r => !prevReasons.includes(r));
      if (newReason) alertFound = { name: winner.name, reason: newReason };
    });

    if (alertFound) setShowBingoOverlay(alertFound);

    const newWinnersMap = {};
    currentWinnersData.forEach(w => { newWinnersMap[w.id] = w.reasons; });
    prevWinnersRef.current = newWinnersMap;
    setWinners(currentWinnersData);
  }, [calledNumbers, cards, activePatterns]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
    setCameraError(null);
  };

  const startCamera = async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } 
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current.play().catch(e => console.error("Error auto-play:", e));
          setCameraActive(true);
        };
      }
    } catch (err) {
      console.error("Error cámara:", err);
      setCameraError("No se pudo acceder a la cámara. Verifica los permisos.");
      setCameraActive(false);
    }
  };

  const resetAddModal = () => {
    stopCamera();
    setNewCardNumbers(Array(25).fill(''));
    setAddStep('choice');
    setIsAddingCard(false);
    setEditingCardId(null);
    setQuickSelectCol(0);
  };

  const openAddModal = () => {
    resetAddModal();
    setIsAddingCard(true);
  };

  const openEditModal = (card) => {
    setEditingCardId(card.id);
    setNewCardNumbers([...card.numbers]);
    setAddStep('choice');
    setIsAddingCard(true);
  };

  const saveCard = () => {
    if (editingCardId) {
      setCards(cards.map(c => c.id === editingCardId ? { ...c, numbers: [...newCardNumbers] } : c));
    } else {
      const cardData = { id: Date.now(), name: '', numbers: [...newCardNumbers] };
      cardData.numbers[12] = 'FREE';
      setCards([...cards, cardData]);
    }
    resetAddModal();
  };

  const processImage = async (base64Data) => {
    setIsScanning(true);
    const prompt = "Analiza este cartón de bingo (1-75). Devuelve un JSON estrictamente así: { 'numbers': [25 elementos] }. La fila 1 son B,I,N,G,O. El centro es 'FREE' o null.";
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: "image/png", data: base64Data } }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      const data = await response.json();
      const result = JSON.parse(data.candidates[0].content.parts[0].text);
      if (result.numbers) {
        setNewCardNumbers(result.numbers.map((n, i) => i === 12 ? '' : (n || '').toString()));
        setAddStep('manual');
        stopCamera();
      }
    } catch (err) { 
      console.error(err); 
    } finally { 
      setIsScanning(false); 
    }
  };

  const handleCapture = () => {
    if (videoRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const base64Data = canvas.toDataURL('image/png').split(',')[1];
      processImage(base64Data);
    }
  };

  const handleFileUpload = (event) => {
    const file = event.target.files[0];
    if (!file || !apiKey) return;
    const reader = new FileReader();
    reader.onload = (e) => processImage(e.target.result.split(',')[1]);
    reader.readAsDataURL(file);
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
    if ([0, 1, 2, 3, 4].every(r => (quickSelectCol + r*5) === 12 || nextNumbers[quickSelectCol + r*5] !== '') && quickSelectCol < 4) {
      setQuickSelectCol(quickSelectCol + 1);
    }
  };

  const updateCardName = (id, newName) => {
    setCards(cards.map(c => c.id === id ? { ...c, name: newName } : c));
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 pb-20">
      {/* Overlay de Bingo */}
      {showBingoOverlay && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-indigo-600/95 backdrop-blur-md px-6" onClick={() => setShowBingoOverlay(null)}>
          <div className="text-center animate-in zoom-in duration-300">
            <Trophy className="text-yellow-300 w-32 h-32 mx-auto mb-6 drop-shadow-lg" />
            <h2 className="text-7xl font-black text-white mb-2 drop-shadow-xl">¡BINGO!</h2>
            <div className="bg-white/10 rounded-2xl p-6 backdrop-blur-sm border border-white/20">
              <p className="text-2xl text-white font-bold mb-2">{showBingoOverlay.name}</p>
              <p className="text-xl text-yellow-300 font-black uppercase tracking-widest">{showBingoOverlay.reason}</p>
            </div>
            <button className="mt-8 bg-white text-indigo-600 px-12 py-4 rounded-full font-black text-xl shadow-2xl active:scale-95 transition hover:bg-indigo-50">¡GRITAR BINGO!</button>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b p-4 sticky top-0 z-40 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-2">
          <div className="bg-indigo-600 p-1.5 rounded-lg text-white"><Trophy size={20}/></div>
          <h1 className="font-bold text-lg tracking-tight hidden sm:block">Bingo Pro</h1>
        </div>
        <div className="flex gap-2">
          <button onClick={openAddModal} className="bg-indigo-600 text-white px-3 py-2 rounded-xl font-bold flex items-center gap-2 shadow-lg active:scale-95 transition text-xs sm:text-sm">
            <Plus size={16}/> <span className="hidden sm:inline">Nueva Tabla</span>
          </button>
          <button onClick={() => setShowSettings(true)} className="bg-slate-800 text-white px-3 py-2 rounded-xl font-bold flex items-center gap-2 active:scale-95 transition text-xs sm:text-sm shadow-md">
            <Settings size={16}/> <span className="hidden sm:inline">Reglas</span>
          </button>
          <button onClick={() => { if(confirm("¿Seguro que quieres borrar la partida?")) setCalledNumbers(new Set()); }} className="bg-amber-100 p-2 rounded-xl text-amber-600 active:scale-95 transition" title="Reiniciar Partida"><RotateCcw size={20}/></button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Panel de Números Cantados */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white p-5 rounded-[2rem] border border-slate-200 shadow-sm">
            <div className="flex justify-between items-center mb-4">
              <h2 className="font-black text-slate-800 uppercase text-[10px] tracking-widest">Panel de Números</h2>
              <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg">{calledNumbers.size} / 75</span>
            </div>
            <div className="space-y-3">
              {Object.entries(BINGO_COLUMNS).map(([letter, range]) => (
                <div key={letter} className="flex gap-2 items-center">
                  <div className="w-8 h-8 font-black text-indigo-600 bg-indigo-50 rounded-xl flex items-center justify-center text-xs">{letter}</div>
                  <div className="grid grid-cols-5 gap-1 flex-1">
                    {Array.from({ length: 15 }, (_, i) => range.min + i).map(num => (
                      <button
                        key={num}
                        onClick={() => {
                          const next = new Set(calledNumbers);
                          next.has(num) ? next.delete(num) : next.add(num);
                          setCalledNumbers(next);
                        }}
                        className={`h-8 text-[11px] font-bold rounded-lg transition-all ${calledNumbers.has(num) ? 'bg-indigo-600 text-white shadow-md scale-105' : 'bg-slate-50 text-slate-400 hover:bg-slate-100'}`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-slate-900 p-6 rounded-[2rem] text-center shadow-xl">
             <span className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mb-2 block">Último Cantado</span>
             <span className="text-6xl font-black text-white leading-none">{Array.from(calledNumbers).pop() || '--'}</span>
          </div>
        </div>

        {/* Listado de Tablas */}
        <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
          {cards.length === 0 ? (
            <div className="col-span-full py-20 text-center bg-white rounded-[2rem] border-2 border-dashed border-slate-200">
               <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300"><Plus size={32}/></div>
               <p className="text-slate-500 font-medium mb-4">No hay tablas todavía</p>
               <button onClick={openAddModal} className="text-indigo-600 font-bold underline-offset-4 hover:underline">Agregar mi primera tabla</button>
            </div>
          ) : (
            cards.map((card, idx) => {
              const wins = checkWinner(card, calledNumbers);
              const isWinner = wins.length > 0;
              return (
                <div key={card.id} className={`p-5 rounded-[2rem] border-2 transition-all bg-white relative ${isWinner ? 'border-green-500 bg-green-50/20 ring-4 ring-green-100' : 'border-slate-100 shadow-sm'}`}>
                  <div className="flex justify-between items-start mb-4 gap-2">
                    <input type="text" value={card.name || `Tabla #${idx + 1}`} onChange={(e) => updateCardName(card.id, e.target.value)} className="text-xs font-black text-slate-500 uppercase tracking-widest bg-transparent border-b border-transparent focus:border-indigo-500 outline-none w-full" />
                    <div className="flex gap-1 shrink-0">
                      <button onClick={() => openEditModal(card)} className="p-1.5 text-slate-300 hover:text-indigo-500 hover:bg-indigo-50 rounded-lg transition"><Pencil size={16}/></button>
                      <button onClick={() => { if(confirm("¿Eliminar tabla?")) setCards(cards.filter(c => c.id !== card.id)); }} className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition"><Trash2 size={16}/></button>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {['B', 'I', 'N', 'G', 'O'].map(l => <div key={l} className="text-center font-black text-indigo-200 text-[10px] mb-1">{l}</div>)}
                    {card.numbers.map((n, i) => {
                      const marked = calledNumbers.has(parseInt(n)) || n === 'FREE';
                      return (
                        <div key={i} className={`aspect-square flex items-center justify-center text-sm font-bold rounded-2xl transition-all ${marked ? 'bg-indigo-600 text-white shadow-lg scale-95 ring-2 ring-indigo-200' : 'bg-slate-50 text-slate-600'}`}>
                          {n === 'FREE' ? <Sparkles size={16} className="text-amber-400" /> : n}
                        </div>
                      );
                    })}
                  </div>

                  {isWinner && (
                    <div className="mt-4 bg-green-500 text-white text-[10px] font-black py-2 rounded-xl text-center uppercase tracking-widest animate-pulse flex items-center justify-center gap-2">
                      <CheckCircle2 size={14}/> {wins[0]}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* Modal Nueva Tabla (Cámara/QuickSelect/Manual) */}
      {isAddingCard && (
        <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-xl z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200 flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white sticky top-0 z-10">
              <div>
                <h3 className="text-xl font-black text-slate-800">{editingCardId ? 'Editar Tabla' : 'Agregar Tabla'}</h3>
                <p className="text-[10px] text-indigo-600 font-bold uppercase tracking-wider">{addStep === 'scan' ? 'Escaneo con Cámara' : 'Selecciona método'}</p>
              </div>
              <button onClick={resetAddModal} className="p-2 bg-slate-100 rounded-full"><X size={20}/></button>
            </div>

            <div className="p-6 overflow-y-auto">
              {addStep === 'choice' && (
                <div className="space-y-4">
                  <button onClick={() => setAddStep('quick-select')} className="w-full flex items-center gap-4 p-6 rounded-3xl bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95 transition text-left">
                    <div className="bg-white/20 p-3 rounded-2xl"><MousePointer2 size={24}/></div>
                    <div><p className="font-bold text-lg leading-tight">Selección Rápida</p><p className="text-xs opacity-70">Pulsa los números por columnas.</p></div>
                  </button>

                  <button onClick={() => { setAddStep('scan'); startCamera(); }} className="w-full flex items-center gap-4 p-6 rounded-3xl border-2 border-slate-100 hover:border-indigo-200 active:scale-95 transition text-left">
                    <div className="bg-indigo-50 p-3 rounded-2xl text-indigo-600"><Camera size={24}/></div>
                    <div><p className="font-bold text-lg text-slate-800 leading-tight">Usar Cámara</p><p className="text-xs text-slate-400">Escaneo inteligente con IA.</p></div>
                  </button>

                  <button onClick={() => setAddStep('manual')} className="w-full py-4 text-slate-400 font-bold text-xs uppercase tracking-[0.2em] hover:text-indigo-600 transition">Ingreso Manual Tradicional</button>
                </div>
              )}

              {addStep === 'scan' && (
                <div className="space-y-4">
                  <div className="relative aspect-[4/5] bg-slate-950 rounded-3xl overflow-hidden shadow-2xl flex flex-col items-center justify-center">
                    <video ref={videoRef} autoPlay playsInline muted className={`w-full h-full object-cover transition-opacity duration-500 ${cameraActive ? 'opacity-100' : 'opacity-0'}`} />
                    {cameraActive && !isScanning && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-3/4 h-3/4 border-2 border-white/20 border-dashed rounded-2xl" />
                      </div>
                    )}
                    {!cameraActive && !cameraError && !isScanning && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-white/50 space-y-4">
                        <Loader2 className="animate-spin" size={32} />
                        <p className="text-[10px] font-bold uppercase tracking-widest">Iniciando Cámara...</p>
                      </div>
                    )}
                    {cameraError && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8 bg-slate-900 text-white">
                        <AlertCircle className="text-red-400 mb-4" size={48} />
                        <p className="font-bold mb-2 text-sm">{cameraError}</p>
                        <button onClick={startCamera} className="bg-white text-slate-900 px-6 py-2 rounded-full font-bold text-xs">Reintentar</button>
                      </div>
                    )}
                    {isScanning && (
                      <div className="absolute inset-0 bg-indigo-600/90 backdrop-blur-md flex flex-col items-center justify-center text-white p-8 text-center animate-in fade-in">
                        <Loader2 className="w-12 h-12 animate-spin mb-4" />
                        <p className="font-black text-xl mb-2 uppercase">Leyendo Cartón</p>
                        <p className="text-xs opacity-80 leading-relaxed">Gemini está procesando la imagen...</p>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <button onClick={handleCapture} disabled={!cameraActive || isScanning} className="flex-1 bg-indigo-600 disabled:bg-slate-300 text-white py-4 rounded-2xl font-black shadow-lg flex items-center justify-center gap-2 active:scale-95 transition">
                      <Camera size={20}/> CAPTURAR
                    </button>
                    <button onClick={() => fileInputRef.current?.click()} className="p-4 bg-slate-100 text-slate-600 rounded-2xl active:scale-95"><Plus size={24}/></button>
                    <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept="image/*" />
                  </div>
                  <button onClick={() => { stopCamera(); setAddStep('choice'); }} className="w-full py-2 text-slate-400 font-bold text-[10px] uppercase tracking-widest">Cancelar</button>
                  <canvas ref={canvasRef} className="hidden" />
                </div>
              )}

              {addStep === 'quick-select' && (
                <div>
                  <div className="grid grid-cols-5 gap-1 mb-6 bg-slate-50 p-2 rounded-2xl border">
                    {newCardNumbers.map((n, i) => (
                      <div key={i} className={`aspect-square flex items-center justify-center text-[10px] font-bold rounded-lg ${i % 5 === quickSelectCol ? 'bg-indigo-100 text-indigo-700 border-2 border-indigo-200' : 'bg-white text-slate-300'}`}>
                        {i === 12 ? '★' : (n || '-')}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {Array.from({ length: 15 }, (_, i) => BINGO_COLUMNS[['B','I','N','G','O'][quickSelectCol]].min + i).map(num => {
                      const isSelected = newCardNumbers.includes(num.toString());
                      return (
                        <button key={num} onClick={() => handleQuickSelect(num)} disabled={isSelected} className={`py-3 border-2 rounded-xl font-bold transition ${isSelected ? 'bg-slate-100 text-slate-300' : 'bg-white border-slate-200 hover:border-indigo-500'}`}>{num}</button>
                      );
                    })}
                  </div>
                  <div className="mt-6 flex gap-2">
                    <button onClick={() => setQuickSelectCol(Math.max(0, quickSelectCol - 1))} className="flex-1 py-3 text-slate-400 font-bold border rounded-2xl">Atrás</button>
                    <button onClick={saveCard} className="flex-[2] bg-indigo-600 text-white font-black rounded-2xl shadow-lg">Confirmar Tabla</button>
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
                  <button onClick={saveCard} className="w-full bg-indigo-600 text-white py-4 rounded-2xl font-black shadow-lg">GUARDAR TABLA</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Reglas */}
      {showSettings && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl">
            <h3 className="font-black text-xl mb-6 text-slate-800 tracking-tight">Reglas de Juego</h3>
            <div className="space-y-2">
              {PATTERNS.map(p => (
                <button key={p.id} onClick={() => setActivePatterns(prev => prev.includes(p.id) ? prev.filter(i => i !== p.id) : [...prev, p.id])} className={`w-full text-left p-4 rounded-2xl border-2 flex justify-between items-center transition ${activePatterns.includes(p.id) ? 'border-indigo-600 bg-indigo-50' : 'border-slate-100'}`}>
                  <div><div className="font-bold text-sm">{p.name}</div><div className="text-[10px] text-slate-400">{p.description}</div></div>
                  {activePatterns.includes(p.id) && <CheckCircle2 className="text-indigo-600" size={20}/>}
                </button>
              ))}
            </div>
            <button onClick={() => setShowSettings(false)} className="w-full mt-8 bg-slate-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs">¡A jugar!</button>
          </div>
        </div>
      )}
    </div>
  );
}
