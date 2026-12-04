#!/usr/bin/env node
// JSONL input contains one seat-redacted decision per line. Never mix opposing private histories
// in a conversation: each sample gets a fresh ephemeral model session.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CodexModel } from './codex-model.mjs';
import { compactDecision } from './presentation.mjs';
import { actionCall, forcedAction } from './runner.mjs';

const { values } = parseArgs({ options: {
  decisions: { type: 'string' }, models: { type: 'string' }, output: { type: 'string' },
  repeats: { type: 'string', default: '1' }, detail: { type: 'string', default: 'compact' },
} });
if (!values.decisions || !values.models || !values.output) throw new Error('Required: --decisions file.jsonl --models id,id --output results.json');
if (!['compact', 'full'].includes(values.detail)) throw new Error('--detail must be compact or full.');
const repeats = Number(values.repeats);
if (!Number.isSafeInteger(repeats) || repeats < 1 || repeats > 10) throw new Error('--repeats must be 1–10.');
const decisions = readFileSync(values.decisions, 'utf8').trim().split('\n').map(JSON.parse);
const models = values.models.split(',');
const records = [];
const unavailable = new Set();
for (let repetition = 0; repetition < repeats; repetition++) {
  for (const [sample, view] of decisions.entries()) {
    // Alternate model order to reduce consistent warmup/time-order bias.
    for (const name of repetition % 2 ? [...models].reverse() : models) {
      if (unavailable.has(name)) continue;
      const model = new CodexModel({ model: name, effort: 'low' });
      const started = Date.now();
      try {
        await model.start();
        const ready = Date.now(), decision = values.detail === 'full' ? view : compactDecision(view);
        const result = await model.choose({ decision, timeoutMs: 60000 });
        let valid = true, validationError;
        try { actionCall(result.action, view); } catch (error) { valid = false; validationError = error.message; }
        records.push({ model: name, repetition, sample, seq: view.seq, detail: values.detail,
          startupMs: ready - started, decisionMs: Date.now() - ready, inputBytes: Buffer.byteLength(JSON.stringify(decision)),
          forced: !!forcedAction(view), valid, validationError, ...result });
      } catch (error) {
        records.push({ model: name, repetition, sample, error: error.message });
        if (/429|rate limit|not supported|not found/i.test(error.message)) unavailable.add(name);
      }
      finally { await model.close(); }
      writeFileSync(values.output, JSON.stringify(records, null, 2) + '\n', { mode: 0o600 });
      const latest = records.at(-1);
      process.stdout.write(JSON.stringify({ model: name, sample, repetition, decisionMs: latest.decisionMs, valid: latest.valid, error: latest.error }) + '\n');
    }
  }
}
