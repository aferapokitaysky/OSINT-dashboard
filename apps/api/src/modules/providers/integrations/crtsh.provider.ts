import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class CrtShProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'crtsh',
    displayName: 'SSL Certificates & Subdomains (crt.sh)',
    description: 'Discover SSL/TLS certificates and subdomains from public Certificate Transparency logs',
    supports: [EntityKind.DOMAIN],
    requiresApiKey: false,
    freeTier: 'Public CT logs (no API key)',
    homepage: 'https://crt.sh',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const domain = ctx.value.trim().toLowerCase();
    const res = await fetch(
      `https://crt.sh/?q=%25.${encodeURIComponent(domain)}&output=json`,
      {
        signal: AbortSignal.timeout(12_000),
        headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
      },
    );
    if (!res.ok) throw new Error(`crt.sh returned HTTP ${res.status}`);
    const rows = (await res.json()) as Array<{ name_value?: string; issuer_name?: string }>;

    const subs = new Set<string>();
    const issuers = new Set<string>();
    for (const row of rows.slice(0, 120)) {
      if (row.issuer_name) {
        const cn = row.issuer_name.match(/O=([^,]+)/)?.[1] ?? row.issuer_name;
        if (issuers.size < 6) issuers.add(cn);
      }
      for (const line of (row.name_value || '').split('\n')) {
        const clean = line.trim().toLowerCase().replace(/^\*\./, '');
        if (clean && clean !== domain && clean.endsWith(`.${domain}`) && subs.size < 25) {
          subs.add(clean);
        }
      }
    }

    const subdomainList = Array.from(subs);
    return {
      data: {
        domain,
        certificates_found: rows.length,
        subdomains_count: subdomainList.length,
        subdomains: subdomainList,
        issuers: Array.from(issuers),
        source_url: `https://crt.sh/?q=%25.${domain}`,
      },
      relatedEntities: subdomainList.slice(0, 8).map((sub) => ({
        kind: EntityKind.DOMAIN,
        value: sub,
        relation: 'subdomain_of',
        confidence: 0.9,
      })),
      riskSignals: subdomainList.length > 0 ? [{
        type: 'ct_subdomains',
        severity: 'INFO' as const,
        score: 1,
        description: `Discovered ${subdomainList.length} subdomains in CT logs: ${subdomainList.slice(0, 5).join(', ')}`,
      }] : [],
    };
  }
}
