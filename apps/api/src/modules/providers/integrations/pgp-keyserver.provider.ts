import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class PgpKeyserverProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'pgp-keyserver',
    displayName: 'PGP Keyserver Lookup (UID & Fingerprints)',
    description: 'Query public OpenPGP HKP keyservers to recover key fingerprints and bound UID email addresses',
    supports: [EntityKind.EMAIL, EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Public Ubuntu HKP Keyserver (no API key)',
    homepage: 'https://keyserver.ubuntu.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const query = ctx.value.trim();
    const url = `https://keyserver.ubuntu.com/pks/lookup?op=index&options=mr&search=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(9_000),
      headers: { 'User-Agent': '0xDash-OSINT/1.0' },
    });

    if (res.status === 404) {
      return { data: { query, keys_found: 0, note: 'No public PGP keys found' } };
    }
    if (!res.ok) throw new Error(`Keyserver returned HTTP ${res.status}`);

    const text = await res.text();
    const lines = text.split(/\r?\n/);
    const keyIds: string[] = [];
    const uids: string[] = [];
    const uidEmails = new Set<string>();

    for (const line of lines) {
      if (line.startsWith('pub:')) {
        const parts = line.split(':');
        if (parts[1]) keyIds.push(parts[1]);
      } else if (line.startsWith('uid:')) {
        const rawUid = decodeURIComponent(line.split(':')[1] || '');
        if (rawUid) {
          uids.push(rawUid);
          const emMatch = rawUid.match(/<([^>\s]+@[^>\s]+)>/);
          if (emMatch && emMatch[1]) {
            const em = emMatch[1].toLowerCase();
            if (em !== query.toLowerCase()) uidEmails.add(em);
          }
        }
      }
    }

    const foundEmails = Array.from(uidEmails).slice(0, 8);
    return {
      data: {
        query,
        keys_found: keyIds.length,
        fingerprints: keyIds.slice(0, 6),
        uids: Array.from(new Set(uids)).slice(0, 10),
        linked_uid_emails: foundEmails,
        keyserver_url: `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(query)}&fingerprint=on&op=index`,
      },
      relatedEntities: foundEmails.slice(0, 5).map((em) => ({
        kind: EntityKind.EMAIL,
        value: em,
        relation: 'pgp_uid_email',
        confidence: 0.9,
      })),
      riskSignals: keyIds.length > 0 ? [{
        type: 'pgp_key_found',
        severity: 'INFO' as const,
        score: 1,
        description: `Found ${keyIds.length} public PGP key(s) with ${foundEmails.length} additional linked UID email(s)`,
      }] : [],
    };
  }
}
