// Counts change presentation only. The engine still validates targets, order and lethal damage.
export function isCombatDamageChoice(view) {
  return view.decision === 'choice' && view.choice &&
    view.position?.pendingChoice?.purpose?.type === 'com.pocketpowered.riftboundvs.engine.resolution.ChoicePurpose.AssignCombatDamage';
}

export function expandDamageAllocation(allocations, view) {
  if (!isCombatDamageChoice(view)) throw new Error('Damage counts require a current combat damage choice.');
  if (!Array.isArray(allocations) || allocations.length > 200) throw new Error('Supply ordered target/count entries.');
  const picks = [];
  for (const entry of allocations) {
    if (!entry || !(view.choice.candidates ?? []).some(({ id }) => id === entry.targetId) ||
        !Number.isInteger(entry.damage) || entry.damage < 1 || entry.damage > 200 || picks.length + entry.damage > 200) {
      throw new Error('Each allocation needs a current targetId and a positive integer damage count (at most 200 total).');
    }
    picks.push(...Array(entry.damage).fill(entry.targetId));
  }
  if (picks.length < view.choice.min || picks.length > view.choice.max) {
    throw new Error(`Damage counts total ${picks.length}; this choice requires ${view.choice.min}–${view.choice.max}. Recount without changing your intended targets.`);
  }
  return picks;
}
