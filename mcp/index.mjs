#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { configFromEnv } from './config.mjs';
import { openStore } from './store.mjs';
import { guestAuth } from './auth.mjs';
import { PlayerClient } from './client.mjs';
import { createServer } from './server.mjs';

let store;
let client;
try {
  const config = configFromEnv();
  store = openStore(config.directory, JSON.stringify([config.api, config.auth]));
  client = new PlayerClient({ config, store, auth: guestAuth(config, store) });
  const server = createServer(client);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    client.close();
    store.close();
    void server.close();
  };
  server.server.onclose = close;
  process.once('SIGINT', () => { close(); process.exit(0); });
  process.once('SIGTERM', () => { close(); process.exit(0); });
  process.stdin.once('end', close);
  await server.connect(new StdioServerTransport());
  process.stderr.write('[riftbound-player] ready; call get_rules to begin\n');
} catch {
  client?.close();
  store?.close();
  process.stderr.write('[riftbound-player] could not start; check public configuration, profile permissions and process.lock (stop any other process before removing a stale lock).\n');
  process.exitCode = 1;
}
