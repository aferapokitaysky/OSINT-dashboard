import { resolve4 } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

const DNSBL_ZONES: Array<{ zone: string; name: string }> = [
  { zone: 'zen.spamhaus.org', name: 'Spamhaus ZEN' },
  { zone: 'b.barracudacentral.org', name: 'Barracuda RBL' },
  { zone: 'bl.spamcop.net', name: 'SpamCop' },
  { zone: 'dnsbl.sorbs.net', name: 'SORBS' },
  { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1' },
  { zone: 'cbl.abuseat.org', name: 'CBL Abuseat' },
  { zone: 'psbl.surriel.com', name: 'PSBL Surriel' },
  { zone: 'ix.dnsbl.manitu.net', name: 'NixSpam Manitu' },
];

export class DnsblBlacklistProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'dnsbl-blacklist',
    displayName: 'DNSBL / RBL Блеклисты и спам-базы',
    description: 'Check IPv4 reputation across 8 public DNS blacklists (Spamhaus, Barracuda, SpamCop, SORBS, UCEPROTECT, CBL) in ~1s',
    supports: [EntityKind.IP],
    requiresApiKey: false,
    freeTier: 'Direct DNSBL queries (no API key)',
    homepage: 'https://www.spamhaus.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const ip = ctx.value.trim();
    if (isIP(ip) !== 4) {
      return { data: { ip, note: 'DNSBL lookup supports IPv4 addresses' } };
    }
    const rev = ip.split('.').reverse().join('.');

    const checks = await Promise.all(
      DNSBL_ZONES.map(async ({ zone, name }) => {
        try {
          const ans = await resolve4(`${rev}.${zone}`);
          // Spamhaus returns 127.255.255.252/254/255 on public resolver rate limit — ignore error codes
          const validHit = ans.some((a) => a.startsWith('127.0.0.'));
          return { name, zone, listed: validHit, codes: validHit ? ans : [] };
        } catch {
          return { name, zone, listed: false, codes: [] };
        }
      }),
    );

    const listedOn = checks.filter((c) => c.listed).map((c) => `${c.name} (${c.codes.join(',')})`);
    const riskSignals: NonNullable<ProviderRunResult<any>['riskSignals']> = [];
    if (listedOn.length > 0) {
      riskSignals.push({
        type: 'dnsbl_listed',
        severity: listedOn.length >= 2 ? ('HIGH' as const) : ('MEDIUM' as const),
        score: Math.min(9, listedOn.length * 3),
        description: `IP ${ip} listed on ${listedOn.length}/${DNSBL_ZONES.length} DNSBL blacklists: ${listedOn.join('; ')}`,
      });
    }

    return {
      data: {
        ip,
        checked_lists: DNSBL_ZONES.length,
        blacklisted_count: listedOn.length,
        status: listedOn.length === 0 ? 'CLEAN' : 'LISTED',
        listed_on: listedOn,
      },
      riskSignals,
    };
  }
}
