import type express from 'express';

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]', '::1'];
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostnameOf(hostHeader: string): string {
  const value = hostHeader.trim().toLowerCase();
  if (value.startsWith('[')) return value.slice(0, value.indexOf(']') + 1);
  return value.split(':')[0];
}

function parseUrlHostname(urlValue?: string): string | null {
  if (!urlValue) return null;
  try {
    return new URL(urlValue.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
}

// Hostnames the API answers to: loopback plus anything listed in ALLOWED_HOSTS / NG_ALLOWED_HOSTS / APP_URL,
// e.g. the Cloud Run proxy domain or LAN IP when running with HOST=0.0.0.0.
export function allowedHostsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const extra = [env.ALLOWED_HOSTS || '', env.NG_ALLOWED_HOSTS || '']
    .join(',')
    .split(',')
    .map((h) => hostnameOf(h))
    .filter(Boolean);
  const urlHosts = [parseUrlHostname(env.APP_URL), parseUrlHostname(env.SHARED_APP_URL)].filter(
    (h): h is string => Boolean(h),
  );
  return Array.from(new Set([...LOOPBACK_HOSTS, ...extra, ...urlHosts]));
}

export interface GuardInput {
  method: string;
  host: string | undefined;
  origin: string | undefined;
  forwardedHost?: string | undefined;
}

export type GuardVerdict = {ok: true} | {ok: false; reason: string};

// Blocks DNS-rebinding (unknown Host header) and cross-site writes (foreign Origin on a POST),
// while supporting reverse proxies (e.g. nginx forwarding X-Forwarded-Host while rewriting Host to localhost:3000).
export function checkRequest(input: GuardInput, allowedHosts: string[]): GuardVerdict {
  if (!input.host) return {ok: false, reason: 'missing Host header'};
  const hostname = hostnameOf(input.host);
  if (!allowedHosts.includes(hostname)) return {ok: false, reason: `host ${hostname} not allowed`};
  if (SAFE_METHODS.has(input.method.toUpperCase()) || !input.origin) return {ok: true};
  let originHost: string;
  let originHostname: string;
  try {
    const parsedOrigin = new URL(input.origin);
    originHost = parsedOrigin.host.toLowerCase();
    originHostname = parsedOrigin.hostname.toLowerCase();
  } catch {
    return {ok: false, reason: 'malformed Origin header'};
  }
  if (originHost === input.host.trim().toLowerCase()) {
    return {ok: true};
  }
  const forwardedRaw = (input.forwardedHost || '').split(',')[0].trim().toLowerCase();
  const forwardedHostname = forwardedRaw ? hostnameOf(forwardedRaw) : '';
  if (
    forwardedHostname &&
    LOOPBACK_HOSTS.includes(hostname) &&
    (originHost === forwardedRaw || originHostname === forwardedHostname) &&
    (allowedHosts.includes(forwardedHostname) || forwardedHostname.endsWith('.run.app'))
  ) {
    return {ok: true};
  }
  return {ok: false, reason: `cross-origin request from ${input.origin}`};
}

export function createRequestGuard(
  allowedHosts: string[],
  onReject: (req: express.Request, reason: string) => void,
): express.RequestHandler {
  return (req, res, next) => {
    const verdict = checkRequest(
      {
        method: req.method,
        host: req.get('host'),
        origin: req.get('origin'),
        forwardedHost: req.get('x-forwarded-host'),
      },
      allowedHosts,
    );
    if (verdict.ok) {
      next();
      return;
    }
    onReject(req, verdict.reason);
    res.status(403).json({error: 'Forbidden', details: [verdict.reason]});
  };
}
