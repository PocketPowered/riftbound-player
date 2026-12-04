import test from 'node:test';
import assert from 'node:assert/strict';
import { actionCall, actionSchemaFor, forcedAction, runPlayer } from '../runner.mjs';
import { compactDecision, DecisionContext } from '../presentation.mjs';

const pass = { id: 'pass', kind: 'CLOSE_REACTION_WINDOW', label: 'Pass' };
const concede = { id: 'quit', kind: 'CONCEDE', label: 'Concede' };
const view = (seq = 0) => ({ gameId: 'TEST', cursor: String(seq), seq, decision: 'move', pendingIntent: null,
  position: { players: [{ id: 0, score: 0, hand: [] }, { id: 1, score: 0 }], turn: { activePlayer: 0, phase: 'ACTION' } },
  legalMoves: [pass, concede], cards: [{ id: 'unit', name: 'Unit', text: 'Original text' }], events: [] });
const result = (data, isError = false) => ({ isError, content: [{ type: 'text', text: JSON.stringify(data) }] });
const chosen = { action: { kind: 'play_move', ids: ['pass'], includeImage: false, reason: 'Pass.' } };

test('forced steps exclude real reactions, choices, mulligans and specialized unit combinations', () => {
  assert(forcedAction(view()));
  for (const decision of ['choice', 'mulligan', 'waiting', 'finished']) assert.equal(forcedAction({ ...view(), decision }), null);
  assert.equal(forcedAction({ ...view(), pendingIntent: 'pending' }), null);
  assert.equal(forcedAction({ ...view(), legalMoves: [pass, { id: 'react', kind: 'PLAY_CARD' }, concede] }), null);
  assert.equal(forcedAction({ ...view(), legalMoves: [{ id: 'move', kind: 'MOVE_UNIT' }, concede] }), null);
  assert.equal(forcedAction({ ...view(), legalMoves: [concede] }), null);
});

test('runner waits through timeouts without model calls, then uses receipt decision', async () => {
  const calls = []; let models = 0;
  const responses = [view(), { outcome: 'accepted', decision: 'waiting', cursor: '1', seq: 1 },
    { timedOut: true, decision: 'waiting', cursor: '1' }, { ...view(2), legalMoves: [pass, { id: 'spell', kind: 'PLAY_CARD' }, concede] },
    { ...view(3), outcome: 'accepted', decision: 'finished', position: { winner: 0 } }];
  const run = await runPlayer({ gameId: 'TEST', call: async (request) => { calls.push(request.name); return result(responses.shift()); }, choose: async () => { models++; return chosen; } });
  assert.deepEqual(calls, ['get_decision', 'play_move', 'wait_for_decision', 'wait_for_decision', 'play_move']);
  assert.equal(models, 1); assert.equal(run.forced, 1); assert.equal(run.actions, 2); assert.equal(run.idleTimeouts, 1); assert(run.completed);
});

test('pending intent is recovered before choosing anything; stale response supplies new decision', async () => {
  const calls = []; let models = 0;
  const responses = [result({ decision: 'waiting', pendingIntent: 'intent' }),
    result({ ...view(1), outcome: 'accepted', legalMoves: [pass, { id: 'spell', kind: 'PLAY_CARD' }] }),
    result({ error: 'stale_decision', message: 'Stale', decision: { ...view(2), legalMoves: [pass, { id: 'spell', kind: 'PLAY_CARD' }] } }, true),
    result({ ...view(3), outcome: 'accepted', decision: 'finished' })];
  const run = await runPlayer({ gameId: 'TEST', call: async (request) => { calls.push(request.name); return responses.shift(); }, choose: async () => { models++; return chosen; } });
  assert.deepEqual(calls, ['get_decision', 'retry_pending', 'play_move', 'play_move']);
  assert.equal(models, 2); assert.equal(run.errors, 1); assert.equal(run.actions, 2);
});

test('compact view keeps numeric zero, unknown rule fields, choice constraints and unresolved evidence', () => {
  const source = { ...view(), choice: { min: 0, max: 2, ordered: true, groups: [{ min: 1, max: 1 }] },
    unresolvedEvents: [{ seq: 0, events: [{ type: 'Unresolved', detail: 'unsupported rule' }] }],
    recentEvents: Array.from({ length: 10 }, (_, seq) => ({ seq, events: [{ type: 'Event' }] })) };
  source.position.newRule = { amount: 42, enabled: true };
  source.position.players[0].base = [{ instanceId: 'x', ownerId: 0, exhausted: false, damage: 0, mightModifiers: [] }];
  const compact = compactDecision(source);
  assert.equal(compact.position.players[0].base[0].ownerId, 0);
  assert.equal(compact.position.players[0].base[0].damage, 0);
  assert.equal(compact.position.players[0].base[0].exhausted, undefined);
  assert.deepEqual(compact.choice, source.choice); assert.deepEqual(compact.unresolvedEvents, source.unresolvedEvents);
  assert.equal(compact.recentEvents.length, 3); assert.equal(source.recentEvents.length, 10);
  assert.deepEqual(compact.position.newRule, source.position.newRule);
});

test('card cache commits only after a successful model turn and is isolated per conversation', () => {
  const a = new DecisionContext(), b = new DecisionContext(), source = view();
  assert.equal(a.prepare(source).cards.length, 1); assert.equal(a.prepare(source).cards.length, 1);
  a.commit(source); assert.equal(a.prepare(source).cards.length, 0); assert.equal(b.prepare(source).cards.length, 1);
  assert.equal(a.prepare({ ...source, cards: [{ ...source.cards[0], text: 'Transformed text' }] }).cards.length, 1);
});

test('invalid choices and concession never submit; group movement stays atomic', () => {
  assert.throws(() => actionCall({ kind: 'play_move', ids: ['quit'] }, view()));
  assert.throws(() => actionCall({ kind: 'answer_choice', ids: ['foreign'] }, { ...view(), decision: 'choice', choice: { requestId: 'c', min: 1, max: 1, candidates: [{ id: 'mine' }] } }));
  const group = { ...view(), legalMoves: ['a', 'b'].map((id) => ({ id, kind: 'MOVE_UNIT', groupable: true, targetBattlefieldId: 'bf0' })) };
  assert.deepEqual(actionCall({ kind: 'move_group', ids: ['a', 'b'] }, group).arguments.move_ids, ['a', 'b']);
  assert.throws(() => actionCall({ kind: 'move_group', ids: ['a', 'a'] }, group));
});

test('an elapsed or aborted budget never submits the late model action', async () => {
  const stop = new AbortController(); let calls = 0;
  const run = await runPlayer({ gameId: 'TEST', signal: stop.signal, initialView: view(), autoForced: false,
    choose: async () => { stop.abort(); return chosen; }, call: async () => { calls++; } });
  assert.equal(calls, 0); assert.equal(run.stopReason, 'interrupted'); assert.equal(run.actions, 0);
});


test('structured output binds each action to its own IDs and combat damage count', () => {
  const decision = { ...view(), decision: 'choice', choice: { min: 3, max: 3, candidates: [{ id: 'enemy-a' }, { id: 'enemy-b' }] } };
  const variants = actionSchemaFor(decision).properties.action.anyOf;
  const choice = variants.find((variant) => variant.properties.kind.enum[0] === 'answer_choice');
  assert.equal(choice.properties.ids.minItems, 3); assert.equal(choice.properties.ids.maxItems, 3);
  assert.deepEqual(choice.properties.ids.items.enum, ['enemy-a', 'enemy-b']);
  assert(!variants.some((variant) => variant.properties.kind.enum[0] === 'play_move'));
  const request = actionCall({ kind: 'answer_choice', ids: ['enemy-a', 'enemy-a', 'enemy-a'] }, decision);
  assert.deepEqual(request.arguments.picks, ['enemy-a', 'enemy-a', 'enemy-a']);
});

test('an invite lobby without a cursor waits without sending a null cursor', async () => {
  const calls = [];
  const run = await runPlayer({ gameId: 'TEST', initialView: { gameId: 'TEST', decision: 'waiting', cursor: null },
    call: async (request) => { calls.push(request); return result({ ...view(1), decision: 'finished' }); },
    choose: async () => { throw new Error('Lobby must not invoke the model'); } });
  assert.equal(calls[0].name, 'wait_for_decision');
  assert.equal(Object.hasOwn(calls[0].arguments, 'after_cursor'), false);
  assert.equal(run.completed, true);
});

test('budget expiry during inference returns a summary without submitting; early failures still throw', async (t) => {
  let now = 1000, calls = 0;
  t.mock.method(Date, 'now', () => now);
  const options = { gameId: 'TEST', initialView: view(), autoForced: false, maxDurationMs: 100,
    call: async () => { calls++; } };
  await assert.rejects(runPlayer({ ...options, choose: async () => { throw new Error('Provider unavailable'); } }), /Provider unavailable/);
  const run = await runPlayer({ ...options, choose: async () => { now += 100; throw new Error('Model decision timed out.'); } });
  assert.equal(run.stopReason, 'budget');
  assert.equal(run.actions, 0);
  assert.equal(calls, 0);
});

const combatView = () => ({ ...view(), decision: 'choice',
  position: { ...view().position, pendingChoice: { purpose: { type: 'com.pocketpowered.riftboundvs.engine.resolution.ChoicePurpose.AssignCombatDamage' } } },
  choice: { requestId: 'damage', min: 7, max: 7, candidates: [{ id: 'drummer' }, { id: 'drake' }] } });

test('counted combat answers preserve target order and expand exact amounts', () => {
  const decision = combatView();
  const variants = actionSchemaFor(decision).properties.action.anyOf;
  assert(variants.some((variant) => variant.properties.kind.enum[0] === 'assign_damage'));
  assert(!variants.some((variant) => variant.properties.kind.enum[0] === 'answer_choice'));
  const action = { kind: 'assign_damage', ids: [], allocations: [{ targetId: 'drummer', damage: 4 }, { targetId: 'drake', damage: 3 }] };
  assert.deepEqual(actionCall(action, decision).arguments.picks, ['drummer', 'drummer', 'drummer', 'drummer', 'drake', 'drake', 'drake']);
  // No tactical repair: the engine must reject a nonlethal split even when arithmetic is correct.
  const split = { ...action, allocations: [{ targetId: 'drummer', damage: 2 }, { targetId: 'drake', damage: 5 }] };
  assert.deepEqual(actionCall(split, decision).arguments.picks, ['drummer', 'drummer', 'drake', 'drake', 'drake', 'drake', 'drake']);
  for (const allocations of [[], [{ targetId: 'drummer', damage: 6 }], [{ targetId: 'drummer', damage: 8 }],
    [{ targetId: 'foreign', damage: 7 }], [{ targetId: 'drummer', damage: 7.5 }], [{ targetId: 'drummer', damage: -1 }]]) {
    assert.throws(() => actionCall({ ...action, allocations }, decision));
  }
  assert.throws(() => actionCall(action, { ...decision, position: view().position }));
  assert.throws(() => actionCall({ ...action, ids: ['drummer'] }, decision));
});
