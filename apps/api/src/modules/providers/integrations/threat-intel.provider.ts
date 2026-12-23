import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class ThreatIntelProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'threat-intel',
    displayName: 'Public Threat Intel (URLhaus & urlscan)',
    description: 'Check domains, IPs, URLs, and hashes against public threat feeds (urlscan.io & abuse.ch URLhaus)',
    supports: [EntityKind.DOMAIN, EntityKind.IP, EntityKind.URL, EntityKind.HASH],
    requiresApiKey: false,
    freeTier: 'Public urlscan.io & URLhaus APIs (no API key)',
    homepage: 'https://urlscan.io',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const isHash = /^[a-fA-F0-9]{32,64}$/.test(raw);
    const isUrl = /^https?:\/\//i.test(raw);
    const hostOnly = raw.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
    const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostOnly) || hostOnly.includes(':');

    const results: Record<string, any> = { target: raw };
    const riskSignals: NonNullable<ProviderRunResult<any>['riskSignals']> = [];

    // 1. urlscan.io public search (no key required)
    if (!isHash) {
      const q = isIp ? `page.ip:${hostOnly}` : `domain:${hostOnly}`;
      try {
        const usRes = await fetch(
          `https://urlscan.io/api/v1/search/?q=${encodeURIComponent(q)}&size=5`,
          {
            signal: AbortSignal.timeout(9_000),
            headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
          },
        );
        if (usRes.ok) {
          const us = (await usRes.json()) as any;
          const items = us.results ?? [];
          results.urlscan_total = us.total ?? items.length;
          if (items.length > 0) {
            const latest = items[0];
            results.urlscan_latest_url = latest.page?.url;
            results.urlscan_server = latest.page?.server;
            results.urlscan_country = latest.page?.country;
            results.urlscan_asnname = latest.page?.asnname;
            results.urlscan_screenshot = latest.screenshot;
            results.urlscan_report = latest.result;
          }
        }
      } catch {
        results.urlscan_note = 'urlscan.io unavailable or rate-limited';
      }
    }

    // 2. abuse.ch URLhaus public lookup
    if (!isHash || raw.length === 32 || raw.length === 64) {
      try {
        const endpoint = isHash
          ? 'https://urlhaus-api.abuse.ch/v1/payload/'
          : isUrl
            ? 'https://urlhaus-api.abuse.ch/v1/url/'
            : 'https://urlhaus-api.abuse.ch/v1/host/';
        const bodyKey = isHash
          ? raw.length === 32 ? 'md5_hash' : 'sha256_hash'
          : isUrl
            ? 'url'
            : 'host';

        const form = new URLSearchParams();
        form.set(bodyKey, isHash || isUrl ? raw : hostOnly);

        const uhRes = await fetch(endpoint, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(9_000),
          headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
        });
        if (uhRes.ok) {
          const uh = (await uhRes.json()) as any;
          results.urlhaus_status = uh.query_status;
          if (uh.query_status === 'ok') {
            const urlCount = uh.url_count ?? (uh.urls ? uh.urls.length : 1);
            results.urlhaus_hits = urlCount;
            results.urlhaus_threat = uh.threat || uh.signature || uh.urls?.[0]?.threat;
            results.urlhaus_reference = uh.urlhaus_reference;
            riskSignals.push({
              type: 'urlhaus_malware_hit',
              severity: 'HIGH' as const,
              score: 8,
              description: `URLhaus malware/phishing match (${urlCount} record(s)): ${results.urlhaus_threat || 'flagged'}`,
            });
          }
        }
      } catch {
        results.urlhaus_note = 'URLhaus lookup unavailable';
      }
    } else {
      results.urlhaus_note = 'URLhaus payload lookup supports MD5 (32) and SHA-256 (64) hashes';
    }

    return {
      data: results,
      riskSignals,
    };
  }
}
