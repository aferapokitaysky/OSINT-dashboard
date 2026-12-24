import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  const parts = v4.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private or internal hostnames are blocked');
  }
  if (isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw new Error('Private or reserved IP addresses are blocked');
    return parsed;
  }
  if (!host.includes('.')) {
    throw new Error('Single-label internal hostnames are blocked');
  }
  const records = await lookup(host, { all: true });
  if (records.length === 0) throw new Error('Unable to resolve target hostname');
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Target resolves to a private or reserved IP address');
    }
  }
  return parsed;
}

export class HttpHeadersProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'http-headers',
    displayName: 'HTTP & Security Headers Probe',
    description: 'Inspect live HTTP status, Server/tech headers, redirect target, page title, and security headers (HSTS/CSP/XFO)',
    supports: [EntityKind.DOMAIN, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Direct HTTP probe (no API key)',
    homepage: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const initialUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let currentUrl = (await assertPublicHttpUrl(initialUrl)).toString();
    let res: Response | null = null;

    // Follow up to 3 redirects manually, validating every hop against SSRF
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
        headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const nextUrl = new URL(loc, currentUrl).toString();
        currentUrl = (await assertPublicHttpUrl(nextUrl)).toString();
        continue;
      }
      break;
    }

    if (!res) throw new Error('HTTP probe failed');

    const html = (await res.text()).slice(0, 16_000);
    const titleMatch = html.match(/<title[^>]*>([^<]{1,160})<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim().replace(/\s+/g, ' ') : undefined;

    const getH = (name: string) => res!.headers.get(name) || undefined;
    const hsts = getH('strict-transport-security');
    const csp = getH('content-security-policy');
    const xfo = getH('x-frame-options');
    const xcto = getH('x-content-type-options');
    const server = getH('server');
    const poweredBy = getH('x-powered-by');

    const missingSec: string[] = [];
    if (!hsts) missingSec.push('HSTS');
    if (!csp) missingSec.push('CSP');
    if (!xfo) missingSec.push('X-Frame-Options');

    return {
      data: {
        requested_url: initialUrl,
        final_url: currentUrl,
        status_code: res.status,
        title,
        server,
        x_powered_by: poweredBy,
        content_type: getH('content-type'),
        hsts: hsts ? 'present' : 'missing',
        csp: csp ? 'present' : 'missing',
        x_frame_options: xfo || 'missing',
        x_content_type_options: xcto || 'missing',
        missing_security_headers: missingSec,
      },
      riskSignals: missingSec.length >= 2 ? [{
        type: 'weak_http_headers',
        severity: 'LOW' as const,
        score: 2,
        description: `Missing security headers on ${currentUrl}: ${missingSec.join(', ')}`,
      }] : [],
    };
  }
}
