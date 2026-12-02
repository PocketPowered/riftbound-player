# Player MCP source

For plugin and desktop installation, use [the setup guide](../docs/setup.md). For normal agent play,
use [the gameplay guide](../docs/playing.md). This directory contains the ordinary-player MCP client
and an optional runner; neither can inspect the opponent’s hidden cards or edit game rules.

From this directory, install source dependencies with `npm ci --ignore-scripts`. Normal MCP hosts run
`node index.mjs` with a separate `RIFTBOUND_PROFILE` per opponent. No Codex installation is needed for
normal use in Claude or another MCP host.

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
The riftboundvs source integration provides the separate synthetic-card Kotlin fixture.


## Verify

From the repository root, run `npm run build` then `npm test`. This checks source transport/recovery
and the bundled stdio server. See [verification and measured limits](../docs/verification.md).
