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

async function assertPublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Only HTTP(S) allowed');
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Internal host blocked');
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP blocked');
    return parsed;
  }
  if (!host.includes('.')) throw new Error('Single-label host blocked');
  const recs = await lookup(host, { all: true });
  for (const r of recs) {
    if (isPrivateIp(r.address)) throw new Error('Resolves to private IP');
  }
  return parsed;
}

export class JsEndpointMinerProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'js-endpoint-miner',
    displayName: 'JS Bundle & API / Cloud Bucket Miner',
    description: 'Inspect page HTML & same-origin JS bundles to extract hidden /api/ routes, S3/GCS buckets, Telegram links, and emails',
    supports: [EntityKind.DOMAIN, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Direct passive JS bundle analysis (no API key)',
    homepage: 'https://owasp.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const target = await assertPublicUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const res = await fetch(target.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
      headers: { 'User-Agent': '0xDash-OSINT/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = (await res.text()).slice(0, 120_000);

    // Find up to 3 same-origin JS bundles
    const scriptSrcs = Array.from(html.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi))
      .map((m) => m[1])
      .map((src) => {
        try { return new URL(src, target.origin); } catch { return null; }
      })
      .filter((u): u is URL => Boolean(u && u.origin === target.origin))
      .slice(0, 3);

    const jsBodies = await Promise.all(
      scriptSrcs.map(async (u) => {
        try {
          const r = await fetch(u.toString(), { redirect: 'manual', signal: AbortSignal.timeout(6_000) });
          return r.ok ? (await r.text()).slice(0, 120_000) : '';
        } catch {
          return '';
        }
      }),
    );

    const corpus = [html, ...jsBodies].join('\n');

    const apiRoutes = Array.from(new Set(corpus.match(/["'`](\/api\/[a-zA-Z0-9_./-]{2,64})["'`]/g)?.map((s) => s.slice(1, -1)) ?? [])).slice(0, 20);
    const cloudBuckets = Array.from(
      new Set([
        ...(corpus.match(/https?:\/\/[a-z0-9.-]+\.s3[a-z0-9.-]*\.amazonaws\.com[^\s"'`<>]*/gi) ?? []),
        ...(corpus.match(/https?:\/\/storage\.googleapis\.com\/[a-z0-9._-]+/gi) ?? []),
        ...(corpus.match(/https?:\/\/[a-z0-9-]+\.blob\.core\.windows\.net\/[a-z0-9._-]+/gi) ?? []),
      ]),
    ).slice(0, 10);
    const telegramLinks = Array.from(new Set(corpus.match(/https?:\/\/(?:t\.me|telegram\.me)\/[a-zA-Z0-9_]{3,40}/gi) ?? [])).slice(0, 8);
    const emails = Array.from(
      new Set(
        (corpus.match(/\b[a-zA-Z0-9._%+-]{2,64}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g) ?? [])
          .map((e) => e.toLowerCase())
          .filter((e) => !e.endsWith('.png') && !e.endsWith('.jpg') && !e.endsWith('.svg')),
      ),
    ).slice(0, 10);

    const relatedEntities: NonNullable<ProviderRunResult<any>['relatedEntities']> = [
      ...emails.slice(0, 4).map((em) => ({ kind: EntityKind.EMAIL, value: em, relation: 'js_discovered_email', confidence: 0.85 })),
      ...cloudBuckets.slice(0, 4).map((b) => ({ kind: EntityKind.URL, value: b, relation: 'cloud_bucket', confidence: 0.9 })),
      ...telegramLinks.slice(0, 3).map((t) => ({ kind: EntityKind.URL, value: t, relation: 'telegram_link', confidence: 0.9 })),
    ];

    return {
      data: {
        target: target.toString(),
        js_bundles_scanned: scriptSrcs.length,
        api_endpoints: apiRoutes,
        cloud_buckets: cloudBuckets,
        telegram_links: telegramLinks,
        discovered_emails: emails,
      },
      relatedEntities,
      riskSignals: cloudBuckets.length > 0 ? [{
        type: 'cloud_bucket_referenced',
        severity: 'LOW' as const,
        score: 3,
        description: `JS bundles reference ${cloudBuckets.length} cloud storage bucket(s): ${cloudBuckets.slice(0, 2).join(', ')}`,
      }] : [],
    };
  }
}
