import React from 'react';
import { BINGO_COLUMNS } from '../lib/bingo.js';

// Panel de los 75 números: tocar uno lo marca o desmarca como cantado
export default function CalledPanel({ calledNumbers, onToggleNumber }) {
  const lastCalled = Array.from(calledNumbers).pop();

  return (
    <div className="lg:col-span-4 space-y-4">
      <div className="bg-white p-5 rounded-[2rem] border border-slate-200 shadow-sm">
        <div className="flex justify-between items-center mb-4">
          <h2 className="font-black text-slate-800 uppercase text-[10px] tracking-widest">Panel</h2>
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
                    onClick={() => onToggleNumber(num)}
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
        <span className="text-6xl font-black text-white leading-none">{lastCalled || '--'}</span>
      </div>
    </div>
  );
}
