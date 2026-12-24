import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class ReverseIpOtxProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'reverse-ip-otx',
    displayName: 'Reverse IP & AlienVault OTX Passive DNS',
    description: 'Discover co-hosted domains on the same IP (HackerTarget) and historical passive DNS / threat pulses (AlienVault OTX)',
    supports: [EntityKind.IP, EntityKind.DOMAIN],
    requiresApiKey: false,
    freeTier: 'Public HackerTarget & AlienVault OTX APIs (no API key)',
    homepage: 'https://otx.alienvault.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim().toLowerCase();
    const ipFlag = isIP(raw) !== 0;

    const coHosted = new Set<string>();
    const passiveRecords: string[] = [];
    let otxPulses = 0;

    if (ipFlag) {
      const [htRes, otxGenRes, otxPdnsRes] = await Promise.all([
        fetch(`https://api.hackertarget.com/reverseiplookup/?q=${encodeURIComponent(raw)}`, {
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null),
        fetch(`https://otx.alienvault.com/api/v1/indicators/IPv4/${encodeURIComponent(raw)}/general`, {
          signal: AbortSignal.timeout(8_000),
          headers: { 'User-Agent': '0xDash-OSINT/1.0' },
        }).catch(() => null),
        fetch(`https://otx.alienvault.com/api/v1/indicators/IPv4/${encodeURIComponent(raw)}/passive_dns`, {
          signal: AbortSignal.timeout(8_000),
          headers: { 'User-Agent': '0xDash-OSINT/1.0' },
        }).catch(() => null),
      ]);

      if (htRes?.ok) {
        const txt = await htRes.text();
        if (!txt.toLowerCase().includes('error') && !txt.toLowerCase().includes('api count exceeded')) {
          for (const line of txt.split(/\r?\n/)) {
            const d = line.trim().toLowerCase();
            if (d && d.includes('.') && !d.includes(' ')) coHosted.add(d);
          }
        }
      }
      if (otxGenRes?.ok) {
        const g = (await otxGenRes.json()) as any;
        otxPulses = g.pulse_info?.count ?? 0;
      }
      if (otxPdnsRes?.ok) {
        const p = (await otxPdnsRes.json()) as any;
        for (const row of (p.passive_dns ?? []).slice(0, 15)) {
          if (row.hostname) coHosted.add(String(row.hostname).toLowerCase());
        }
      }
    } else {
      const [otxGenRes, otxPdnsRes] = await Promise.all([
        fetch(`https://otx.alienvault.com/api/v1/indicators/domain/${encodeURIComponent(raw)}/general`, {
          signal: AbortSignal.timeout(8_000),
          headers: { 'User-Agent': '0xDash-OSINT/1.0' },
        }).catch(() => null),
        fetch(`https://otx.alienvault.com/api/v1/indicators/domain/${encodeURIComponent(raw)}/passive_dns`, {
          signal: AbortSignal.timeout(8_000),
          headers: { 'User-Agent': '0xDash-OSINT/1.0' },
        }).catch(() => null),
      ]);
      if (otxGenRes?.ok) {
        const g = (await otxGenRes.json()) as any;
        otxPulses = g.pulse_info?.count ?? 0;
      }
      if (otxPdnsRes?.ok) {
        const p = (await otxPdnsRes.json()) as any;
        for (const row of (p.passive_dns ?? []).slice(0, 15)) {
          if (row.address) passiveRecords.push(`${row.record_type || 'A'}: ${row.address}`);
        }
      }
    }

    const domains = Array.from(coHosted).slice(0, 20);
    const relatedEntities: NonNullable<ProviderRunResult<any>['relatedEntities']> = domains.slice(0, 8).map((d) => ({
      kind: EntityKind.DOMAIN,
      value: d,
      relation: 'co_hosted_domain',
      confidence: 0.85,
    }));

    return {
      data: {
        target: raw,
        otx_threat_pulses: otxPulses,
        co_hosted_domains_count: domains.length,
        co_hosted_domains: domains,
        passive_dns_sample: Array.from(new Set(passiveRecords)).slice(0, 12),
        otx_url: `https://otx.alienvault.com/indicator/${ipFlag ? 'ip' : 'domain'}/${encodeURIComponent(raw)}`,
      },
      relatedEntities,
      riskSignals: otxPulses > 0 ? [{
        type: 'otx_threat_pulses',
        severity: otxPulses >= 5 ? ('HIGH' as const) : ('MEDIUM' as const),
        score: Math.min(8, otxPulses + 2),
        description: `AlienVault OTX lists ${otxPulses} threat intelligence pulse(s) for ${raw}`,
      }] : [],
    };
  }
}
