import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { PlayerClient } from '../client.mjs';
import { openStore } from '../store.mjs';
import { configFromEnv, httpBase, socketBase } from '../config.mjs';
import { decisionKind, decisionView, snapshotSchema } from '../view.mjs';
import { permittedArtUrl, readCardArt } from '../art.mjs';

const incarnationId = '72595f98-8ed3-4329-9434-c31bfe1e66ad';
const card = (id) => ({ id, name: id, classification: { type: 'UNIT' }, cost: { energy: 1 }, stats: { might: 2 }, abilities: [] });
const instance = (id) => ({ instanceId: `i-${id}`, card: card(id), ownerId: 0 });
const move = (id, kind = 'ADVANCE_PHASE') => ({ id, kind, label: id, action: kind === 'MOVE_UNIT'
  ? { type: 'MoveUnit', playerId: 0, instanceId: id, battlefieldId: 'battlefield' }
  : { type: 'AdvancePhase', playerId: 0 } });
function snapshot() {
  return {
    type: 'Snapshot', seat: 0, seq: -1,
    state: { players: [{ id: 0, hand: [instance('mine')], deck: [instance('a'), instance('a'), instance('b')] }, { id: 1, hand: [instance('HIDDEN')], deck: [instance('HIDDEN')] }], turn: { activePlayer: 0, phase: 'ACTION' } },
    events: [], legalMoves: [move('pass'), move('concede', 'CONCEDE')],
    displayCards: { mine: { textPlain: 'Printed rules', imageUrl: 'https://cmsassets.rgpub.io/sanity/images/test.png' } },
  };
}
async function fixture(t, options = {}) {
  let current = snapshot(), drop = false, createCalls = 0, ticketCalls = 0, applied = 0;
  const intents = [], tickets = new Map();
  const http = createServer(async (req, res) => {
    const body = req.method === 'POST' ? JSON.parse(await Array.fromAsync(req).then((chunks) => Buffer.concat(chunks).toString())) : null;
    const respond = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (req.url === '/lobby/games') {
      createCalls++; options.onCreate?.(body); respond({ gameId: 'TEST1', incarnationId, seat: 0 });
    } else if (req.url === '/lobby/games/TEST1/join') {
      assert.equal(body.expectedIncarnationId, incarnationId); respond({ gameId: 'TEST1', incarnationId, seat: 0 });
    } else if (req.url === '/game/TEST1/ticket') {
      ticketCalls++;
      assert.equal(req.headers.authorization, 'Bearer test-guest');
      assert.equal(body.mode, 'PLAYER'); assert.equal(body.expectedIncarnationId, incarnationId);
      const ticket = randomUUID(); tickets.set(ticket, true); respond({ ticket });
    } else respond({}, 404);
  });
  const wss = new WebSocketServer({ server: http });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    assert.deepEqual([...url.searchParams.keys()], ['ticket']); assert(tickets.delete(url.searchParams.get('ticket')));
    if (options.waiting) { ws.send(JSON.stringify({ type: 'Waiting' })); ws.close(); return; }
    ws.send(JSON.stringify(current));
    ws.on('message', (raw) => {
      const intent = JSON.parse(raw); intents.push(intent);
      if (current.lastReceipt?.intentId !== intent.intentId) {
        applied++;
        current = { ...current, seq: current.seq + 1, lastReceipt: { intentId: intent.intentId, status: options.receiptStatus ?? 'ACCEPTED', seq: current.seq + 1 }, legalMoves: [move(`pass-${current.seq + 1}`), move(`concede-${current.seq + 1}`, 'CONCEDE')] };
      }
      if (drop) { drop = false; ws.terminate(); return; }
      ws.send(JSON.stringify(current));
    });
  });
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  const directory = mkdtempSync(join(tmpdir(), 'riftbound-player-test-'));
  const api = `http://127.0.0.1:${http.address().port}`;
  const store = openStore(directory, api), config = { api, web: 'https://riftboundvs.com' }, auth = { token: async () => 'test-guest' };
  const client = new PlayerClient({ config, store, auth });
  t.after(async () => {
    client.close(); store.close();
    for (const socket of wss.clients) socket.terminate();
    await new Promise((resolve) => wss.close(resolve)); await new Promise((resolve) => http.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  });
  return { client, store, config, auth, directory, intents,
    get ticketCalls() { return ticketCalls; },
    get createCalls() { return createCalls; }, get applied() { return applied; }, dropNext: () => { drop = true; },
    set: (value) => { current = value; for (const ws of wss.clients) ws.send(JSON.stringify(current)); },
  };
}
test('bot default; journaled create retries never change payload; invite is explicit', async (t) => {
  const f = await fixture(t, { onCreate: (body) => assert.equal(body.vsBot, true) });
  const request_id = randomUUID(), first = await f.client.create({ request_id });
  assert.equal(first.watchUrl, 'https://riftboundvs.com/spectate/TEST1');
  assert.deepEqual(await f.client.create({ request_id }), first); assert.equal(f.createCalls, 1);
  await assert.rejects(f.client.create({ request_id, opponent: 'invite' }), /different create/);
  await f.client.join({ game_id: 'TEST1' });
  const invite = await fixture(t, { onCreate: (body) => assert.equal(body.vsBot, false) });
  await invite.client.create({ request_id: randomUUID(), opponent: 'invite' });
});
test('lost accepted response recovers exactly once after profile restart', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const view = await f.client.decision('TEST1'); f.dropNext();
  assert.equal((await f.client.act('TEST1', view.seq, { type: 'PerformLegalMove', moveId: 'pass' })).outcome, 'pending');
  assert(f.store.data.games.TEST1.pending);
  await assert.rejects(f.client.act('TEST1', view.seq, { type: 'PerformLegalMove', moveId: 'pass' }), /unresolved/);
  f.client.close(); f.store.close();
  const reopened = openStore(f.directory, f.config.api), resumed = new PlayerClient({ config: f.config, store: reopened, auth: f.auth });
  try {
    assert.equal((await resumed.retry('TEST1')).outcome, 'accepted'); assert.equal(f.applied, 1);
    assert.equal(reopened.data.games.TEST1.pending, null); assert.equal(f.intents.length, 1);
  } finally { resumed.close(); reopened.close(); }
});
test('stale/invented moves fail before transport; receipts carry new decision', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() }); await f.client.decision('TEST1');
  await assert.rejects(f.client.act('TEST1', 20, { type: 'PerformLegalMove', moveId: 'pass' }), /Stale/);
  await assert.rejects(f.client.act('TEST1', -1, { type: 'PerformLegalMove', moveId: 'invented' }), /not in/);
  const result = await f.client.act('TEST1', -1, { type: 'PerformLegalMove', moveId: 'pass' });
  assert.equal(result.outcome, 'accepted'); assert.equal(result.seq, 0); assert.equal(f.intents.length, 1); assert.equal(f.intents[0].baseSeq, -1);
});
test('choice ordering and atomic movement groups survive transport', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const choosing = snapshot(); choosing.state.pendingChoice = { request: { requestId: 'order-1', chooser: 0, kind: 'ORDER', candidates: [{ id: 'x' }, { id: 'y' }], min: 2, max: 2 } }; f.set(choosing);
  assert.equal((await f.client.decision('TEST1')).decision, 'choice');
  await f.client.act('TEST1', -1, { type: 'PerformChoice', requestId: 'order-1', picks: ['y', 'x'] }); assert.deepEqual(f.intents[0].picks, ['y', 'x']);
  const grouping = snapshot(); grouping.seq = 1; grouping.legalMoves = ['a', 'b'].map((id) => ({ ...move(id, 'MOVE_UNIT'), targetBattlefieldId: 'battlefield' })); f.set(grouping);
  await new Promise((resolve) => setTimeout(resolve, 10));
  await f.client.act('TEST1', 1, { type: 'PerformLegalMoveGroup', moveIds: ['a', 'b'] }); assert.deepEqual(f.intents[1].moveIds, ['a', 'b']);
});
test('off-turn concede does not wake wait; a reaction does', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const waiting = snapshot(); waiting.state.turn.activePlayer = 1; waiting.legalMoves = [move('concede', 'CONCEDE')]; f.set(waiting);
  const before = await f.client.decision('TEST1'); assert.equal(before.decision, 'waiting');
  const idle = await f.client.wait('TEST1', before.cursor, 10);
  assert.equal(idle.timedOut, true);
  assert.equal(idle.position, undefined); assert.equal(idle.cards, undefined);
  assert.equal(idle.cursor, before.cursor); assert.equal(idle.decision, 'waiting');
  const promise = f.client.wait('TEST1', before.cursor, 1000); f.set({ ...waiting, seq: 0, legalMoves: [move('pass-response', 'CLOSE_REACTION_WINDOW')] });
  const reaction = await promise; assert.equal(reaction.decision, 'move'); assert.equal(reaction.position.turn.activePlayer, 1);
});
test('wait wakes for an off-turn choice and game end without a new ticket', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const waiting = snapshot(); waiting.state.turn.activePlayer = 1; waiting.legalMoves = [move('concede', 'CONCEDE')]; f.set(waiting);
  const before = await f.client.decision('TEST1');
  const choiceWait = f.client.wait('TEST1', before.cursor, 1000);
  f.set({ ...waiting, seq: 0, state: { ...waiting.state, pendingChoice: { request: { requestId: 'target', chooser: 0, candidates: [{ id: 'unit' }], min: 1, max: 1 } } } });
  const choice = await choiceWait;
  assert.equal(choice.decision, 'choice'); assert.equal(choice.timedOut, undefined);
  const endWait = f.client.wait('TEST1', choice.cursor, 1000);
  f.set({ ...waiting, seq: 1, state: { ...waiting.state, winner: 1 } });
  const ended = await endWait;
  assert.equal(ended.decision, 'finished'); assert.equal(ended.timedOut, undefined);
  assert.equal(f.ticketCalls, 1, 'live waits consume socket updates without polling the server');
});
test('waiting lobby returns promptly and preserves incarnation', async (t) => {
  const options = { waiting: true };
  const f = await fixture(t, options); await f.client.create({ request_id: randomUUID(), opponent: 'invite' });
  assert.equal((await f.client.decision('TEST1')).decision, 'waiting_for_opponent'); assert.equal((await f.client.wait('TEST1', undefined, 0)).timedOut, true);
  assert.equal((await f.client.wait('TEST1', undefined, 100)).timedOut, true);
  assert.equal(f.ticketCalls, 1, 'closed waiting sockets must not trigger a tight reconnect loop');
  options.waiting = false;
  assert.equal((await f.client.wait('TEST1', undefined, 3000)).decision, 'move');
  assert.equal(f.ticketCalls, 2);
});
test('inspection returns actual MCP image; hidden IDs never cause fetches', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() }); await f.client.decision('TEST1');
  let fetches = 0; f.client.fetcher = async () => { fetches++; return new Response(Buffer.from('image-data'), { headers: { 'content-type': 'image/png' } }); };
  await assert.rejects(f.client.inspect('TEST1', 'opponent-secret', true), /not visible/); await assert.rejects(f.client.inspect('TEST1', 'HIDDEN', true), /not visible/); assert.equal(fetches, 0);
  const inspected = await f.client.inspect('TEST1', 'mine', true); assert.equal(inspected.content[1].type, 'image'); assert.equal(inspected.content[1].data, Buffer.from('image-data').toString('base64'));
  assert.equal(JSON.parse(inspected.content[0].text).inGameModel.name, 'mine'); assert.equal((await f.client.inspect('TEST1', 'mine', false)).content.length, 1); assert.equal(fetches, 1);
});
test('compact state preserves rule fields but not diagnostics or apparent deck order', () => {
  const raw = snapshot(); raw.state.futureRule = { amount: 42 }; raw.decisionTrace = { secret: 'never expose' };
  const view = decisionView(snapshotSchema.parse(raw), 'cursor', Date.now());
  assert.deepEqual(view.position.players[0].deckComposition, [{ cardId: 'a', count: 2 }, { cardId: 'b', count: 1 }]); assert.deepEqual(view.position.players[1].deckComposition, []);
  assert.equal(view.position.players[1].deckCount, 1); assert.equal(view.position.futureRule.amount, 42); assert(!JSON.stringify(view).includes('never expose')); assert(!JSON.stringify(view).includes('"abilities"'));
  assert.equal(decisionKind({ ...raw, state: { ...raw.state, winner: 1 } }), 'finished'); assert.equal(decisionKind({ ...raw, state: { ...raw.state, mulliganPending: [0] } }), 'mulligan');
});
test('private profile persistence, environment isolation and locking', () => {
  const dir = mkdtempSync(join(tmpdir(), 'riftbound-profile-test-'));
  try {
    const store = openStore(dir, 'env'); store.data.storage.secret = 'private-test-token'; store.save();
    assert.equal(statSync(join(dir, 'session.json')).mode & 0o777, 0o600); assert.equal(statSync(dir).mode & 0o777, 0o700); assert.throws(() => openStore(dir, 'env'), /locked/); store.close();
    assert.throws(() => openStore(dir, 'other'), /different server/); const again = openStore(dir, 'env'); assert.equal(again.data.storage.secret, 'private-test-token'); again.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('URL/key guards and image limits prevent arbitrary downloads', async () => {
  assert.equal(configFromEnv({}).profile, 'default'); assert.throws(() => configFromEnv({ RIFTBOUND_PROFILE: '../escape' })); assert.throws(() => configFromEnv({ RIFTBOUND_PUBLISHABLE_KEY: 'service-role' }));
  assert.throws(() => httpBase('http://remote.example')); assert.throws(() => httpBase('https://user:secret@remote.example')); assert.throws(() => socketBase('https://api.riftboundvs.com', 'wss://evil.example'));
  assert.equal(socketBase('https://api.riftboundvs.com', 'wss://v1-15-2.engine.riftboundvs.com'), 'wss://v1-15-2.engine.riftboundvs.com');
  assert.equal(permittedArtUrl('http://127.0.0.1/secret'), false); assert.equal(permittedArtUrl('https://cmsassets.rgpub.io.evil.example/a'), false);
  let called = false; const result = await readCardArt('http://127.0.0.1/private', async () => { called = true; }); assert(result.unavailable); assert.equal(called, false);
  await assert.rejects(readCardArt('https://cmsassets.rgpub.io/a', async () => new Response('svg', { headers: { 'content-type': 'image/svg+xml' } })), /format/);
  await assert.rejects(readCardArt('https://cmsassets.rgpub.io/a', async () => new Response('huge', { headers: { 'content-type': 'image/png', 'content-length': '99999999' } })), /size/);
});

test('unresolved evidence survives intervening snapshots until the model reads again', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() }); await f.client.decision('TEST1');
  f.set({ ...snapshot(), seq: 1, events: [{ type: 'Unresolved', op: 'UNSUPPORTED', detail: 'printed clause' }] });
  f.set({ ...snapshot(), seq: 2, events: [{ type: 'CardDrawn', playerId: 1 }] });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const view = await f.client.decision('TEST1');
  assert.equal(view.unresolvedEvents[0].seq, 1);
  assert.equal(view.unresolvedEvents[0].events[0].detail, 'printed clause');
  assert.equal(view.recentEvents.length, 2);
});

test('inspection can pin the exact visible instance when copies have different models', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const board = snapshot(); board.state.players[0].base = [{ ...instance('mine'), instanceId: 'copy', card: { ...card('mine'), stats: { might: 9 } } }];
  f.set(board); await f.client.decision('TEST1');
  const original = JSON.parse((await f.client.inspect('TEST1', 'mine', false, 'i-mine')).content[0].text);
  const copied = JSON.parse((await f.client.inspect('TEST1', 'mine', false, 'copy')).content[0].text);
  assert.equal(original.inGameModel.stats.might, 2); assert.equal(copied.inGameModel.stats.might, 9);
  await assert.rejects(f.client.inspect('TEST1', 'mine', false, 'enemy-secret'), /not visible/);
});

test('shutdown interrupts a waiter and cannot reconnect the closed player', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const board = snapshot(); board.legalMoves = [move('concede', 'CONCEDE')]; f.set(board);
  const before = await f.client.decision('TEST1');
  const waiting = f.client.wait('TEST1', before.cursor, 10000);
  const rejection = assert.rejects(waiting, /closed/);
  await new Promise((resolve) => setTimeout(resolve, 10));
  f.client.close(); await rejection;
  await assert.rejects(f.client.decision('TEST1'), /closed/);
});

test('an unknown receipt cannot acknowledge or discard an unresolved intent', async (t) => {
  const f = await fixture(t, { receiptStatus: 'UNKNOWN' });
  await f.client.create({ request_id: randomUUID() }); await f.client.decision('TEST1');
  const result = await f.client.act('TEST1', -1, { type: 'PerformLegalMove', moveId: 'pass' });
  assert.equal(result.outcome, 'pending'); assert(f.store.data.games.TEST1.pending);
  await assert.rejects(f.client.retry('TEST1'), /Invalid player snapshot/);
});

test('server-driven free phases wait without hiding reactions, choices or setup', () => {
  const raw = snapshot(); raw.state.turn.phase = 'BEGINNING';
  assert.equal(decisionKind(raw), 'waiting');
  raw.state.reactionWindow = { priorityPlayer: 0 };
  assert.equal(decisionKind(raw), 'move');
  delete raw.state.reactionWindow;
  raw.state.pendingChoice = { request: { chooser: 0 } };
  assert.equal(decisionKind(raw), 'choice');
  delete raw.state.pendingChoice;
  raw.state.battlefieldSelectionPending = [0];
  assert.equal(decisionKind(raw), 'move');
  delete raw.state.battlefieldSelectionPending;
  raw.state.mulliganPending = [0, 1];
  assert.equal(decisionKind(raw), 'mulligan');
});

test('already-grouped movement is playable but cannot be nested in move_group', async (t) => {
  const f = await fixture(t); await f.client.create({ request_id: randomUUID() });
  const board = snapshot();
  board.legalMoves = [move('single', 'MOVE_UNIT'), { ...move('group', 'MOVE_UNIT'), action: { type: 'MoveUnits', playerId: 0, instanceIds: ['a', 'b'], battlefieldId: 'battlefield' } }].map((move) => ({ ...move, targetBattlefieldId: 'battlefield' }));
  f.set(board);
  const view = await f.client.decision('TEST1');
  assert.equal(view.legalMoves[0].groupable, true); assert.equal(view.legalMoves[1].groupable, false);
  await assert.rejects(f.client.act('TEST1', -1, { type: 'PerformLegalMoveGroup', moveIds: ['single', 'group'] }), /individual unit moves/);
  assert.equal(f.intents.length, 0);
  assert.equal((await f.client.act('TEST1', -1, { type: 'PerformLegalMove', moveId: 'group' })).outcome, 'accepted');
});
