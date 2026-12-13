import React from 'react';
import { Plus, RotateCcw, Settings, Trophy } from 'lucide-react';

export default function Header({ onAddCard, onOpenSettings, onResetGame }) {
  return (
    <header className="bg-white border-b p-4 sticky top-0 z-40 flex justify-between items-center shadow-sm">
      <div className="flex items-center gap-2">
        <div className="bg-indigo-600 p-1.5 rounded-lg text-white"><Trophy size={20}/></div>
        <h1 className="font-bold text-lg tracking-tight hidden sm:block">Bingo Pro</h1>
      </div>
      <div className="flex gap-2">
        <button onClick={onAddCard} className="bg-indigo-600 text-white px-3 py-2 rounded-xl font-bold flex items-center gap-2 shadow-lg active:scale-95 transition text-xs sm:text-sm">
          <Plus size={16}/> <span className="hidden sm:inline">Nueva Tabla</span>
        </button>
        <button onClick={onOpenSettings} aria-label="Reglas de juego" className="bg-slate-800 text-white px-3 py-2 rounded-xl font-bold flex items-center gap-2 active:scale-95 transition text-xs sm:text-sm shadow-md">
          <Settings size={16}/>
        </button>
        <button onClick={onResetGame} aria-label="Reiniciar partida" className="bg-amber-100 p-2 rounded-xl text-amber-600 active:scale-95 transition"><RotateCcw size={20}/></button>
      </div>
    </header>
  );
}
