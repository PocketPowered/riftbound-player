import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actionSchemaFor, runnerInstructions } from './runner.mjs';
import { rulesPrimer } from './view.mjs';

// Documented Codex app-server RPC, using the user's existing CLI sign-in. No token extraction.
// A separate instance/thread per seat keeps private hands and model context isolated.
export class CodexModel {
  constructor({ model, effort = 'low', executable = 'codex' } = {}) {
    this.model = model; this.effort = effort; this.pending = new Map(); this.nextId = 0;
    this.directory = mkdtempSync(join(tmpdir(), 'riftbound-model-'));
    this.child = spawn(executable, ['app-server', '--listen', 'stdio://',
      '-c', 'features.shell_tool=false', '-c', 'features.unified_exec=false',
      '-c', 'features.apps=false', '-c', 'features.multi_agent=false',
      '-c', 'web_search="disabled"', '-c', 'mcp_servers={}', '-c', 'model_verbosity="low"'],
    { cwd: this.directory, stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stderr.on('data', () => {}); // Host diagnostics may include local paths; never model input.
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', (line) => this.receive(line));
    this.child.on('error', (error) => this.fail(error));
    this.child.on('exit', () => this.fail(new Error('Codex app-server exited.')));
  }
  fail(error) {
    this.fatal = error;
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear(); this.turn?.reject(error); this.turn = null;
  }
  send(value) { this.child.stdin.write(JSON.stringify(value) + '\n'); }
  receive(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.id != null && !message.method) {
      const pending = this.pending.get(message.id); this.pending.delete(message.id);
      if (message.error) pending?.reject(new Error(message.error.message)); else pending?.resolve(message.result);
      return;
    }
    if (message.id != null) {
      // This runner never approves shell, filesystem, external tools or user-interaction requests.
      this.send({ id: message.id, error: { code: -32601, message: 'Only structured game decisions are supported.' } });
      this.fail(new Error('Model requested an external tool or approval.')); return;
    }
    const params = message.params;
    if (!this.turn || params?.threadId !== this.threadId) return;
    if (message.method === 'thread/tokenUsage/updated') this.turn.usage = params.tokenUsage;
    if (message.method === 'item/completed' && params.item?.type === 'agentMessage') this.turn.text = params.item.text;
    if (message.method === 'turn/completed') {
      const turn = this.turn; this.turn = null;
      if (params.turn.status !== 'completed') turn.reject(new Error(params.turn.error?.message ?? `Model turn ${params.turn.status}`));
      else {
        try { const response = JSON.parse(turn.text); turn.resolve({ action: { ...response.action, reason: response.reason }, usage: turn.usage }); }
        catch { turn.reject(new Error('Model did not return action JSON.')); }
      }
    }
  }
  request(method, params) {
    if (this.fatal) return Promise.reject(this.fatal);
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timeout = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out.`)); }, 30000);
      this.pending.set(id, { resolve: (value) => { clearTimeout(timeout); resolve(value); }, reject: (error) => { clearTimeout(timeout); reject(error); } });
      this.send({ id, method, params });
    });
  }
  async initialize() {
    if (this.initialized) return;
    await this.request('initialize', { clientInfo: { name: 'riftbound_player_runner', title: 'Riftbound Player', version: '1.0.0' }, capabilities: { experimentalApi: true } });
    this.send({ method: 'initialized' }); this.initialized = true;
  }
  async models() {
    await this.initialize();
    const models = []; let cursor;
    do { const page = await this.request('model/list', { limit: 100, cursor }); models.push(...page.data); cursor = page.nextCursor; } while (cursor);
    return models;
  }
  async start() {
    await this.initialize();
    if (this.threadId) return;
    if (!this.model) throw new Error('Choose a model explicitly from model/list.');
    const response = await this.request('thread/start', { model: this.model, allowProviderModelFallback: false,
      cwd: this.directory, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only',
      baseInstructions: `${rulesPrimer}\n${runnerInstructions}`, developerInstructions: 'Return one game decision. Do not use tools.',
      config: { 'features.shell_tool': false, 'features.apps': false, 'features.multi_agent': false, web_search: 'disabled' } });
    if (response.model !== this.model) throw new Error(`Model changed unexpectedly to ${response.model}.`);
    this.threadId = response.thread.id;
  }
  async choose({ decision, schema = actionSchemaFor(decision), extra, timeoutMs = 60000 }) {
    await this.start();
    if (this.turn) throw new Error('A model decision is already running.');
    const input = [{ type: 'text', text: JSON.stringify({ decision, extra: extra ? { data: extra.data, error: extra.error } : null }), text_elements: [] }];
    for (const image of extra?.images ?? []) input.push({ type: 'image', url: `data:${image.mimeType};base64,${image.data}` });
    let timeout;
    const done = new Promise((resolve, reject) => {
      this.turn = { resolve, reject, text: '', usage: null };
      timeout = setTimeout(() => {
        this.turn?.reject(new Error('Model decision timed out.')); this.turn = null;
        this.child.kill('SIGTERM');
      }, Math.min(timeoutMs, 90000));
    });
    // Attach rejection handling before the turn/start response, since notifications may arrive first.
    const result = done.finally(() => clearTimeout(timeout));
    result.catch(() => {});
    try {
      await this.request('turn/start', { threadId: this.threadId, input, effort: this.effort, outputSchema: schema });
      return await result;
    } catch (error) { this.turn?.reject(error); this.turn = null; throw error; }
  }
  async close() {
    if (this.closing) return this.closing;
    this.closing = this.shutdown();
    return this.closing;
  }
  async shutdown() {
    this.fail(new Error('Model closed.'));
    this.child.stdin.end();
    await new Promise((resolve) => {
      if (this.child.exitCode != null) return resolve();
      const timeout = setTimeout(() => { this.child.kill('SIGTERM'); resolve(); }, 2000);
      this.child.once('exit', () => { clearTimeout(timeout); resolve(); });
    });
    this.lines.close(); rmSync(this.directory, { recursive: true, force: true });
  }
}
