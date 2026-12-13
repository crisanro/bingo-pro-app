import React, { useEffect, useMemo, useRef, useState } from 'react';
import AddCardModal from './components/AddCardModal.jsx';
import BingoOverlay from './components/BingoOverlay.jsx';
import CalledPanel from './components/CalledPanel.jsx';
import CardList from './components/CardList.jsx';
import Header from './components/Header.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import { cardLabel, getRemainingCount, getWins, nextCardNumber, normalizeCardNumbers, sortCardsByProximity } from './lib/bingo.js';
import { loadActivePatterns, loadCalledNumbers, loadCards, saveActivePatterns, saveCalledNumbers, saveCards } from './lib/storage.js';

export default function App() {
  // Estado persistido en localStorage
  const [cards, setCards] = useState(loadCards);
  const [calledNumbers, setCalledNumbers] = useState(loadCalledNumbers);
  const [activePatterns, setActivePatterns] = useState(loadActivePatterns);

  // Estado de la interfaz
  const [cardEditor, setCardEditor] = useState(null); // null, o { card } con la tabla a editar (card: null = nueva)
  const [showSettings, setShowSettings] = useState(false);
  const [bingoWinner, setBingoWinner] = useState(null);

  useEffect(() => { saveCards(cards); }, [cards]);
  useEffect(() => { saveCalledNumbers(calledNumbers); }, [calledNumbers]);
  useEffect(() => { saveActivePatterns(activePatterns); }, [activePatterns]);

  const winsById = useMemo(
    () => new Map(cards.map(c => [c.id, getWins(c.numbers, calledNumbers, activePatterns)])),
    [cards, calledNumbers, activePatterns],
  );
  const remainingById = useMemo(
    () => new Map(cards.map(c => [c.id, getRemainingCount(c.numbers, calledNumbers, activePatterns)])),
    [cards, calledNumbers, activePatterns],
  );
  const sortedCards = useMemo(
    () => sortCardsByProximity(cards, calledNumbers, activePatterns),
    [cards, calledNumbers, activePatterns],
  );

  // Muestra "¡BINGO!" solo cuando una tabla consigue un patrón NUEVO.
  // En la primera carga solo se registran los ganadores existentes, para no repetir el aviso al recargar.
  const prevWinsRef = useRef(null);
  useEffect(() => {
    const prev = prevWinsRef.current;
    prevWinsRef.current = winsById;
    if (prev === null) return;
    let winner = null;
    for (const card of cards) {
      const before = prev.get(card.id) || [];
      const newReason = winsById.get(card.id).find(r => !before.includes(r));
      if (newReason) winner = { ...card, label: cardLabel(card), newReason };
    }
    if (winner) setBingoWinner(winner);
  }, [winsById, cards]);

  const toggleNumber = (num) => setCalledNumbers(prev => {
    const next = new Set(prev);
    if (next.has(num)) next.delete(num); else next.add(num);
    return next;
  });

  const resetGame = () => {
    if (confirm('¿Reiniciar partida?')) setCalledNumbers(new Set());
  };

  const togglePattern = (id) => setActivePatterns(prev => (prev.includes(id) ? prev.filter(p => p !== id) : [...prev, id]));

  const renameCard = (id, name) => setCards(prev => prev.map(c => (c.id === id ? { ...c, name } : c)));

  const deleteCard = (id) => {
    if (confirm('¿Eliminar tabla?')) setCards(prev => prev.filter(c => c.id !== id));
  };

  const saveCard = (numbers) => {
    const clean = normalizeCardNumbers(numbers);
    const editing = cardEditor?.card;
    if (editing) {
      setCards(prev => prev.map(c => (c.id === editing.id ? { ...c, numbers: clean } : c)));
    } else {
      setCards(prev => [...prev, { id: Date.now(), name: '', number: nextCardNumber(prev), numbers: clean }]);
    }
    setCardEditor(null);
  };

  const openNewCard = () => setCardEditor({ card: null });

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 pb-20">
      {bingoWinner && (
        <BingoOverlay winner={bingoWinner} calledNumbers={calledNumbers} onClose={() => setBingoWinner(null)} />
      )}

      <Header onAddCard={openNewCard} onOpenSettings={() => setShowSettings(true)} onResetGame={resetGame} />

      <main className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <CalledPanel calledNumbers={calledNumbers} onToggleNumber={toggleNumber} />
        <CardList
          cards={sortedCards}
          winsById={winsById}
          remainingById={remainingById}
          calledNumbers={calledNumbers}
          onAddCard={openNewCard}
          onRenameCard={renameCard}
          onEditCard={(card) => setCardEditor({ card })}
          onDeleteCard={deleteCard}
        />
      </main>

      {cardEditor && (
        <AddCardModal
          key={cardEditor.card?.id ?? 'new'}
          initialNumbers={cardEditor.card?.numbers}
          isEditing={Boolean(cardEditor.card)}
          onSave={saveCard}
          onClose={() => setCardEditor(null)}
        />
      )}

      {showSettings && (
        <SettingsModal activePatterns={activePatterns} onTogglePattern={togglePattern} onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}
