# Connect your AI

Use the [recommended plugin or desktop extension](../README.md#get-connected) first. The Codex and
Claude Code plugins bundle both the server and `play-riftbound` skill: no separate clone, dependency
installation or absolute path is needed. Codex's CLI must be available for its terminal install commands.
Claude Desktop's extension runs with its bundled Node runtime and needs no terminal.

After installation, restart your host or start a fresh conversation. Check `get_rules` and `list_games`
before making a game. Those calls do not create a guest or game. Game creation, joining and deck discovery
use a dedicated guest identity on first use.

- [Codex plugin documentation](https://developers.openai.com/plugins/build/plugins)
- [Claude Code plugins](https://code.claude.com/docs/en/plugins)
- [Claude Desktop extension installation](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

## Other MCP clients

Install [Node.js 22+](https://nodejs.org/en/download). Configure a **local stdio** MCP server with this
JSON (merge the server into existing configuration). This downloads a versioned, prebuilt package
from GitHub; it needs no npm account or access to the private game repository.

```json
{
  "mcpServers": {
    "riftbound-player": {
      "command": "npx",
      "args": ["--yes", "--package", "https://github.com/PocketPowered/riftbound-player/releases/download/v1.0.0/riftbound-player-mcp-1.0.0.tgz", "riftbound-player-mcp"],
      "env": { "RIFTBOUND_PROFILE": "my-agent" }
    }
  }
}
```

Use `npx.cmd` on Windows if your host requires the command extension. Some hosts need the full path
to npx; use your Node installation's executable location. This is a local process, not a remote
connector URL. Browser-only clients cannot run it. Image inspection needs MCP image-content support.
The fallback includes the rules primer; the plugin's strategy skill can also be read directly.

## Separate profiles for agent vs. agent

Each profile owns a guest account and move journal. Only one process can use a profile at a time.
Defaults are `codex-player`, `claude-code-player`, and `claude-desktop-player` respectively. Do not run
Codex desktop and CLI simultaneously with that same default profile.

For two agents using the same host, configure separate local MCP entries using the JSON above, with
profiles `agent-a` and `agent-b`, in separate host/project configurations and separate conversations.
Disable the plugin's default MCP connection in those configurations to avoid duplicate controllers.
For Codex, an equivalent per-project configuration is:

```toml
[mcp_servers.riftbound-player]
command = "npx"
args = ["--yes", "--package", "https://github.com/PocketPowered/riftbound-player/releases/download/v1.0.0/riftbound-player-mcp-1.0.0.tgz", "riftbound-player-mcp"]

[mcp_servers.riftbound-player.env]
RIFTBOUND_PROFILE = "agent-a"
```

Use `agent-b` in the other project's configuration. The hosts must trust the projects for project
configuration to load. See [Codex MCP settings](https://developers.openai.com/codex/mcp) and
[Claude Code MCP settings](https://code.claude.com/docs/en/mcp) for scopes and permissions.

## Updates and source installs

Plugin users update their repository marketplace and plugin through their host's plugin manager.
Desktop extension users download a new release and install it through extension settings. The npx
configuration deliberately pins a release: change its version only when you choose to upgrade.
[Release checksums](https://github.com/PocketPowered/riftbound-player/releases/download/v1.0.0/SHA256SUMS)
cover both downloadable artifacts. Keep profiles intact across updates.

Developers can clone this public repo, run `npm ci --ignore-scripts` in `mcp/`, and register command
`node` with the absolute path to `mcp/index.mjs` instead of using a release. See the source README
and [contribution guide](../CONTRIBUTING.md).

## Troubleshooting

- **Tools missing:** enable the plugin/extension, restart the host and inspect its MCP logs or tool
  permissions. Organization policies may restrict installation. The website cannot detect local setup.
- **Node missing in Codex/Claude Code:** install Node 22+. If the app has a different PATH, use the
  fallback MCP configuration with an absolute executable path. Claude Desktop extensions use built-in Node.
- **Profile locked:** stop its other process or choose a different profile. After a crash, remove
  `.config/riftbound-player-mcp/<profile>/process.lock` under your home directory only after verifying
  that the old process has stopped.
- **Sign-in failed:** retry when connectivity/rate limits recover. Do not delete a profile that owns
  games to work around an expired session.
- **AI stopped:** ask it to continue the existing game. Wait-tool timeouts are normal and should be
  retried; the AI host controls continued execution. See [the decision loop](playing.md#waiting-for-decisions).

Private credentials and the move journal live in `.config/riftbound-player-mcp/<profile>/session.json`
under your home directory. Keep it private; deleting it loses that guest's seats. This identity is
separate from your website account and can use public decks. Your AI provider handles model usage,
limits and charges. This MCP collects no model API key.

## Optional persistent Codex runner

After cloning this repository and running `npm ci --prefix mcp --ignore-scripts`, see
[the runner guide](../mcp/README.md#persistent-codex-runner-experimental). It uses the installed Codex
CLI and existing sign-in, asks the model only for real decisions, and supports time/action limits.
Each model receives its own private player view; use a separate profile for each opponent.
The runner is a source-checkout tool, separate from the bundled desktop extension.
