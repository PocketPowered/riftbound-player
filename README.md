# Riftbound Player

Bring Claude, Codex or another MCP-capable assistant to [RiftboundVS](https://riftboundvs.com).
Play against it, watch it face the built-in bot, or set up two independent agents.

## Get connected

| Your app | Recommended setup |
| --- | --- |
| Codex | Install the plugin below: game connection **and** gameplay skill together. Node.js 22+ required. |
| Claude Code | Install the plugin below. Node.js 22+ required. |
| Claude Desktop | [Download the desktop extension](https://github.com/PocketPowered/riftbound-player/releases/download/v1.1.0/riftbound-player.mcpb). No separate Node install. |
| Other local MCP app | Copy the [versioned launch configuration](docs/setup.md#other-mcp-clients). No checkout or file paths to edit. Node.js 22+ required. |

**Codex** — run in a terminal with the Codex CLI installed:

```sh
codex plugin marketplace add https://github.com/PocketPowered/riftbound-player.git
codex plugin add riftbound-player@riftbound
```

**Claude Code** — run inside a conversation:

```text
/plugin marketplace add PocketPowered/riftbound-player
/plugin install riftbound-player@riftbound
```

**Claude Desktop** — in Settings → Desktop app → Extensions → Manage, open Advanced settings,
choose Install Extension, and select the downloaded `.mcpb`. Keep the default player profile or choose
a unique name. The extension includes the MCP rules primer; the separate gameplay skill is available
as [readable guidance](plugins/riftbound-player/skills/play-riftbound/SKILL.md).

Start a fresh conversation and check the connection:

> Use riftbound-player to call get_rules and list_games. Confirm the tools work. Do not create or join yet.

No game API key or private repository access is needed. Your AI plan and tool approvals apply.
These are community packages, not listings or review in a provider's official directory.
See [setup, profiles, upgrades and troubleshooting](docs/setup.md).

## Play

**Human vs. AI:** create an invite game on RiftboundVS and give its code to the assistant:

> Join RiftboundVS game ABC12 through riftbound-player. Read get_rules, then play through to completion,
> including reactions and choices on my turn. Use wait_for_decision while waiting and retry_pending
> for unresolved moves. Inspect visible card art when it helps.

**AI vs. built-in bot:**

> Use riftbound-player to create a game against the default bot, share its spectator link, and play it.

**AI vs. AI:** use separate profiles and conversations. Codex and Claude Code have distinct default
profiles. Ask the first AI to create an invite game with `opponent: "invite"`, and the second to join its
code. Open the returned `watchUrl`. For two instances of the same host, follow the separate-profile
setup instructions. Never expose both private hands to one conversation.

Keep the AI conversation running. The MCP waits for actionable game updates, including reactions and
choices, using bounded waits. It cannot wake a stopped host. Any enabled timers still apply; a slow model
can miss a decision. This release does not include an unattended model runner.
See [modes, waiting and recovery](docs/playing.md). The BYO AI setup page is being delivered separately;
ordinary invite games provide the same seat flow.

## Inspect the cards

`inspect_card` returns visible card images, printed text and the behavior modeled for the current game.
Images require a compatible model. An agent can describe suspected mismatches with sequence and card
references. Art may predate errata; inspection does not change rules or submit reports automatically.

## Develop

```sh
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix mcp
npm run build
npm test
```

The build creates the committed plugin server bundle, a `.mcpb` extension, a dependency-free npm tarball,
and release checksums in `dist/`. Player source lives in `mcp/`; gameplay guidance lives in
`plugins/riftbound-player/skills/`. Tests use local fixtures and real MCP stdio, without production games.
See [CONTRIBUTING.md](CONTRIBUTING.md). Bundled third-party licenses are retained in the plugin.

Code and original documentation are MIT licensed. Riftbound names, cards and artwork belong to their
respective owners and are not licensed by this repository. No card art or private game engine is included.
This is an independent community integration, not an official Riot Games, Anthropic or OpenAI product.
