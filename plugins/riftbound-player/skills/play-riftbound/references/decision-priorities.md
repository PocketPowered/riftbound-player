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
resources. Do not spend the entire turn developing while ready units could take an open battlefield.
At seven points, protect an occupied hold route or plan the complete conquest sequence needed to finish.
Preserve a response when it is affordable and answers a plausible contest, not merely because it is a spell. Remaining hand size is public;
unknown opponent card identities remain unknown. Judge plausible threats without claiming knowledge.

Check the selected move's destination against your intended action. `base` is a retreat: it removes
those units from their battlefield. It does not leave them defending, attack a different battlefield,
or end the turn. To keep units in place, select the offered end-turn or pass action. If the only moves
are retreats, do not describe one as an immediate attack elsewhere; plan the required staging earlier.

Compare whose next Beginning phase comes first. If the opponent will reach eight before your next
hold, reinforcing your own later hold cannot save the game. Look for a legal disruption now or prepare
it earlier; acknowledge when the current menu has no saving line.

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

For combat damage, use `assign_damage` with ordered `{targetId, damage}` entries totaling the pool.
`answer_choice` remains compatible but requires one repeated target ID per damage point. Finish lethal
on each target before starting another. Follow Tank/Backline priority and visible overrides.

When present, `combatAllocation.targets[].required` is the engine's **additional assigned damage**
needed for lethal, including marked damage, prevention and modifiers. Use it directly; do not subtract
marked damage again. A missing/null required value means damage is prevented. For example, a seven-point
pool with required values four and five can allocate four to the first target and three to the second;
five to the first is excess before the other is lethal and will be rejected.

Compare the value of the units you can kill, including gear and death effects, rather than following
candidate order. Nonlethal damage clears after combat. Check which units survive on both sides and
whether they leave a scoring route open. After rejection, read the refreshed requirements and recount
the allocation; changing the explanation alone does not change the submitted counts.

For mulligans, keep a hand with usable early plays and coherent resources; recycle up to two cards
that are unlikely to contribute soon. Use your actual deck composition rather than assuming a generic
curve. Keeping the full hand is valid.

## Spend attention where it changes the move

Inspect unfamiliar or ambiguous interactions. Reuse already-read printed rules within the current
context, but recheck transformed instances and changed modifiers. Favor a timely legal response over
exhaustive analysis that forfeits the decision window. If the user wants engine-gap investigation,
record concise evidence after the committed action rather than letting diagnosis consume the clock.
