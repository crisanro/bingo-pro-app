import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PATTERNS } from '../lib/bingo.js';

// Elección de los patrones con los que se gana
export default function SettingsModal({ activePatterns, onTogglePattern, onClose }) {
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl">
        <h3 className="font-black text-xl mb-6 text-slate-800 tracking-tight">Reglas de Juego</h3>
        <div className="space-y-2">
          {PATTERNS.map(p => (
            <button key={p.id} onClick={() => onTogglePattern(p.id)} className={`w-full text-left p-4 rounded-2xl border-2 flex justify-between items-center transition ${activePatterns.includes(p.id) ? 'border-indigo-600 bg-indigo-50' : 'border-slate-100'}`}>
              <div><div className="font-bold text-sm">{p.name}</div><div className="text-[10px] text-slate-400">{p.description}</div></div>
              {activePatterns.includes(p.id) && <CheckCircle2 className="text-indigo-600" size={20}/>}
            </button>
          ))}
        </div>
        <button onClick={onClose} className="w-full mt-8 bg-slate-900 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs">¡A jugar!</button>
      </div>
    </div>
  );
}
