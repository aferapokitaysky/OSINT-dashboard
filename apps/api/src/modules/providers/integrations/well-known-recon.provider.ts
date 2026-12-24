import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  const p = v4.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return false;
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}

async function assertPublicOrigin(raw: string): Promise<string> {
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Internal host blocked');
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP blocked');
    return url.origin;
  }
  if (!host.includes('.')) throw new Error('Single-label host blocked');
  const recs = await lookup(host, { all: true });
  for (const r of recs) {
    if (isPrivateIp(r.address)) throw new Error('Resolves to private IP');
  }
  return url.origin;
}

async function safeGetText(url: string, maxLen = 20_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(6_000),
      headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
    });
    if (!res.ok) return null;
    return (await res.text()).slice(0, maxLen);
  } catch {
    return null;
  }
}

export class WellKnownReconProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'well-known-recon',
    displayName: 'robots.txt / security.txt / OIDC Recon',
    description: 'Passive discovery of robots.txt disallowed paths, sitemap.xml entries, security.txt contacts, and OpenID Connect endpoints',
    supports: [EntityKind.DOMAIN, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Direct passive HTTP recon (no API key)',
    homepage: 'https://securitytxt.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const origin = await assertPublicOrigin(ctx.value.trim());

    const [robots, sitemap, securityTxt, oidcRaw] = await Promise.all([
      safeGetText(`${origin}/robots.txt`),
      safeGetText(`${origin}/sitemap.xml`, 40_000),
      safeGetText(`${origin}/.well-known/security.txt`),
      safeGetText(`${origin}/.well-known/openid-configuration`),
    ]);

    const disallowed = robots
      ? Array.from(new Set(
          robots
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => /^disallow:/i.test(l))
            .map((l) => l.replace(/^disallow:\s*/i, '').trim())
            .filter((p) => p && p !== '/'),
        )).slice(0, 15)
      : [];

    const sitemapUrls = sitemap
      ? Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/gi)).map((m) => m[1].trim())
      : [];

    const securityContacts = securityTxt
      ? Array.from(securityTxt.matchAll(/mailto:([^\s<>]+)/gi)).map((m) => m[1].trim().toLowerCase())
      : [];

    let oidcIssuer: string | undefined;
    if (oidcRaw) {
      try {
        const parsed = JSON.parse(oidcRaw);
        if (parsed.issuer) oidcIssuer = String(parsed.issuer);
      } catch {
        // Not valid JSON
      }
    }

    return {
      data: {
        origin,
        robots_txt_found: Boolean(robots),
        disallowed_paths: disallowed,
        sitemap_found: Boolean(sitemap),
        sitemap_urls_sampled: sitemapUrls.length,
        security_txt_found: Boolean(securityTxt),
        security_contacts: Array.from(new Set(securityContacts)),
        oidc_issuer: oidcIssuer,
      },
      relatedEntities: Array.from(new Set(securityContacts)).slice(0, 4).map((em) => ({
        kind: EntityKind.EMAIL,
        value: em,
        relation: 'security_contact',
        confidence: 0.9,
      })),
      riskSignals: disallowed.length > 0 ? [{
        type: 'robots_disallowed_paths',
        severity: 'INFO' as const,
        score: 1,
        description: `robots.txt lists ${disallowed.length} disallowed path(s): ${disallowed.slice(0, 5).join(', ')}`,
      }] : [],
    };
  }
}
