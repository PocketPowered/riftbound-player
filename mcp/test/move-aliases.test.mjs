import test from 'node:test';
import assert from 'node:assert/strict';
import { modelMoveView, resolveModelAction } from '../move-aliases.mjs';
import { runPlayer } from '../runner.mjs';

const view = (seq = 51) => ({ gameId: 'GAME', seq, decision: 'move',
  position: { players: [{ id: 0, hand: [] }, { id: 1 }], turn: { phase: 'ACTION', activePlayer: 0 } },
  legalMoves: [
    { id: 'opaque-retreat-a', kind: 'MOVE_UNIT', label: 'Move Recruit to Base', sourceInstanceId: 'a', targetBattlefieldId: 'base', groupable: true },
    { id: 'opaque-retreat-b', kind: 'MOVE_UNIT', label: 'Move Recruit to Base', sourceInstanceId: 'b', targetBattlefieldId: 'base', groupable: true },
    { id: 'opaque-pass', kind: 'ADVANCE_PHASE', label: 'End Action phase' },
  ], cards: [] });

test('readable aliases preserve distinct capabilities, destinations and group order', () => {
  const original = view(), presented = modelMoveView(original);
  assert(presented.legalMoves[0].id.includes('_to_base_'));
  assert.notEqual(presented.legalMoves[0].id, presented.legalMoves[1].id);
  assert.equal(original.legalMoves[0].id, 'opaque-retreat-a');
  const action = { kind: 'move_group', ids: [presented.legalMoves[1].id, presented.legalMoves[0].id] };
  assert.deepEqual(resolveModelAction(action, original, presented).ids, ['opaque-retreat-b', 'opaque-retreat-a']);
  const newer = view(52), newerMenu = modelMoveView(newer);
  assert.throws(() => resolveModelAction(action, newer, newerMenu), /expired/);
  assert.throws(() => resolveModelAction(action, newer, presented), /another decision/);
  assert.throws(() => resolveModelAction(action, { ...original, gameId: 'OTHER' }, presented), /another decision/);
  const choice = { kind: 'answer_choice', ids: ['a'] };
  assert.deepEqual(resolveModelAction(choice, original, presented), choice);
});

test('runner gives model aliases but sends only the exact original server capability', async () => {
  const sent = [];
  const result = await runPlayer({ gameId: 'GAME', initialView: view(), autoForced: false,
    choose: async ({ decision, schema }) => {
      assert(!JSON.stringify(decision).includes('opaque-'));
      const end = decision.legalMoves.find(move => move.kind === 'ADVANCE_PHASE');
      assert(schema.properties.action.anyOf.some(variant => variant.properties.ids.items.enum?.includes(end.id)));
      return { action: { kind: 'play_move', ids: [end.id] } };
    },
    call: async request => { sent.push(request); return { content: [{ type: 'text', text: JSON.stringify({ decision: 'finished', outcome: 'accepted' }) }] }; },
  });
  assert.equal(result.actions, 1);
  assert.equal(sent[0].arguments.move_id, 'opaque-pass');
  assert.equal(sent[0].arguments.seq, 51);
});
