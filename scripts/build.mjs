import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('..', import.meta.url));
const plugin = join(root, 'plugins/riftbound-player');
const dist = join(root, 'dist');
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
mkdirSync(dist, { recursive: true });
const result = await build({
  absWorkingDir: root, entryPoints: ['mcp/index.mjs'], outfile: join(plugin, 'server/player.mjs'),
  bundle: true, platform: 'node', target: 'node22', format: 'esm', metafile: true,
  external: ['bufferutil', 'utf-8-validate'], legalComments: 'linked',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
// Retain the complete license text of every bundled dependency, not only banner comments.
const packages = new Map();
for (const input of Object.keys(result.metafile.inputs)) {
  if (!input.includes('node_modules/')) continue;
  let directory = dirname(resolve(root, input));
  let data;
  while (directory !== root) {
    if (existsSync(join(directory, 'package.json'))) {
      data = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
      if (data.name && data.version) break;
    }
    directory = dirname(directory);
  }
  if (!data?.name) throw new Error(`Cannot identify bundled dependency: ${input}`);
  packages.set(`${data.name}@${data.version}`, directory);
}
const notices = [...packages].sort(([a], [b]) => a.localeCompare(b)).map(([name, directory]) => {
  const files = readdirSync(directory).filter(file => /^(licen[sc]e|copying|notice)(\.|$)/i.test(file));
  if (!files.length) throw new Error(`Missing license text for ${name}`);
  return `${name}\n${files.map(file => readFileSync(join(directory, file), 'utf8').replace(/\r\n/g, '\n')).join('\n')}`;
}).join('\n\n========================================\n\n');
writeFileSync(join(plugin, 'THIRD_PARTY_NOTICES.txt'), notices);
cpSync(join(root, 'LICENSE'), join(plugin, 'LICENSE'));

for (const name of ['desktop', 'package']) {
  const destination = join(dist, name);
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination);
  for (const file of ['server', 'LICENSE', 'THIRD_PARTY_NOTICES.txt']) cpSync(join(plugin, file), join(destination, file), { recursive: true });
}
cpSync(join(root, 'desktop/manifest.json'), join(dist, 'desktop/manifest.json'));
writeFileSync(join(dist, 'package/package.json'), JSON.stringify({
  name: 'riftbound-player-mcp', version, type: 'module', license: 'MIT',
  description: 'Play RiftboundVS with an MCP-compatible AI assistant.',
  bin: { 'riftbound-player-mcp': 'server/player.mjs' }, engines: { node: '>=22' },
  repository: 'github:PocketPowered/riftbound-player',
}, null, 2));
cpSync(join(root, 'README.md'), join(dist, 'package/README.md'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(npm, ['pack', '--ignore-scripts', '--pack-destination', dist], { cwd: join(dist, 'package'), stdio: 'inherit' });
// Invoke the pinned CLI with Node so this build does not depend on a globally installed MCPB.
const cli = JSON.parse(readFileSync(join(root, 'node_modules/@anthropic-ai/mcpb/package.json'), 'utf8')).bin;
const cliPath = typeof cli === 'string' ? cli : cli.mcpb;
execFileSync(process.execPath, [join(root, 'node_modules/@anthropic-ai/mcpb', cliPath), 'pack', join(dist, 'desktop'), join(dist, 'riftbound-player.mcpb')], { stdio: 'inherit' });
const assets = [`riftbound-player-mcp-${version}.tgz`, 'riftbound-player.mcpb'];
writeFileSync(join(dist, 'SHA256SUMS'), assets.map(file => `${createHash('sha256').update(readFileSync(join(dist, file))).digest('hex')}  ${file}`).join('\n') + '\n');
console.log('Built plugin, desktop extension and versioned npx package.');
