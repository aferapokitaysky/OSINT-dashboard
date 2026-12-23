import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class BgpAsnProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'bgp-asn',
    displayName: 'BGP / ASN & Prefix Recon (RIPEstat)',
    description: 'Query RIPEstat public BGP routing data: originating ASN, announced prefix, organization holder, and abuse contact',
    supports: [EntityKind.IP],
    requiresApiKey: false,
    freeTier: 'Public RIPEstat Data API (no API key)',
    homepage: 'https://stat.ripe.net',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const ip = ctx.value.trim();
    const [netRes, abuseRes] = await Promise.all([
      fetch(`https://stat.ripe.net/data/network-info/data.json?resource=${encodeURIComponent(ip)}`, {
        signal: AbortSignal.timeout(10_000),
      }),
      fetch(`https://stat.ripe.net/data/abuse-contact-finder/data.json?resource=${encodeURIComponent(ip)}`, {
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null),
    ]);

    if (!netRes.ok) throw new Error(`RIPEstat returned HTTP ${netRes.status}`);
    const netJson = (await netRes.json()) as any;
    const asns: string[] = (netJson.data?.asns ?? []).map((a: string) => `AS${String(a).replace(/^AS/i, '')}`);
    const prefix: string | undefined = netJson.data?.prefix;

    let holder: string | undefined;
    let announcedPrefixes: string[] = [];
    if (asns.length > 0) {
      const asnNum = asns[0].replace(/^AS/i, '');
      const [asOverview, prefixesRes] = await Promise.all([
        fetch(`https://stat.ripe.net/data/as-overview/data.json?resource=AS${encodeURIComponent(asnNum)}`, {
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null),
        fetch(`https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS${encodeURIComponent(asnNum)}`, {
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null),
      ]);
      if (asOverview?.ok) {
        const ov = (await asOverview.json()) as any;
        holder = ov.data?.holder;
      }
      if (prefixesRes?.ok) {
        const pr = (await prefixesRes.json()) as any;
        announcedPrefixes = (pr.data?.prefixes ?? []).slice(0, 12).map((p: any) => p.prefix).filter(Boolean);
      }
    }

    let abuseContacts: string[] = [];
    if (abuseRes?.ok) {
      const ab = (await abuseRes.json()) as any;
      abuseContacts = (ab.data?.abuse_contacts ?? []).filter(Boolean);
    }

    const relatedEntities: ProviderRunResult<any>['relatedEntities'] = [];
    if (holder) {
      relatedEntities.push({
        kind: EntityKind.ORGANIZATION,
        value: holder,
        relation: 'asn_holder',
        confidence: 0.9,
      });
    }
    for (const email of abuseContacts.slice(0, 2)) {
      if (email.includes('@')) {
        relatedEntities.push({
          kind: EntityKind.EMAIL,
          value: email,
          relation: 'abuse_contact',
          confidence: 0.85,
        });
      }
    }

    return {
      data: {
        ip,
        asns,
        announced_prefix: prefix,
        holder,
        abuse_contacts: abuseContacts,
        sample_asn_prefixes: announcedPrefixes,
        ripestat_url: `https://stat.ripe.net/${encodeURIComponent(ip)}`,
      },
      relatedEntities,
      riskSignals: asns.length ? [{
        type: 'bgp_routing',
        severity: 'INFO' as const,
        score: 1,
        description: `Routed via ${asns.join(', ')}${prefix ? ` (${prefix})` : ''}${holder ? ` · ${holder}` : ''}`,
      }] : [],
    };
  }
}
