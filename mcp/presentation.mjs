// Presentation only: preserve numbers, array positions, choices and unknown nonempty rule fields.
// Omitted object fields mean null, false or an empty collection; request detail=full for exact shape.
export function sparse(value) {
  if (Array.isArray(value)) return value.map(sparse);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const next = sparse(item);
    if (next == null || next === false || (typeof next === 'object' && Object.keys(next).length === 0)) return [];
    return [[key, next]];
  }));
}

export function compactDecision(view) {
  if (!view?.position) return view;
  const { events, recentEvents, ...rest } = view;
  // Keep the latest events plus three history batches; full detail retains all bounded history.
  return { ...sparse(rest), viewFormat: 'compact', recentEvents: sparse((recentEvents ?? []).slice(-3)),
    events: sparse(events ?? []) };
}

// Each model conversation owns its cache. Never share it across seats or thread restarts.
export class DecisionContext {
  constructor() { this.cards = new Map(); }
  prepare(view) {
    const compact = compactDecision(view);
    const cards = (compact.cards ?? []).filter((card) => this.cards.get(card.id) !== JSON.stringify(card));
    return { ...compact, cards, cardDefinitions: 'Changed definitions only; retain earlier definitions by id.' };
  }
  commit(view) {
    for (const card of compactDecision(view).cards ?? []) this.cards.set(card.id, JSON.stringify(card));
  }
}
