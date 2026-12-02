import { homedir } from 'node:os';
import { join } from 'node:path';

export function httpBase(value) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Service URLs must be origins without credentials, paths or query strings.');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Service URLs require HTTPS (HTTP is allowed only on loopback).');
  }
  return url.origin;
}

export function configFromEnv(env = process.env) {
  const profile = env.RIFTBOUND_PROFILE || 'default';
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(profile)) throw new Error('Invalid RIFTBOUND_PROFILE.');
  const config = {
    api: httpBase(env.RIFTBOUND_API_URL || 'https://api.riftboundvs.com'),
    web: httpBase(env.RIFTBOUND_WEB_URL || 'https://riftboundvs.com'),
    auth: httpBase(env.RIFTBOUND_SUPABASE_URL || 'https://bjdfbigxswfoukwduqcc.supabase.co'),
    publicKey: env.RIFTBOUND_PUBLISHABLE_KEY || 'sb_publishable_1zyR_iaXf4E9zVn2rp7vgA_o1RqGLlJ',
    directory: join(env.RIFTBOUND_DATA_DIR || join(homedir(), '.config', 'riftbound-player-mcp'), profile),
    profile,
  };
  // This client intentionally accepts only public keys, never service-role/admin credentials.
  if (!config.publicKey.startsWith('sb_publishable_')) throw new Error('RIFTBOUND_PUBLISHABLE_KEY must be a publishable key.');
  return config;
}

export function socketBase(api, routed) {
  const fallback = api.replace(/^http/, 'ws');
  if (routed == null || routed === fallback) return fallback;
  if (routed === 'wss://engine.riftboundvs.com' || /^wss:\/\/v[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.engine\.riftboundvs\.com$/.test(routed)) return routed;
  throw new Error('Game server returned an untrusted worker address.');
}
