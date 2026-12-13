import React from 'react';
import { Plus } from 'lucide-react';
import CardItem from './CardItem.jsx';

// Listado de tablas, ya ordenado por cercanía a ganar (o estado vacío)
export default function CardList({ cards, winsById, remainingById, calledNumbers, onAddCard, onRenameCard, onEditCard, onDeleteCard }) {
  return (
    <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-4">
      {cards.length === 0 ? (
        <div className="col-span-full py-20 text-center bg-white rounded-[2rem] border-2 border-dashed border-slate-200">
          <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300"><Plus size={32}/></div>
          <p className="text-slate-500 font-medium mb-4">No hay tablas todavía</p>
          <button onClick={onAddCard} className="text-indigo-600 font-bold underline-offset-4 hover:underline">Agregar primera tabla</button>
        </div>
      ) : (
        cards.map(card => (
          <CardItem
            key={card.id}
            card={card}
            wins={winsById.get(card.id)}
            remaining={remainingById.get(card.id)}
            calledNumbers={calledNumbers}
            onRename={(name) => onRenameCard(card.id, name)}
            onEdit={() => onEditCard(card)}
            onDelete={() => onDeleteCard(card.id)}
          />
        ))
      )}
    </div>
  );
}
