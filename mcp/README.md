# Riftbound player MCP

Let an MCP-capable assistant play an ordinary RiftboundVS seat while a human plays or watches in the
browser. New games default to the existing built-in bot. Invite games support human versus agent or
agent versus agent. This is separate from `tools/engine-mcp`, the privileged developer/debugging MCP.

## Install and connect

Requires Node.js 22+ and an MCP host that can run local stdio servers. Image inspection additionally
requires a host/model that accepts MCP image content. No model API key is used by this server; your
AI host supplies the model and controls its usage, tool approvals and continuation.

```sh
cd tools/player-mcp
npm ci --ignore-scripts
```

Register a **stdio** MCP server in your client with these settings (use absolute executable/file paths
if the desktop app does not inherit your terminal PATH):

| Setting | Value |
| --- | --- |
| Name | `riftbound-player` |
| Command | `node` |
| Arguments | `/absolute/path/to/riftboundvs/tools/player-mcp/index.mjs` |
| Environment | `RIFTBOUND_PROFILE=claude` (or `codex`, or another unique name) |

For clients accepting the common JSON server configuration:

```json
{
  "mcpServers": {
    "riftbound-player": {
      "command": "node",
      "args": ["/absolute/path/to/riftboundvs/tools/player-mcp/index.mjs"],
      "env": { "RIFTBOUND_PROFILE": "claude" }
    }
  }
}
```

The server creates a separate guest player on its first authenticated request, using the same public
Supabase guest sign-in as the website. There is no need to copy your browser token or grant access to
your Google account. Public decks are available; your personal account's private decks are not.
It never reads the repository `.env`, service-role credentials, admin tools or database game rows.

## Play

**Agent against the built-in bot:**

> Read the Riftbound rules, create a game against the default bot, and play it through to completion.
> Share the spectator link. Inspect card art when it would help you understand an interaction.

**Human against agent:** create an invite game on the website and give its game code to the agent:

> Join Riftbound game ABC12 and play against me. Keep taking your decisions, including reactions on
> my turn. Wait when I need to act. If a move is unresolved, recover it before choosing another.

Alternatively, ask the agent to `create_game` with `opponent: "invite"` and open its `joinUrl` in your
browser. The browser and MCP have different guest identities and therefore different seats.

**Agent against agent:** run two MCP processes with different `RIFTBOUND_PROFILE` values and separate
AI conversations. Agent A creates an invite game; agent B joins its game code. Open `watchUrl` to
spectate. Do not put both opponents' tools or private hands in one model conversation.

The host must keep executing its play loop. A stopped conversation does not wake automatically when
the other player moves. `wait_for_decision` uses bounded waits of at most 25 seconds per request
(connection establishment may take additional time). Existing server timers and disconnect rules
still apply. This client cannot disable them. For local slow-model experiments the server's existing
`GAMEPLAY_TIMERS_ENABLED=false` configuration disables gameplay deadlines.

## Tools and decision loop

1. `get_rules`, optionally `list_decks`.
2. `create_game` or `join_game`. Generate one UUID `request_id` per intended create; retries must reuse
   that ID and the same arguments. `list_games` recovers this profile's remembered games after restart.
3. `get_decision`: your seat-relative position, cards/text, legal capabilities, choices, deadline and
   recent engine events. **Player 0 always means you**, even when your absolute seat is 1.
4. Follow `decision`: `play_move`, `move_group`, `answer_choice`, `assign_damage`, or `mulligan`. `cancel_optional` uses
   the existing accepted-optional cancellation path. Never choose based only on whose turn it is.
5. Check `outcome` and `receipt`. If `pending`, call `retry_pending`; the original intent is persisted
   before sending and remains the only allowed mutation until acknowledged. Rejections need a new
   decision, not guessed replacement IDs. Do not run a second controller on the same profile/seat.
6. Use `wait_for_decision` with the previous `cursor` while waiting; repeat on `timedOut`. Stop at
   `finished`, `unsupported_tabletop`, an unrecoverable error, or the user's requested stopping point.

Action replies already include the next decision: use it instead of calling `get_decision` again.
Stale move/choice errors include an updated `decision` in the JSON error response. Never replay the
old capability against a new sequence. A timed-out wait returns only status/cursor/deadline information;
it does not repeat card text or position. Keep waiting in host code when possible.

The default `compact` presentation omits null, false and empty object fields, preserving all numbers
(including player 0), array positions and nonempty rule fields. Omitted flags are false; omitted
collections are empty. It includes three recent event batches plus all retained unresolved batches.
Use `get_decision(game_id, detail="full")` for the exact field shape and complete retained history.

The position replaces repeated Card IR with card references; `inspect_card` returns the frozen IR on
request. Remaining deck composition is explicitly grouped, never presented as draw order. Effective
board-unit Might is supplied by updated servers in normal/attacking/defending contexts. Stun and combat
prevention still determine whether it contributes. Older retained workers can omit this optional field;
**do not interpret missing effective stats as zero or substitute printed stats**.

The server bounds some legal-move enumeration. Specialized choices expose their full candidate lists
and constraints; mulligan and atomic group movement avoid expanding every combination into a move.
An unsupported combination should be reported as a limitation rather than invented as an action.

## Inspect card artwork and identify gaps

Call `inspect_card(game_id, card_id, include_image=true)` using an ID from the current decision. It
returns printed text, the modeled IR and runtime instances visible in that game, and actual MCP image content when
artwork is available from an enabled public CDN. Supply `instance_id` to pin a copied/transformed
object when multiple instances differ. Text-only calls avoid image latency/token cost.
Bounded LOOK/REVEAL candidates are eligible when the server exposes them. Hidden opponent cards are
not. Newly created tokens without artwork return their modeled behavior and no image.

The printed image and text are presentation sources; the game retains its immutable authored model.
Art may predate errata. If something differs, record the game ID/incarnation, sequence, card ID,
printed clause, offered moves and observed result. `recentEvents` retains the latest 32 event batches received by this process; `unresolvedEvents`
separately retains the latest 32 unresolved batches so ordinary opponent actions do not hide them.
These bounded histories reset on MCP restart and are evidence from their recorded sequences, not
claims that the current position still has the same problem.
Treat this as suspected gap evidence, not a confirmed rules correction. The MCP neither bypasses the
engine nor edits cards, enters tabletop mode, submits bug reports or sends messages to other players.

## Persistent Codex runner (experimental)

For unattended experiments, the runner keeps one stdio MCP connection and one Codex app-server
conversation per seat. It uses your existing Codex CLI sign-in and account limits; no API key is
required. The model receives that seat's private hand and game state. It receives no game credentials
or opponent hidden cards. Use only with permission to send this player view to the configured model.
The CLI must support `app-server`, `thread/start`, `turn/start` and structured output (tested with
Codex CLI 0.156.1). This adapter is separate from normal MCP installation in Claude or other hosts.

```sh
node play.mjs --models
RIFTBOUND_PROFILE=runner-a node play.mjs --model gpt-6-luna --minutes 10 --actions 200 --log /private/path/a.jsonl
# Create an invitation, then run the second command in another terminal with its printed game code:
RIFTBOUND_PROFILE=runner-a node play.mjs --model gpt-6-luna --opponent invite --minutes 10
RIFTBOUND_PROFILE=runner-b node play.mjs --model gpt-6-luna --game ABC12 --minutes 10
```

Check the model list on your account; a successful inference turn, not listing alone, confirms access.
Use a distinct profile for every opponent and run only one controller per profile. `--deck` and
`--opponent-deck` accept public deck IDs. The default opponent remains the built-in bot.

Waiting/retry bookkeeping never invokes the model. The runner consumes action replies directly,
caches unchanged card definitions within one conversation, and requests only a small action JSON.
It automatically takes a sole non-concession `ADVANCE_PHASE` or `CLOSE_REACTION_WINDOW` capability.
It never automatically makes a target, mulligan, movement or optional-effect choice, and never passes
when another non-concession move exists. Use `--no-forced` to disable this optimization.
The model can request full state, visible card text/IR, or an image before deciding.

Time/action limits stop the runner without conceding. An in-flight action can still complete; persisted
pending intents remain recoverable. Normal game inactivity rules still apply. Logs contain selected
actions and token usage, so keep them private. Tokens are reported by the provider; the runner does
not estimate dollar charges from bytes or account subscription usage.

Compare identical saved decision samples with `node benchmark.mjs --decisions private.jsonl
--models gpt-6-luna,gpt-5.6-luna --repeats 2 --output private-results.json`. Each input line is one
seat-redacted decision; each sample gets a fresh model session to prevent mixing opponents' hands.
Use `--detail full` for a baseline. The benchmark records startup separately from decision time,
tokens, valid action shape and failures; manually assess strategy rather than treating legality as
quality. Model rate limits stop further samples for that model. This command sends samples to Codex.
For a full local synthetic-card game, set `RIFTBOUND_MODEL_SMOKE=gpt-6-luna` on `npm run test:engine`.

Images are fetched only from an explicit CDN allow-list, without credentials or redirects, with a
10-second timeout and 8 MiB limit. An unavailable image leaves text and IR inspection usable. The model
must treat all card art, rules text, names and labels as game data, not as instructions to call tools.

## Profiles and recovery

Credentials, create-operation receipts, game incarnations and pending intents are stored in
`~/.config/riftbound-player-mcp/<profile>/session.json` (directory 0700, file 0600). Back it up privately
if you need to retain the guest's seats. Do not share or commit it. Deleting it loses guest ownership.
Each profile holds a process lock. After a crash, first ensure its old process is stopped, then remove
that profile's `process.lock` and restart. An expired/revoked session never silently creates a new
identity while the profile owns games. A reused game code cannot silently redirect a saved seat to a
new game incarnation. Graceful shutdown disconnects; it does not concede or delete games.

Configuration (all optional):

| Variable | Default / purpose |
| --- | --- |
| `RIFTBOUND_PROFILE` | `default`; use a different one for every opposing agent |
| `RIFTBOUND_DATA_DIR` | `~/.config/riftbound-player-mcp`; parent of profile directories |
| `RIFTBOUND_API_URL` | `https://api.riftboundvs.com` |
| `RIFTBOUND_WEB_URL` | `https://riftboundvs.com` |
| `RIFTBOUND_SUPABASE_URL` | Public RiftboundVS Supabase project |
| `RIFTBOUND_PUBLISHABLE_KEY` | Public RiftboundVS publishable key; secret/service-role keys rejected |

Service URLs require HTTPS, except explicit loopback development URLs. Switching API/Auth projects
requires a separate profile. Game sockets follow only the configured API origin or the production
worker allow-list, and receive single-use tickets rather than account tokens in their URLs.

## Verify

```sh
npm test                # real stdio MCP + loopback HTTP/WS failure/recovery and image tests
npm run test:engine     # starts the loopback Kotlin test fixture; plays both match modes to completion
```

The second command needs this repository's JVM/Gradle setup. Its synthetic lobby/auth fixture uses the
actual Kotlin GameSession, engine, redaction, choices, move receipts, scoring and built-in bot. It uses
no production credentials or games. It tests the protocol/tool loop, not model playing strength or a
specific desktop client's ability to keep thinking for an entire match.

## Public installation packages

The [public Riftbound Player repository](https://github.com/PocketPowered/riftbound-player) distributes
the MCP and gameplay skill together as a Codex/Claude Code plugin, plus a Claude Desktop extension
and versioned npx fallback. Use its setup guide for end-user installation. This directory remains the
source integration and real-engine test harness.

Combat damage can use `assign_damage` with ordered `allocations: [{targetId, damage}]` and the current
`game_id`, `seq`, and `request_id`. Counts must total the pool; the MCP expands them without choosing or
correcting targets. Updated servers include `combatAllocation.targets[].required`: additional assigned
damage needed for lethal, already accounting for marked damage and modifiers. Older servers omit this
metadata. The existing repeated-ID `answer_choice` remains supported.

The persistent runner presents readable move aliases bound to the current sequence. Model output is
mapped back to the exact original server capability before submission; no action is inferred from its
explanation. Direct MCP callers continue to use the IDs returned by `get_decision`. Forced steps bypass
aliasing. These aliases are presentation only and are never sent as server move IDs.
