import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class IpGeoProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'ip-geo',
    displayName: 'GeoIP / ASN Location Lookup',
    description: 'Resolve geolocation (country, city, lat/lon), ISP, ASN, and organization for IP addresses',
    supports: [EntityKind.IP],
    requiresApiKey: false,
    freeTier: 'Unlimited public lookup (ipwho.is)',
    homepage: 'https://ipwho.is',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const ip = ctx.value.trim();
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`ipwho.is returned HTTP ${res.status}`);
    const info = (await res.json()) as any;
    if (info.success === false) {
      return { data: { ip, error: info.message || 'Lookup unsuccessful' } };
    }

    const relatedEntities = [];
    if (info.connection?.asn) {
      relatedEntities.push({
        kind: EntityKind.ASN,
        value: `AS${info.connection.asn}`,
        relation: 'announced_by',
        confidence: 0.95,
      });
    }
    if (info.connection?.org || info.connection?.isp) {
      relatedEntities.push({
        kind: EntityKind.COMPANY,
        value: info.connection.org || info.connection.isp,
        relation: 'hosted_by',
        confidence: 0.85,
      });
    }

    return {
      data: {
        ip: info.ip,
        type: info.type,
        country: info.country,
        country_code: info.country_code,
        region: info.region,
        city: info.city,
        postal: info.postal,
        latitude: info.latitude,
        longitude: info.longitude,
        timezone: info.timezone?.id,
        asn: info.connection?.asn ? `AS${info.connection.asn}` : undefined,
        isp: info.connection?.isp,
        organization: info.connection?.org,
        domain: info.connection?.domain,
      },
      relatedEntities,
      riskSignals: [{
        type: 'geoip_location',
        severity: 'INFO' as const,
        score: 1,
        description: `IP located in ${[info.city, info.country].filter(Boolean).join(', ') || 'Unknown'} · ISP: ${info.connection?.isp || 'N/A'}`,
      }],
    };
  }
}
