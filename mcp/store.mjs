import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const saved = z.object({
  version: z.literal(1),
  environment: z.string(),
  storage: z.record(z.string(), z.string()),
  games: z.record(z.string(), z.object({ gameId: z.string(), incarnationId: z.string().uuid(), seat: z.number().int().min(0).max(1), pending: z.record(z.string(), z.unknown()).nullable().default(null) })),
  creates: z.record(z.string(), z.object({ body: z.record(z.string(), z.unknown()), result: z.record(z.string(), z.unknown()).nullable() })),
});

export function openStore(directory, environment) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const lock = join(directory, 'process.lock');
  let fd;
  try { fd = openSync(lock, 'wx', 0o600); } catch {
    throw new Error('This profile is locked. Stop its other MCP process; after a crash, remove process.lock from the profile directory. Use a different RIFTBOUND_PROFILE for another agent.');
  }
  writeFileSync(fd, String(process.pid));
  closeSync(fd);
  const file = join(directory, 'session.json');
  try {
    const data = existsSync(file)
      ? saved.parse(JSON.parse(readFileSync(file, 'utf8')))
      : { version: 1, environment, storage: {}, games: {}, creates: {} };
    if (data.environment !== environment) throw new Error('Profile belongs to a different server. Use a separate RIFTBOUND_PROFILE.');
    const store = {
      data,
      save() {
        const temp = join(directory, `session-${randomUUID()}.tmp`);
        try {
          writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
          renameSync(temp, file);
        } finally { rmSync(temp, { force: true }); }
      },
      close() { rmSync(lock, { force: true }); },
    };
    store.save();
    return store;
  } catch (error) {
    rmSync(lock, { force: true });
    if (error instanceof z.ZodError || error instanceof SyntaxError) throw new Error('Profile data is invalid; restore its session.json backup. Credentials were not reset.');
    throw error;
  }
}
