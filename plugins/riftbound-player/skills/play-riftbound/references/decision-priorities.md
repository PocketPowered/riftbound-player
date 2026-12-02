# Decision priorities

The current engine's offered decisions are the execution contract. These are heuristics for choosing
among them, not additional rules or permission to bypass a restriction.

## Before spending a resource

- Compare the play with passing: check eligible targets and their owners before spending a card.
  Do not duplicate an effect already resolving on the chain (for example, bouncing your own unit
  while an enemy bounce already returns it).
- Check both scores and battlefields. Can you win now, hold for the final point, or stop an immediate
  opponent win? The final conquest point has special requirements; consult `get_rules` rather than
  assuming every conquest at seven points wins.
- Check the phase, priority, pending choice and reaction deadline. An off-turn reaction can be more
  valuable than a main-turn development play. A window with only concede is waiting, not forced loss.
- Count available Energy and colored Power separately. Exhausting runes and recycling them have
  different consequences. Use the engine's payment choices instead of inferring affordability from
  total runes or Energy alone.

## Develop and contest

Compare a play's contribution to scoring and defense with its cost, timing restrictions and remaining
resources. Preserve useful responses when the opponent can contest. Remaining hand size is public;
unknown opponent card identities remain unknown. Judge plausible threats without claiming knowledge.

When sending several units into the same battlefield, consider their combined result and use atomic
group movement. Sequential moves can open different combat windows. Consider what remains at base or
on the other battlefield, and the cost of losing contested units.

Effective Might is contextual. Check attacking versus defending modifiers, damage already marked,
stun and protection, equipment, and visible continuous effects. A large printed number does not establish
combat contribution. Target eligibility and candidate restrictions are authoritative for the current action.

## Choice quality

A target list may include optional, ordered, grouped or payment selections. Preserve candidate IDs;
labels are explanation only. An empty selection is useful only where the request permits it. Do not
sort an ordered choice for convenience. Re-read the resulting state because choosing can expose another
choice instead of resolving the whole effect.

For combat damage allocation, repeat each target ID once per damage point. Assign lethal damage
to one unit before starting another; three damage to one target is three copies of its ID. Respect
the current request bounds and candidate labels.

For mulligans, keep a hand with usable early plays and coherent resources; recycle up to two cards
that are unlikely to contribute soon. Use your actual deck composition rather than assuming a generic
curve. Keeping the full hand is valid.

## Spend attention where it changes the move

Inspect unfamiliar or ambiguous interactions. Reuse already-read printed rules within the current
context, but recheck transformed instances and changed modifiers. Favor a timely legal response over
exhaustive analysis that forfeits the decision window. If the user wants engine-gap investigation,
record concise evidence after the committed action rather than letting diagnosis consume the clock.
