import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { z } from 'zod';
import { socketBase } from './config.mjs';
import { compact, decisionKind, decisionView, snapshotSchema, visibleCards, visibleInstances } from './view.mjs';
import { readCardArt } from './art.mjs';

const admission = z.object({ gameId: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/), incarnationId: z.string().uuid(), seat: z.number().int().min(0).max(1) });
const ticketResponse = z.object({ ticket: z.string().min(1), webSocketBaseUrl: z.string().nullable().optional() });
const decksResponse = z.object({ decks: z.array(z.object({ id: z.string(), name: z.string(), domains: z.array(z.string()), legend_id: z.string(), champion_id: z.string() })) });

export class DecisionError extends Error {
  constructor(message, code, decision) {
    super(message);
    this.code = code;
    this.decision = decision;
  }
}

function waitForChange(events, timeoutMs) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); events.off('change', done); resolve(); };
    const timer = setTimeout(done, timeoutMs);
    events.once('change', done);
  });
}

class GameConnection {
  constructor(client, game) {
    this.client = client;
    this.game = game;
    this.events = new EventEmitter();
    this.status = 'disconnected';
    this.snapshot = null;
    this.cursor = null;
    this.receivedAt = 0;
    this.socket = null;
    this.fatal = null;
    this.recentEvents = [];
    this.unresolvedEvents = [];
    this.lastEventKey = null;
    this.retryAt = 0;
  }

  async connect() {
    if (this.client.closed) throw new Error('Player MCP is closed.');
    if (this.fatal) throw new Error(this.fatal);
    if (this.status === 'ready' && this.socket?.readyState === WebSocket.OPEN) return;
    if (this.status === 'waiting_for_opponent' && Date.now() < this.retryAt) return;
    if (this.connecting) return this.connecting;
    this.connecting = this.open().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  async open() {
    this.close();
    const ticket = ticketResponse.parse(await this.client.request(`/game/${encodeURIComponent(this.game.gameId)}/ticket`, {
      mode: 'PLAYER', expectedIncarnationId: this.game.incarnationId, includeUnitMight: true,
    }));
    if (this.client.closed) throw new Error('Player MCP is closed.');
    const base = socketBase(this.client.config.api, ticket.webSocketBaseUrl);
    const ws = new WebSocket(`${base}/game/${encodeURIComponent(this.game.gameId)}?ticket=${encodeURIComponent(ticket.ticket)}`, {
      handshakeTimeout: 15_000, maxPayload: 16 * 1024 * 1024, followRedirects: false,
    });
    this.socket = ws;
    this.status = 'connecting';
    this.snapshot = null;
    ws.on('message', (data) => {
      if (this.socket !== ws) return;
      try {
        const message = JSON.parse(data.toString());
        if (message.type === 'Snapshot') {
          const snapshot = snapshotSchema.parse(message);
          if (snapshot.seat !== this.game.seat) throw new Error('Wrong player seat.');
          const eventKey = JSON.stringify([snapshot.seq, snapshot.events]);
          if (snapshot.events.length && eventKey !== this.lastEventKey) {
            const entry = { seq: snapshot.seq, events: compact(snapshot.events) };
            this.recentEvents = [...this.recentEvents, entry].slice(-32);
            const unresolved = entry.events.filter((event) => String(event.type).endsWith('Unresolved'));
            if (unresolved.length) this.unresolvedEvents = [...this.unresolvedEvents, { seq: snapshot.seq, events: unresolved }].slice(-32);
            this.lastEventKey = eventKey;
          }
          this.snapshot = snapshot;
          this.cursor = randomUUID();
          this.receivedAt = Date.now();
          this.status = 'ready';
        } else if (message.type === 'Waiting') {
          this.status = 'waiting_for_opponent';
          this.retryAt = Date.now() + 2000;
        } else if (message.type === 'RecoveryRequired') {
          this.snapshot = null;
          this.status = 'disconnected';
          if (!message.retryable) this.fatal = 'The game requires server recovery and cannot be played safely.';
          ws.close();
        } else if (message.type === 'Rejected' && this.status !== 'ready') {
          this.status = 'disconnected';
          ws.close();
        }
        // Inspector/full-state, chat/presence and bot diagnostics are never surfaced by this client.
      } catch {
        this.fatal = 'Invalid player snapshot; gameplay stopped without exposing its payload.';
        this.snapshot = null;
        ws.close();
      }
      this.events.emit('change');
    });
    ws.on('error', () => { /* close below reports the failure without leaking a ticket URL */ });
    ws.on('close', () => {
      if (this.socket !== ws) return;
      if (this.status !== 'waiting_for_opponent') this.status = 'disconnected';
      this.events.emit('change');
    });
    const deadline = Date.now() + 20_000;
    while (this.status === 'connecting' && !this.fatal && Date.now() < deadline) {
      await waitForChange(this.events, deadline - Date.now());
    }
    if (this.fatal) throw new Error(this.fatal);
    if (!['ready', 'waiting_for_opponent'].includes(this.status)) {
      this.close();
      throw new Error('Game connection did not synchronize. Retry get_decision.');
    }
  }

  close() {
    const previous = this.socket;
    this.socket = null;
    previous?.terminate();
    this.status = 'disconnected';
    this.events.emit('change');
  }

  view() {
    const common = { gameId: this.game.gameId, incarnationId: this.game.incarnationId, pendingIntent: this.game.pending?.intentId ?? null };
    if (!this.snapshot || this.status !== 'ready') return { ...common, decision: this.status, cursor: this.cursor };
    return { ...common, ...decisionView(this.snapshot, this.cursor, this.receivedAt), recentEvents: this.recentEvents, unresolvedEvents: this.unresolvedEvents };
  }

  async sendPending() {
    await this.connect();
    const intent = this.game.pending;
    if (!intent) throw new Error('No pending action to retry.');
    if (!this.snapshot || this.status !== 'ready') return { outcome: 'pending', ...this.view() };
    const matched = () => this.snapshot?.lastReceipt?.intentId === intent.intentId;
    if (!matched()) {
      this.socket.send(JSON.stringify(intent));
      const deadline = Date.now() + 15_000;
      while (!matched() && this.status === 'ready' && Date.now() < deadline) {
        await waitForChange(this.events, deadline - Date.now());
      }
    }
    if (matched()) {
      const receipt = this.snapshot.lastReceipt;
      this.game.pending = null;
      this.client.store.save();
      return { outcome: receipt.status.toLowerCase(), receipt, ...this.view() };
    }
    return { outcome: 'pending', instruction: 'Call retry_pending with this game. Do not submit a different action until this intent is resolved.', ...this.view() };
  }
}

export class PlayerClient {
  constructor({ config, store, auth, fetcher = fetch }) {
    this.config = config;
    this.store = store;
    this.auth = auth;
    this.fetcher = fetcher;
    this.connections = new Map();
    this.closed = false;
    this.shutdown = new AbortController();
  }

  async request(path, body) {
    if (this.closed) throw new Error('Player MCP is closed.');
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.auth.token(attempt === 1);
      let response;
      try {
        response = await this.fetcher(`${this.config.api}${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(20_000)]), redirect: 'error',
        });
      } catch { throw new Error('Game service request failed. Retry the same request; a mutation may already have committed.'); }
      if (response.status === 401 && attempt === 0) { await response.body?.cancel(); continue; }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Game service rejected the request (${response.status}). Check authentication, deck access and the game incarnation; retry creates with the same request_id.`);
      }
      try { return await response.json(); } catch { throw new Error('Unreadable game service response. Retry the same request.'); }
    }
  }

  connection(gameId) {
    const game = this.store.data.games[gameId];
    if (!game) throw new Error('Join or create this game with this profile first.');
    if (!this.connections.has(gameId)) this.connections.set(gameId, new GameConnection(this, game));
    return this.connections.get(gameId);
  }

  remember(result) {
    const game = admission.parse(result);
    const existing = this.store.data.games[game.gameId];
    if (existing && existing.incarnationId !== game.incarnationId) throw new Error('This game code has been reused. Use a new profile for the new game.');
    this.store.data.games[game.gameId] ??= { ...game, pending: null };
    this.store.save();
    return { ...game, joinUrl: `${this.config.web}/game/${game.gameId}`, watchUrl: `${this.config.web}/spectate/${game.gameId}` };
  }

  async create({ request_id, opponent = 'bot', deck_id, opponent_deck_id }) {
    await this.auth.token();
    const body = { createOperationId: request_id, vsBot: opponent === 'bot', deckId: deck_id ?? null, opponentDeckId: opponent_deck_id ?? null };
    let saved = this.store.data.creates[request_id];
    if (saved && JSON.stringify(saved.body) !== JSON.stringify(body)) throw new Error('request_id is already bound to a different create request.');
    if (!saved) {
      saved = { body, result: null };
      this.store.data.creates[request_id] = saved;
      this.store.save();
    }
    if (!saved.result) {
      saved.result = admission.parse(await this.request('/lobby/games', saved.body));
      this.store.save();
    }
    return this.remember(saved.result);
  }

  async join({ game_id, deck_id }) {
    const existing = this.store.data.games[game_id];
    const result = await this.request(`/lobby/games/${encodeURIComponent(game_id)}/join`, {
      deckId: deck_id ?? null, expectedIncarnationId: existing?.incarnationId ?? null,
    });
    return this.remember(result);
  }

  async decks() { return decksResponse.parse(await this.request('/lobby/discovery-decks')); }

  games() {
    return Object.values(this.store.data.games).map(({ pending, ...game }) => ({ ...game, pendingIntent: pending?.intentId ?? null }));
  }

  async decision(gameId) {
    const connection = this.connection(gameId);
    await connection.connect();
    return connection.view();
  }

  async wait(gameId, afterCursor, timeoutMs) {
    const connection = this.connection(gameId);
    const deadline = Date.now() + timeoutMs;
    do {
      await connection.connect();
      if (connection.snapshot && connection.status === 'ready' && connection.cursor !== afterCursor && decisionKind(connection.snapshot) !== 'waiting') return connection.view();
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await waitForChange(connection.events, Math.min(remaining, 2000));
    } while (Date.now() < deadline);
    // Waiting is host work. Do not make an idle model reread the same board and card text.
    const view = connection.view();
    return { timedOut: true, gameId, cursor: view.cursor, seq: view.seq, decision: view.decision,
      pendingIntent: view.pendingIntent, decisionRemainingMs: view.decisionRemainingMs };
  }

  async act(gameId, seq, fields) {
    const connection = this.connection(gameId);
    if (connection.game.pending) throw new Error('An action is still unresolved. Call retry_pending first.');
    await connection.connect();
    const snapshot = connection.snapshot;
    if (!snapshot || connection.status !== 'ready' || snapshot.seq !== seq) throw new DecisionError('Stale or unavailable decision. Use the attached decision.', 'stale_decision', connection.view());
    if (decisionKind(snapshot) === 'unsupported_tabletop') throw new Error('Agent play supports enforced games only.');
    if (fields.type === 'PerformLegalMove' && !snapshot.legalMoves.some((move) => move.id === fields.moveId)) throw new DecisionError('Move is not in this decision.', 'invalid_move', connection.view());
    if (fields.type === 'PerformLegalMoveGroup') {
      const moves = fields.moveIds.map((id) => snapshot.legalMoves.find((move) => move.id === id));
      if (moves.some((move) => move?.action.type !== 'MoveUnit') || new Set(moves.map((move) => move.targetBattlefieldId)).size !== 1
        || new Set(moves.map((move) => move.action.instanceId)).size !== moves.length) throw new DecisionError('Choose distinct individual unit moves to one battlefield; play an existing group with play_move.', 'invalid_group', connection.view());
    }
    if (fields.type === 'PerformChoice' && snapshot.state.pendingChoice?.request?.requestId !== fields.requestId) throw new DecisionError('Choice is no longer current.', 'stale_choice', connection.view());
    if (fields.type === 'PerformMulligan' && decisionKind(snapshot) !== 'mulligan') throw new Error('It is not your mulligan decision.');
    connection.game.pending = { ...fields, baseSeq: seq, intentId: randomUUID() };
    this.store.save();
    return connection.sendPending();
  }

  async retry(gameId) { return this.connection(gameId).sendPending(); }

  async inspect(gameId, cardId, includeImage, instanceId) {
    const connection = this.connection(gameId);
    await connection.connect();
    if (!connection.snapshot || connection.status !== 'ready') throw new Error('No current player view.');
    const snapshot = connection.snapshot;
    const cards = visibleCards(snapshot);
    if (!cards.has(cardId)) throw new Error('That card is not visible to your seat. Use a card ID from get_decision.');
    const instances = visibleInstances(snapshot, cardId);
    const selected = instanceId == null ? null : instances.find((instance) => instance.instanceId === instanceId);
    if (instanceId != null && !selected) throw new Error('That card instance is not visible in this decision.');
    const media = snapshot.displayCards[cardId];
    const details = { gameId, seq: snapshot.seq, cardId, printedText: media?.textPlain ?? null,
      imageUrl: media?.imageUrl ?? null, inGameModel: selected?.card ?? cards.get(cardId),
      instances: (selected ? [selected] : instances).map((instance) => ({
        ...instance, effectiveMight: snapshot.unitMight[instance.instanceId] ?? null,
      })),
      caveat: 'Printed artwork may predate errata. The in-game model is frozen for this game; a discrepancy is evidence to investigate, not permission to bypass the engine.' };
    const content = [{ type: 'text', text: JSON.stringify(details) }];
    if (includeImage && media?.imageUrl) {
      try {
        const art = await readCardArt(media.imageUrl, this.fetcher);
        content.push(art.type === 'image' ? art : { type: 'text', text: JSON.stringify(art) });
      } catch { content.push({ type: 'text', text: 'Artwork could not be fetched safely. Printed text and modeled behavior are still available above.' }); }
    }
    return { content };
  }

  close() {
    this.closed = true;
    this.shutdown.abort();
    this.auth.close?.();
    for (const connection of this.connections.values()) connection.close();
  }
}
