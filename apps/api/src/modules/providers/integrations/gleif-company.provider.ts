import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class GleifCompanyProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'gleif-company',
    displayName: 'GLEIF LEI Реестр юрлиц (Corporate OSINT)',
    description: 'Search the Global Legal Entity Identifier (GLEIF) public corporate registry: LEI code, jurisdiction, legal address, status, and registration ID',
    supports: [EntityKind.COMPANY],
    requiresApiKey: false,
    freeTier: 'Public GLEIF v1 REST API (no API key)',
    homepage: 'https://search.gleif.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const queryName = ctx.value.trim();
    const res = await fetch(
      `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=${encodeURIComponent(queryName)}&page[size]=5`,
      {
        signal: AbortSignal.timeout(10_000),
        headers: { Accept: 'application/vnd.api+json', 'User-Agent': '0xDash-OSINT/1.0' },
      },
    );
    if (!res.ok) throw new Error(`GLEIF API returned HTTP ${res.status}`);
    const payload = (await res.json()) as any;
    const records = Array.isArray(payload.data) ? payload.data : [];

    if (records.length === 0) {
      return { data: { query: queryName, matches_found: 0, note: 'No LEI records found in GLEIF registry' } };
    }

    const top = records[0];
    const attrs = top.attributes ?? {};
    const ent = attrs.entity ?? {};
    const addr = ent.legalAddress ?? {};
    const addressLine = [
      ...(addr.addressLines ?? []),
      addr.city,
      addr.region,
      addr.country,
      addr.postalCode,
    ].filter(Boolean).join(', ');

    return {
      data: {
        query: queryName,
        matches_found: records.length,
        lei: top.id,
        legal_name: ent.legalName?.name,
        jurisdiction: ent.jurisdiction,
        status: ent.status,
        category: ent.category,
        registration_authority_id: ent.registeredAs,
        legal_address: addressLine || undefined,
        initial_registration: attrs.registration?.initialRegistrationDate,
        gleif_url: `https://search.gleif.org/#/record/${top.id}`,
        other_matches: records.slice(1).map((r: any) => `${r.attributes?.entity?.legalName?.name} (${r.id})`),
      },
      riskSignals: [{
        type: 'gleif_corporate_match',
        severity: 'INFO' as const,
        score: 1,
        description: `GLEIF LEI ${top.id}: ${ent.legalName?.name} (${ent.jurisdiction || 'N/A'}, ${ent.status || 'N/A'})`,
      }],
    };
  }
}
