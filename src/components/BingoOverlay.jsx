import React from 'react';
import { Trophy } from 'lucide-react';
import { COLUMN_LETTERS, FREE, isMarked } from '../lib/bingo.js';

// Pantalla de "¡BINGO!" con el dibujo de la tabla ganadora
export default function BingoOverlay({ winner, calledNumbers, onClose }) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-indigo-900/95 backdrop-blur-md px-4 py-8 overflow-y-auto" onClick={onClose}>
      <div className="w-full max-w-sm bg-white rounded-[2rem] overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="bg-indigo-600 p-6 text-center text-white relative overflow-hidden">
          <Trophy className="absolute -top-4 -right-4 w-32 h-32 text-indigo-500 opacity-50 rotate-12" />
          <h2 className="text-5xl font-black mb-1 drop-shadow-md relative z-10">¡BINGO!</h2>
          <p className="text-indigo-100 font-medium relative z-10">Tenemos un ganador</p>
        </div>

        <div className="p-6">
          <div className="text-center mb-6">
            <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight">{winner.label}</h3>
            <div className="inline-block bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest mt-2 border border-yellow-200">
              {winner.newReason}
            </div>
          </div>

          {/* Dibujo del cartón ganador */}
          <div className="bg-slate-50 p-3 rounded-2xl border-2 border-slate-200">
            <div className="grid grid-cols-5 gap-1 mb-2">
              {COLUMN_LETTERS.map(l => <div key={l} className="text-center font-black text-slate-300 text-xs">{l}</div>)}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {winner.numbers.map((n, i) => {
                const marked = isMarked(n, calledNumbers);
                return (
                  <div key={i} className={`aspect-square flex items-center justify-center text-sm font-black rounded-lg ${marked ? 'bg-indigo-600 text-white shadow-md scale-95 ring-1 ring-indigo-300' : 'bg-white text-slate-300'}`}>
                    {n === FREE ? '★' : n}
                  </div>
                );
              })}
            </div>
          </div>

          <button onClick={onClose} className="w-full mt-6 bg-slate-900 text-white py-4 rounded-xl font-black text-lg shadow-xl active:scale-95 transition">
            CONTINUAR JUEGO
          </button>
        </div>
      </div>
    </div>
  );
}
