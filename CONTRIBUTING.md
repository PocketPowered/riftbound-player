# Contributing

Gameplay guidance belongs in the playbook skill or its decision-priorities reference. Include a concrete
position or decision example explaining why the change improves play. Keep the skill focused on fair,
legal play, current engine receipts and user-authorized scope. An agent's impression of a rules mismatch
is a lead to investigate, not an authoritative ruling.

For MCP changes, add a transport, recovery or privacy regression in `mcp/test` and run `npm test` there.
Keep default opponent behavior, private seat boundaries and durable intent recovery intact. Tests should
use local fixtures, not production games or model API calls. The public client is initially mirrored from
the RiftboundVS player integration; coordinate protocol changes with the game maintainers.

Open issues with sanitized game/sequence/card context. Never publish tokens, session.json, browser
cookies, hidden opponent cards or private game dumps. The gameplay skill does not automatically post.

Release maintainers should verify both marketplace manifests, inspect distributable file lists, run the
MCP tests and scan for credentials before publishing. Do not add private engine/server sources, card
corpora or bundled third-party card art. Bump plugin versions when distributing changed instructions.

## GitHub prereleases

For a new distribution, update the root package version, MCP package, lockfiles,
desktop manifest, both plugin manifests and the README download link together.
Use a higher numeric major.minor.patch version. A main push with a new version
publishes the checked MCPB, npm tarball and checksums as a GitHub prerelease.
An unchanged version only runs the checks. Pull requests cannot publish.
The workflow never publishes to the npm registry or replaces an existing tag.
