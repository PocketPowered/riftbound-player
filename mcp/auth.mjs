import { createClient } from '@supabase/supabase-js';

export function guestAuth(config, store) {
  const shutdown = new AbortController();
  let closed = false;
  const client = createClient(config.auth, config.publicKey, {
    auth: {
      autoRefreshToken: false, detectSessionInUrl: false, persistSession: true,
      storage: {
        getItem: (key) => store.data.storage[key] ?? null,
        setItem: (key, value) => { if (closed) throw new Error('Player auth is closed.'); store.data.storage[key] = value; store.save(); },
        removeItem: (key) => { if (closed) throw new Error('Player auth is closed.'); delete store.data.storage[key]; store.save(); },
      },
    },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(15_000)]) }) },
  });
  let inFlight;
  async function resolveToken(forceRefresh) {
    const { data, error } = await client.auth.getSession();
    if (error) throw new Error('Guest authentication could not be restored. Retry; do not replace this profile while it owns games.');
    if (!data.session) {
      // A lost/revoked session must not silently abandon games by creating a different identity.
      if (Object.keys(store.data.games).length || Object.keys(store.data.creates).length) throw new Error('This profile has games but no valid session. Restore its credentials or use a new profile for new games.');
      const created = await client.auth.signInAnonymously();
      if (created.error || !created.data.session) throw new Error('Guest sign-in failed. Check connectivity, guest availability and rate limits.');
      return created.data.session.access_token;
    }
    if (forceRefresh || (data.session.expires_at ?? 0) * 1000 < Date.now() + 60_000) {
      const refreshed = await client.auth.refreshSession();
      if (refreshed.error || !refreshed.data.session) throw new Error('Guest session refresh failed. Retry without deleting the profile.');
      return refreshed.data.session.access_token;
    }
    return data.session.access_token;
  }
  return {
    close() { closed = true; shutdown.abort(); },
    async token(forceRefresh = false) {
      if (closed) throw new Error('Player auth is closed.');
      if (!inFlight) inFlight = resolveToken(forceRefresh).finally(() => { inFlight = null; });
      return inFlight;
    },
  };
}
