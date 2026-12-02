const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
// Only fetch known public art CDNs. An arbitrary snapshot URL must never become an SSRF proxy.
const ART_HOSTS = new Set(['cmsassets.rgpub.io', 'cdn.riftbound.gg', 'cdn.riftcodex.com']);

export function permittedArtUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && ART_HOSTS.has(url.hostname);
  } catch { return false; }
}

export async function readCardArt(url, fetcher = fetch) {
  if (!permittedArtUrl(url)) return { unavailable: 'This art host is not enabled for image fetching.', imageUrl: url };
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error('Card artwork could not be downloaded.');
  const mimeType = response.headers.get('content-type')?.split(';')[0];
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType)) throw new Error('Unsupported artwork format.');
  if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    throw new Error('Card artwork exceeds the image size limit.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Card artwork has no body.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) throw new Error('Card artwork exceeds the image size limit.');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return { type: 'image', mimeType, data: Buffer.concat(chunks).toString('base64') };
}
