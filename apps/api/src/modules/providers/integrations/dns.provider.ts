import { 
  BaseProvider, 
  ProviderMetadata, 
  ProviderRunContext, 
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';
import { promises as dns } from 'dns';

export class DnsProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'dns',
    displayName: 'DNS Lookup',
    description: 'Resolve A, AAAA, MX, TXT, and NS records',
    supports: [EntityKind.DOMAIN],
    requiresApiKey: false,
    freeTier: 'Unlimited',
    homepage: 'https://nodejs.org/api/dns.html',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const { value } = ctx;

    try {
      const [a, aaaa, mx, txt, ns, cname, caa, dmarc] = await Promise.allSettled([
        dns.resolve4(value),
        dns.resolve6(value),
        dns.resolveMx(value),
        dns.resolveTxt(value),
        dns.resolveNs(value),
        dns.resolveCname(value),
        dns.resolveCaa(value),
        dns.resolveTxt(`_dmarc.${value}`),
      ]);

      const txtRecords = txt.status === 'fulfilled' ? txt.value.map((r) => r.join('')) : [];
      const dmarcRecords = dmarc.status === 'fulfilled' ? dmarc.value.map((r) => r.join('')) : [];
      const spf = txtRecords.find((t) => t.toLowerCase().startsWith('v=spf1'));

      const data: any = {
        a: a.status === 'fulfilled' ? a.value : [],
        aaaa: aaaa.status === 'fulfilled' ? aaaa.value : [],
        cname: cname.status === 'fulfilled' ? cname.value : [],
        mx: mx.status === 'fulfilled' ? mx.value : [],
        ns: ns.status === 'fulfilled' ? ns.value : [],
        caa: caa.status === 'fulfilled' ? caa.value : [],
        spf: spf || undefined,
        dmarc: dmarcRecords[0] || undefined,
        txt: txtRecords,
      };

      const relatedEntities = [];

      // Add IP addresses from A and AAAA records
      for (const ip of [...data.a, ...data.aaaa]) {
        relatedEntities.push({
          kind: EntityKind.IP,
          value: ip,
          relation: 'resolves_to',
          confidence: 1.0,
        });
      }

      // Add CNAME targets
      for (const target of data.cname) {
        relatedEntities.push({
          kind: EntityKind.DOMAIN,
          value: target,
          relation: 'cname_target',
          confidence: 0.95,
        });
      }

      // Add mail servers from MX records
      if (Array.isArray(data.mx)) {
        for (const mail of data.mx) {
          relatedEntities.push({
            kind: EntityKind.DOMAIN,
            value: mail.exchange,
            relation: 'mail_server',
            confidence: 0.9,
          });
        }
      }

      return {
        data,
        relatedEntities,
      };
    } catch (error) {
      throw error;
    }
  }
}
