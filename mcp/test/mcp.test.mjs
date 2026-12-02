import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('real stdio MCP initializes, discovers tools and reads rules without signing in', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'riftbound-mcp-stdio-'));
  const client = new Client({ name: 'player-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [fileURLToPath(new URL(process.env.RIFTBOUND_TEST_ENTRY || '../index.mjs', import.meta.url))],
    env: { PATH: process.env.PATH, RIFTBOUND_DATA_DIR: directory, RIFTBOUND_PROFILE: 'test' }, stderr: 'pipe' });
  try {
    await client.connect(transport);
    const tools = (await client.listTools()).tools;
    assert.equal(tools.length, 14);
    assert(tools.some((tool) => tool.name === 'inspect_card' && tool.inputSchema.properties.include_image));
    assert(!tools.some((tool) => /scenario|full_state|tabletop/.test(tool.name)));
    const rules = await client.callTool({ name: 'get_rules', arguments: {} });
    assert.equal(rules.isError, undefined);
    assert(rules.content[0].text.includes('separate profiles'));
    const games = await client.callTool({ name: 'list_games', arguments: {} });
    assert.deepEqual(JSON.parse(games.content[0].text), []);
    const bad = await client.callTool({ name: 'play_move', arguments: { game_id: 'UNKNOWN', seq: -1, move_id: 'pass' } });
    assert.equal(bad.isError, true);
    assert(bad.content[0].text.includes('Join or create'));
    const invalid = await client.callTool({ name: 'wait_for_decision', arguments: { game_id: 'TEST', timeout_ms: 100000 } });
    assert.equal(invalid.isError, true);
  } finally {
    await client.close();
    assert.equal(existsSync(resolve(directory, 'test/process.lock')), false);
    rmSync(directory, { recursive: true, force: true });
  }
});
