#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CodexModel } from './codex-model.mjs';
import { decodeToolResult, runPlayer } from './runner.mjs';

const { values } = parseArgs({ options: {
  model: { type: 'string' }, effort: { type: 'string', default: 'low' },
  game: { type: 'string' }, opponent: { type: 'string', default: 'bot' },
  deck: { type: 'string' }, 'opponent-deck': { type: 'string' },
  minutes: { type: 'string', default: '10' }, actions: { type: 'string', default: '200' },
  log: { type: 'string' }, models: { type: 'boolean' }, 'no-forced': { type: 'boolean' },
} });
if (!values.models && !values.model) throw new Error('Specify --model or --models to list choices.');
const duration = Number(values.minutes) * 60000, actions = Number(values.actions);
if (!Number.isFinite(duration) || duration <= 0 || !Number.isSafeInteger(actions) || actions <= 0) throw new Error('Use positive --minutes and integer --actions limits.');
if (!['bot', 'invite'].includes(values.opponent)) throw new Error('--opponent must be bot or invite.');
const model = new CodexModel({ model: values.model, effort: values.effort });
const mcp = new Client({ name: 'riftbound-player-runner', version: '1.0.0' });
const stop = new AbortController();
const record = (event) => {
  if (values.log) appendFileSync(values.log, JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n', { mode: 0o600 });
};
process.once('SIGINT', () => { stop.abort(); void model.close(); });
process.once('SIGTERM', () => { stop.abort(); void model.close(); });
try {
  if (values.models) {
    process.stdout.write(JSON.stringify(await model.models(), null, 2) + '\n');
  } else {
    // Initialize before creating a game; the first successful turn confirms inference access.
    await model.start();
    await mcp.connect(new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL('./index.mjs', import.meta.url))], env: process.env, stderr: 'ignore' }));
    const admission = decodeToolResult(await mcp.callTool(values.game
      ? { name: 'join_game', arguments: { game_id: values.game } }
      : { name: 'create_game', arguments: { request_id: randomUUID(), opponent: values.opponent,
        ...(values.deck ? { deck_id: values.deck } : {}), ...(values['opponent-deck'] ? { opponent_deck_id: values['opponent-deck'] } : {}) } }));
    if (admission.isError) throw new Error(admission.data.message);
    process.stdout.write(JSON.stringify({ type: 'game', ...admission.data }) + '\n');
    const result = await runPlayer({ gameId: admission.data.gameId, call: (request) => mcp.callTool(request),
      choose: (input) => model.choose(input), maxDurationMs: duration, maxActions: actions,
      autoForced: !values['no-forced'], signal: stop.signal, record });
    const { view, ...stats } = result;
    const summary = { ...stats, gameId: view.gameId, seq: view.seq, turn: view.position?.turn,
      scores: view.position?.players?.map(({ id, score }) => ({ id, score })), winner: view.position?.winner ?? null,
      pendingIntent: view.pendingIntent ?? null };
    record({ type: 'summary', ...summary }); process.stdout.write(JSON.stringify(summary) + '\n');
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`); process.exitCode = 1;
} finally { await mcp.close(); await model.close(); }
