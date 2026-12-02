# Release verification

Version 1.0.0 was checked with 18 source-client tests covering guest refresh/restart, private views,
receipt recovery, stale capabilities, ordered choices, atomic group movement, event-driven waits,
shutdown and optional card-image content. An additional real stdio test runs the generated plugin
bundle, discovers all 14 tools, reads rules and checks the empty game list without signing in.

The MCPB packager validates the desktop manifest. Release archives contain only the player bundle,
manifest/package metadata, documentation and licenses. The gameplay skill passes skill metadata
validation. Dependency audit and credential scanning passed before the initial publication.

The source integration also completed synthetic-deck matches through the actual Kotlin game engine:
two separate player clients and one client against the built-in bot. These exercise the game protocol,
not the playing strength of a language model. Reactions/choices are covered by transport fixtures;
full card-corpus correctness is not implied.

A full match using an actual Claude or Codex model and the desktop plugin installation dialogs has
not been verified. Host permissions, continuation, model image support and game deadlines remain
host-dependent. This release is experimental and does not include a persistent model runner.
