import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class RdapWhoisProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'rdap-whois',
    displayName: 'RDAP Deep WHOIS (JSON)',
    description: 'Modern JSON RDAP registry lookup for domains & IPs: registrar, registration/expiry dates, statuses, nameservers, and abuse contacts',
    supports: [EntityKind.DOMAIN, EntityKind.IP],
    requiresApiKey: false,
    freeTier: 'Public IANA/RDAP bootstrap API (no API key)',
    homepage: 'https://rdap.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const endpoint = isIP(raw)
      ? `https://rdap.org/ip/${encodeURIComponent(raw)}`
      : `https://rdap.org/domain/${encodeURIComponent(raw.toLowerCase())}`;

    const res = await fetch(endpoint, {
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/rdap+json, application/json', 'User-Agent': 'OSINT-Whiteboard/1.0' },
    });
    if (!res.ok) throw new Error(`RDAP returned HTTP ${res.status}`);
    const rdap = (await res.json()) as any;

    const events: Record<string, string> = {};
    for (const ev of rdap.events ?? []) {
      if (ev.eventAction && ev.eventDate) events[ev.eventAction] = ev.eventDate;
    }

    const nameservers: string[] = (rdap.nameservers ?? [])
      .map((ns: any) => ns.ldhName || ns.unicodeName)
      .filter(Boolean);

    let registrar: string | undefined;
    const abuseEmails: string[] = [];
    for (const ent of rdap.entities ?? []) {
      const roles: string[] = ent.roles ?? [];
      const vcard = ent.vcardArray?.[1] ?? [];
      const fn = vcard.find((v: any) => v[0] === 'fn')?.[3];
      const email = vcard.find((v: any) => v[0] === 'email')?.[3];
      if (roles.includes('registrar') && fn) registrar = String(fn);
      if (email && String(email).includes('@')) abuseEmails.push(String(email));
      for (const sub of ent.entities ?? []) {
        const sv = sub.vcardArray?.[1] ?? [];
        const se = sv.find((v: any) => v[0] === 'email')?.[3];
        if (se && String(se).includes('@')) abuseEmails.push(String(se));
      }
    }

    const uniqueEmails = Array.from(new Set(abuseEmails));
    const relatedEntities: NonNullable<ProviderRunResult<any>['relatedEntities']> = [];
    if (registrar) {
      relatedEntities.push({ kind: EntityKind.COMPANY, value: registrar, relation: 'registered_via', confidence: 0.9 });
    }
    for (const em of uniqueEmails.slice(0, 2)) {
      relatedEntities.push({ kind: EntityKind.EMAIL, value: em, relation: 'rdap_contact', confidence: 0.85 });
    }

    return {
      data: {
        handle: rdap.handle,
        name: rdap.ldhName || rdap.name || raw,
        registrar,
        statuses: rdap.status ?? [],
        registered_at: events.registration,
        expires_at: events.expiration,
        last_changed: events['last changed'],
        nameservers: nameservers.slice(0, 8),
        contacts: uniqueEmails.slice(0, 4),
        country: rdap.country,
      },
      relatedEntities,
      riskSignals: events.registration ? [{
        type: 'rdap_registration',
        severity: 'INFO' as const,
        score: 1,
        description: `RDAP registered ${events.registration}${registrar ? ` via ${registrar}` : ''}`,
      }] : [],
    };
  }
}
