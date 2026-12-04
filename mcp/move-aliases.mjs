// Model-only names: never replace or persist the server's sequence-bound capability IDs.
const slug = (value, length) => String(value ?? '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, length);

export function modelMoveView(view) {
  return { ...view, legalMoves: (view.legalMoves ?? []).map((move, index) => ({ ...move,
    id: `s${view.seq}_m${index}_${slug(move.kind, 24)}${move.targetBattlefieldId ? `_to_${slug(move.targetBattlefieldId, 32)}` : ''}_${slug(move.label, 48)}`,
  })) };
}

export function resolveModelAction(action, original, presented) {
  if (!['play_move', 'move_group'].includes(action?.kind)) return action;
  if (original.seq !== presented.seq || original.gameId !== presented.gameId) throw new Error('Move aliases belong to another decision.');
  if (!Array.isArray(action.ids)) throw new Error('Choose current move IDs.');
  return { ...action, ids: action.ids.map(id => {
    const index = presented.legalMoves.findIndex(move => move.id === id);
    if (index >= 0 && original.legalMoves[index]) return original.legalMoves[index].id;
    // Existing non-model callers may still use the current server capabilities.
    if (original.legalMoves.some(move => move.id === id)) return id;
    throw new Error('Unknown or expired move alias. Use the current decision menu.');
  }) };
}
