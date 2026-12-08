import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
]);

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(ip);
  if (version === 0) return true;

  if (version === 4) {
    return isBlockedIpv4(ip);
  }

  // IPv6 checks
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (ip.startsWith('fc') || ip.startsWith('fd')) {
    return true; // Unique Local Address fc00::/7
  }
  if (ip.startsWith('ff')) {
    return true; // Multicast ff00::/8
  }
  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith('::ffff:')) {
    const suffix = ip.slice(7);
    if (net.isIPv4(suffix)) {
      return isBlockedIpv4(suffix);
    }
    const hexMatch = suffix.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const mappedV4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isBlockedIpv4(mappedV4);
    }
    return true;
  }
  return false;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved/broadcast
  return false;
}

export function validateSafeUrlSyntaxSync(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme "${parsed.protocol}". Only http: and https: are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa')
  ) {
    throw new Error(`Blocked internal/reserved hostname "${host}".`);
  }
  if (net.isIP(host) && isBlockedIpAddress(host)) {
    throw new Error(`Blocked private, loopback, link-local, or reserved IP "${host}".`);
  }
  return parsed;
}

export interface ResolvedSafeUrl {
  url: URL;
  resolvedIps: string[];
}

/**
 * DNS-aware SSRF validation:
 * Resolves all A/AAAA records for the target hostname and verifies none resolve
 * to loopback, private, link-local, cloud metadata, multicast, or reserved ranges.
 */
export async function validateSafePublicUrlAsync(rawUrl: string): Promise<ResolvedSafeUrl> {
  const parsed = validateSafeUrlSyntaxSync(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      throw new Error(`Blocked private or reserved IP "${host}".`);
    }
    return { url: parsed, resolvedIps: [host] };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(
      `DNS resolution failed for "${host}": ${err instanceof Error ? err.message : 'lookup error'}`
    );
  }

  if (!records || records.length === 0) {
    throw new Error(`DNS resolution returned no addresses for "${host}".`);
  }

  const resolvedIps = records.map((r) => r.address);
  for (const ip of resolvedIps) {
    if (isBlockedIpAddress(ip)) {
      throw new Error(`DNS SSRF protection blocked "${host}" resolving to reserved/internal IP "${ip}".`);
    }
  }

  return { url: parsed, resolvedIps };
}

export interface SafeFetchResult {
  response: Response;
  finalUrl: string;
  redirectChain: string[];
}

/**
 * Performs an SSRF-safe HTTP fetch with DNS resolution validation and manual redirect
 * revalidation at every hop (blocks open redirects into private/metadata endpoints).
 */
export async function safeFetch(
  rawUrl: string,
  init: RequestInit & { maxRedirects?: number; timeoutMs?: number } = {}
): Promise<SafeFetchResult> {
  const maxRedirects = init.maxRedirects ?? 5;
  const timeoutMs = init.timeoutMs ?? 10000;
  let currentUrl = rawUrl;
  const redirectChain: string[] = [];

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateSafePublicUrlAsync(currentUrl);
    // Re-check DNS immediately prior to dispatch to narrow DNS rebinding window
    const response = await fetch(validated.url.toString(), {
      ...init,
      redirect: 'manual',
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: validated.url.toString(), redirectChain };
      }
      const nextUrl = new URL(location, validated.url).toString();
      redirectChain.push(nextUrl);
      await validateSafePublicUrlAsync(nextUrl);
      currentUrl = nextUrl;
      continue;
    }

    return {
      response,
      finalUrl: validated.url.toString(),
      redirectChain,
    };
  }

  throw new Error(`Exceeded maximum redirect hops (${maxRedirects}).`);
}

export function isSafeLocalLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}
