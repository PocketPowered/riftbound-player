import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guestAuth } from '../auth.mjs';
import { openStore } from '../store.mjs';

const user = { id: '604883a6-e55d-4436-ae59-e1ccbd171297', aud: 'authenticated', role: 'authenticated', created_at: '2026-12-02T00:00:00Z', is_anonymous: true };
function token(serial) {
  const part = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${part({ alg: 'HS256' })}.${part({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, serial })}.testsignature`;
}

test('guest credentials refresh and survive restart without creating another account', async () => {
  let signups = 0, refreshes = 0;
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.apikey, 'sb_publishable_fixture');
    const body = JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString());
    if (req.url === '/auth/v1/signup') signups++;
    else { assert.equal(req.url, '/auth/v1/token?grant_type=refresh_token'); assert.equal(body.refresh_token, 'refresh-0'); refreshes++; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ access_token: token(refreshes), refresh_token: `refresh-${refreshes}`, expires_in: 3600, token_type: 'bearer', user }));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const directory = mkdtempSync(join(tmpdir(), 'riftbound-auth-test-'));
  let store = openStore(directory, 'fixture');
  const config = { auth: `http://127.0.0.1:${server.address().port}`, publicKey: 'sb_publishable_fixture' };
  try {
    const auth = guestAuth(config, store);
    const first = await Promise.all([auth.token(), auth.token()]); assert.equal(first[0], first[1]); assert.equal(signups, 1);
    const refreshed = await auth.token(true); assert.notEqual(refreshed, first[0]); assert.equal(refreshes, 1);
    store.close(); store = openStore(directory, 'fixture');
    assert.equal(await guestAuth(config, store).token(), refreshed); assert.equal(signups, 1);
  } finally { store.close(); await new Promise((resolve) => server.close(resolve)); rmSync(directory, { recursive: true, force: true }); }
});

test('missing credentials never silently replace a profile that already owns games', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'riftbound-auth-lost-test-'));
  const store = openStore(directory, 'fixture');
  store.data.games.TEST = { gameId: 'TEST', incarnationId: user.id, seat: 0, pending: null }; store.save();
  try {
    const auth = guestAuth({ auth: 'http://127.0.0.1:1', publicKey: 'sb_publishable_fixture' }, store);
    await assert.rejects(auth.token(), /no valid session/);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
