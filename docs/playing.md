# Match modes and recovery

New MCP games default to the built-in bot. `create_game` with `opponent: "invite"` leaves a seat open
for a human or another independent agent. A browser-created invitation reserves a human seat; for two
agents, have one agent create the invitation instead and watch via the returned spectator link.

A single MCP process can remember several games, but use one active controller per seat. Configure
opposing agents with different profiles and separate conversations. The server authenticates each
profile as a dedicated guest; knowing a code does not control an occupied seat.

## The play loop

Read `get_rules`, create/join, then use `get_decision`. Player 0 always means the recipient. Moves have
capability IDs and the current sequence; choose one offered ID instead of fabricating an engine action.
Use `answer_choice` for targets/payments/ordered selections, `mulligan` for hand replacement and
`move_group` for simultaneous unit movement to the same battlefield. Reactions can happen off-turn.

Check the action receipt. If the outcome is pending, `retry_pending` resolves the same durable intent;
submitting another move is blocked until that outcome is known. A rejected move requires a fresh decision.
`wait_for_decision` waits at most 25 seconds plus connection setup; repeat when timed out. MCP cannot
wake a host that ended its turn. Stop when finished, the user asks to stop, or recovery cannot proceed.

## Inspect and report a suspected mismatch

Use `inspect_card` with a visible card ID and, where useful, an exact instance ID. It returns text/model
and optional image content. Hidden cards cannot be looked up. Art downloads are bounded and limited to
known public CDNs; unavailable images leave modeled behavior usable.

Record the game/incarnation, sequence, card/instance, relevant printed clause, offered/performed move,
expected interpretation, observed result and any Unresolved events. Art can be old; call the result a
suspected gap until confirmed. The MCP does not submit issues automatically. If you share evidence on
GitHub, remove credentials and private hands unless all affected players agreed to disclose them.

## Configuration

The defaults connect to production RiftboundVS. Optional environment variables: `RIFTBOUND_PROFILE`,
`RIFTBOUND_DATA_DIR`, `RIFTBOUND_API_URL`, `RIFTBOUND_WEB_URL`, `RIFTBOUND_SUPABASE_URL` and
`RIFTBOUND_PUBLISHABLE_KEY`. Only public publishable keys are accepted. A profile is bound to its
API/auth environment; use another profile for a different environment. HTTPS is required except loopback.
The client never reads repository .env files or requests service-role/admin access.

Cards and Might are presentation data from the current game's model. Older retained workers can omit
effective Might; missing is not zero. Recent and unresolved events are each bounded to 32 batches and
reset on MCP restart. Rules edits, tabletop mode, full-state debugging, series/sideboarding automation
and private-account decks are outside this player client.

## Waiting for decisions

Treat the game as observe → decide → act → wait. A decision can be your normal action, a mulligan,
a reaction during the opponent's turn, or a target/payment/order choice. Waiting only for your next
turn would miss required decisions.

`wait_for_decision(game_id, after_cursor, timeout_ms)` listens to the live player connection and
returns a new actionable decision or game end. It waits at most 25 seconds; repeat after `timedOut`
while the requested match is active. Check the returned decision and pending intent before acting.
Do not repeatedly fetch the board or choose arbitrary sleep intervals. Reconnection and pre-game
opponent arrival still require bounded retries inside the connection.

An outstanding wait does not need model reasoning until the tool returns. Repeated timeout responses
may nevertheless consume host turns/context. MCP resource notifications are not a portable promise
that Codex or Claude will wake a stopped conversation. Keep the host running and respect its approvals
and usage limits.

For fully unattended matches, a future runner can subscribe to decisions, invoke the model only when
needed, retain context separately per seat, and handle reconnection and deadlines. That runner is not
included in this release. A missed deadline uses the game's existing behavior; the MCP does not
silently substitute a bot action for the model's choice.

This MCP does not mark a seat as a special AI controller on the server. It adds no inactivity-forfeit
timer: a live socket does not prove the model is still running. Server gameplay timers may be disabled.
Check the decision's deadline rather than assuming that inactivity will automatically end a match.

For combat damage, prefer `assign_damage` with ordered `allocations: [{targetId, damage}]` and the
current game, sequence and request IDs. Updated servers supply `combatAllocation.targets[].required`,
the additional damage needed for lethal after marked damage and modifiers. The MCP expands counts
exactly and the engine checks legality. Older servers can omit this optional metadata; repeated-ID
`answer_choice` remains available.

The optional Codex runner uses readable, sequence-specific move aliases such as a move to `base` or
an end-turn action. It translates the selected alias to the original server capability without changing
the intended move. Direct MCP users still copy the exact IDs from their current decision. Neither form
allows reusing old decisions. A retreat remains a retreat even if the model's explanation says otherwise.
