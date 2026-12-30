import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function releaseVersion(before, current) {
  const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  if (before === current) return '';
  if (![before, current].every(v => typeof v === 'string' && pattern.test(v))) {
    throw new Error('Use a three-part numeric package version');
  }
  const older = before.split('.').map(BigInt);
  const newer = current.split('.').map(BigInt);
  const change = newer.findIndex((n, i) => n !== older[i]);
  if (change === -1 || newer[change] <= older[change]) throw new Error('Version must increase');
  return current;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const before = process.argv[2];
  if (!/^[a-f0-9]{40}$/.test(before)) throw new Error('Missing previous main revision');
  const previous = JSON.parse(execFileSync('git', ['show', before + ':package.json'], { encoding: 'utf8' }));
  const version = releaseVersion(previous.version, JSON.parse(readFileSync('package.json')).version);
  if (version) {
    for (const file of ['desktop/manifest.json', 'mcp/package.json',
      'plugins/riftbound-player/.codex-plugin/plugin.json', 'plugins/riftbound-player/.claude-plugin/plugin.json']) {
      if (JSON.parse(readFileSync(file)).version !== version) throw new Error('Version mismatch in ' + file);
    }
    if (!readFileSync('README.md', 'utf8').includes('/releases/download/v' + version + '/riftbound-player.mcpb')) {
      throw new Error('Update the desktop download link in README.md');
    }
  }
  console.log('version=' + version);
}
