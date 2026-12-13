import React from 'react';
import { CheckCircle2, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { COLUMN_LETTERS, FREE, isMarked } from '../lib/bingo.js';

// Una tabla del jugador, con sus números marcados y cuánto le falta para ganar
export default function CardItem({ card, wins, remaining, calledNumbers, onRename, onEdit, onDelete }) {
  const isWinner = wins.length > 0;

  return (
    <div className={`p-5 rounded-[2rem] border-2 transition-all bg-white relative ${isWinner ? 'border-green-500 bg-green-50/20 ring-4 ring-green-100' : 'border-slate-100 shadow-sm'}`}>

      {/* Badge de "A X de ganar" */}
      {!isWinner && remaining <= 3 && (
        <div className={`absolute -top-3 right-5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm z-10 ${remaining === 1 ? 'bg-red-500 text-white animate-bounce' : 'bg-orange-100 text-orange-600'}`}>
          A {remaining} de ganar
        </div>
      )}

      <div className="flex justify-between items-start mb-4 gap-2">
        <input
          type="text"
          value={card.name}
          placeholder={`Tabla #${card.number}`}
          aria-label="Nombre de la tabla"
          onChange={(e) => onRename(e.target.value)}
          className="text-xs font-black text-slate-500 placeholder:text-slate-500 uppercase tracking-widest bg-transparent border-b border-transparent focus:border-indigo-500 outline-none w-full"
        />
        <div className="flex gap-1 shrink-0">
          <button onClick={onEdit} aria-label="Editar tabla" className="p-1.5 text-slate-300 hover:text-indigo-500 hover:bg-indigo-50 rounded-lg transition"><Pencil size={16}/></button>
          <button onClick={onDelete} aria-label="Eliminar tabla" className="p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition"><Trash2 size={16}/></button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1.5">
        {COLUMN_LETTERS.map(l => <div key={l} className="text-center font-black text-indigo-200 text-[10px] mb-1">{l}</div>)}
        {card.numbers.map((n, i) => {
          const marked = isMarked(n, calledNumbers);
          return (
            <div key={i} className={`aspect-square flex items-center justify-center text-sm font-bold rounded-2xl transition-all ${marked ? 'bg-indigo-600 text-white shadow-lg scale-95 ring-2 ring-indigo-200' : 'bg-slate-50 text-slate-600'}`}>
              {n === FREE ? <Sparkles size={16} className="text-amber-400" /> : n}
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
}
