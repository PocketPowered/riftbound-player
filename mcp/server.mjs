import { expandDamageAllocation } from './choices.mjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { rulesPrimer } from './view.mjs';
import { compactDecision } from './presentation.mjs';
import { DecisionError } from './client.mjs';

const gameId = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/).describe('Game code returned by create_game or join_game.');
const seq = z.number().int().min(-1).describe('Exact seq from the latest decision; -1 is the initial position.');
const id = z.string().min(1).max(512);
const picks = z.array(id).max(200);
const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

export function createServer(client) {
  const server = new McpServer({ name: 'riftbound-player', version: '1.1.0' }, { instructions: rulesPrimer });
  let tail = Promise.resolve();
  function tool(name, description, schema, readOnly, handler, raw = false) {
    server.registerTool(name, {
      description, inputSchema: schema,
      annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly, openWorldHint: true },
    }, (args) => {
      const result = tail.then(async () => {
        try {
          const result = await handler(args);
          return raw ? result : text(args.detail === 'full' ? result : compactDecision(result));
        } catch (error) {
          if (error instanceof DecisionError) return { isError: true, ...text({ error: error.code,
            message: error.message, decision: compactDecision(error.decision) }) };
          return { isError: true, content: [{ type: 'text', text: error instanceof z.ZodError
            ? 'The service returned an incompatible response. No unvalidated payload was exposed.'
            : error instanceof Error ? error.message : 'Player request failed.' }] };
        }
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    });
  }
  tool('get_rules', 'Read the Riftbound rules primer and the required play/retry loop before playing.', {}, true, () => ({ rules: rulesPrimer }));
  tool('list_decks', 'List public decks already validated by the game server. Omit deck IDs on create/join for server-selected decks.', {}, true, () => client.decks());
  tool('list_games', 'List games owned by this local agent profile, including unresolved intent IDs. Does not inspect other users or hidden state.', {}, true, () => client.games());
  tool('create_game', 'Create a game as seat 0. Default opponent is the built-in bot. Use invite for a human or an agent in another profile. Generate one UUID request_id per intended game and reuse it unchanged after failures. Returns join and spectator links.', {
    request_id: z.string().uuid(), opponent: z.enum(['bot', 'invite']).default('bot'),
    deck_id: z.string().uuid().optional(), opponent_deck_id: z.string().uuid().optional(),
  }, false, (args) => client.create(args));
  tool('join_game', 'Join an invite game or resume your existing seat using this profile. The server assigns the seat; a game code grants no control of occupied seats.', {
    game_id: gameId, deck_id: z.string().uuid().optional(),
  }, false, (args) => client.join(args));
  tool('get_decision', 'Read your current private view, legal move IDs, choices, card text, recent events and deadline. Player 0 is always you. Reconnects as needed. Use inspect_card for optional art/full modeled behavior.', {
    game_id: gameId, detail: z.enum(['compact', 'full']).default('compact').describe('Compact omits false/null/empty object fields and keeps three recent event batches. Full preserves exact fields and all retained history.'),
  }, true, ({ game_id }) => client.decision(game_id));
  tool('wait_for_decision', 'Wait up to 25 seconds for a new actionable decision (including reactions/choices) or game end. Pass the previous cursor; repeat if timedOut. Do not submit moves while waiting or rely on MCP to wake a stopped host.', {
    game_id: gameId, after_cursor: z.string().optional(), timeout_ms: z.number().int().min(0).max(25_000).default(20_000),
  }, true, ({ game_id, after_cursor, timeout_ms }) => client.wait(game_id, after_cursor, timeout_ms));
  tool('play_move', 'Play one exact legal move ID from the latest decision, including pass/setup/ability moves. Returns the receipt and updated decision. If outcome is pending, call retry_pending.', {
    game_id: gameId, seq, move_id: id,
  }, false, ({ game_id, seq, move_id }) => client.act(game_id, seq, { type: 'PerformLegalMove', moveId: move_id }));
  tool('move_group', 'Move two or more units together as ONE atomic move to the same battlefield. Supply distinct MOVE_UNIT capability IDs with groupable=true from one decision; use play_move for an already-grouped capability.', {
    game_id: gameId, seq, move_ids: z.array(id).min(2).max(200).refine((ids) => new Set(ids).size === ids.length, 'Move IDs must be distinct'),
  }, false, ({ game_id, seq, move_ids }) => client.act(game_id, seq, { type: 'PerformLegalMoveGroup', moveIds: move_ids }));
  tool('answer_choice', 'Answer your current target, payment, mode, optional effect, allocation or ordering choice. Use candidate IDs exactly, respecting min/max/group constraints and required ordering. The engine validates the selection.', {
    game_id: gameId, seq, request_id: id, picks,
  }, false, ({ game_id, seq, request_id, picks }) => client.act(game_id, seq, { type: 'PerformChoice', requestId: request_id, picks }));
  tool('assign_damage', 'Assign combat damage as ordered target/count pairs. Counts must total the current pool. Finish lethal on each target before the next; obey Tank/Backline priority. Expands your counts exactly; the engine validates combat legality.', {
    game_id: gameId, seq, request_id: id,
    allocations: z.array(z.object({ targetId: id, damage: z.number().int().min(1).max(200) })).max(200),
  }, false, async ({ game_id, seq, request_id, allocations }) => {
    const view = await client.decision(game_id);
    if (view.seq !== seq || view.choice?.requestId !== request_id) throw new DecisionError('Use the current combat damage request.', 'stale_decision', view);
    const picks = expandDamageAllocation(allocations, view);
    return client.act(game_id, seq, { type: 'PerformChoice', requestId: request_id, picks });
  });
  tool('mulligan', 'When decision is mulligan, recycle zero, one or two distinct card instance IDs from your hand. An empty array keeps your hand.', {
    game_id: gameId, seq, recycle_instance_ids: z.array(id).max(2).refine((ids) => new Set(ids).size === ids.length, 'Cards must be distinct'),
  }, false, ({ game_id, seq, recycle_instance_ids }) => client.act(game_id, seq, { type: 'PerformMulligan', recycleInstanceIds: recycle_instance_ids }));
  tool('cancel_optional', 'Cancel an accepted optional effect while its follow-on choice is pending, refunding its cost through the existing engine cancellation path. choice_id is that current request ID.', {
    game_id: gameId, seq, choice_id: id,
  }, false, ({ game_id, seq, choice_id }) => client.act(game_id, seq, { type: 'PerformCancelOptional', choiceId: choice_id }));
  tool('retry_pending', 'Recover the exact last unresolved action after a timeout/disconnection/restart. Reuses the saved intent ID and checks the server receipt; never changes the requested move.', {
    game_id: gameId,
  }, false, ({ game_id }) => client.retry(game_id));
  tool('inspect_card', 'Inspect a card currently visible to your seat. Returns printed text, frozen in-game IR, and optionally the actual card IMAGE as MCP image content. Compare art/text to engine behavior to identify suspected unsupported rules; art can predate errata. No hidden-card lookup or rules editing.', {
    game_id: gameId, card_id: id, instance_id: id.optional().describe('Optional visible instance ID, for copied/transformed cards or multiple versions in play.'), include_image: z.boolean().default(true),
  }, true, ({ game_id, card_id, include_image, instance_id }) => client.inspect(game_id, card_id, include_image, instance_id), true);
  return server;
}
