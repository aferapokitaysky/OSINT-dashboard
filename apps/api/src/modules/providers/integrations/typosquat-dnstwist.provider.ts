import { resolve4 } from 'node:dns/promises';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export function generateLookalikeDomains(domain: string): string[] {
  const clean = domain.trim().toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.');
  if (parts.length < 2) return [];
  const tld = parts.slice(1).join('.');
  const label = parts[0];
  if (label.length < 3) return [];

  const candidates = new Set<string>();
  const add = (d: string) => {
    if (d !== clean && candidates.size < 28) candidates.add(d);
  };

  // 1. Popular TLD swaps
  for (const altTld of ['com', 'net', 'org', 'io', 'co', 'xyz', 'info', 'cc', 'ru', 'app']) {
    if (altTld !== tld) add(`${label}.${altTld}`);
  }
  // 2. Character omission (missing 1 letter)
  for (let i = 0; i < Math.min(label.length, 5); i++) {
    add(`${label.slice(0, i)}${label.slice(i + 1)}.${tld}`);
  }
  // 3. Adjacent character swap
  for (let i = 0; i < Math.min(label.length - 1, 5); i++) {
    if (label[i] !== label[i + 1]) {
      add(`${label.slice(0, i)}${label[i + 1]}${label[i]}${label.slice(i + 2)}.${tld}`);
    }
  }
  // 4. Common phishing prefixes/suffixes
  for (const fix of [`${label}-login`, `${label}-auth`, `${label}-support`, `my-${label}`, `${label}s`]) {
    add(`${fix}.${tld}`);
  }

  return Array.from(candidates);
}

export class TyposquatDnstwistProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'typosquat-dnstwist',
    displayName: 'Typosquatting / Двойники доменов (dnstwist)',
    description: 'Generate typosquat, TLD-swap, and phishing lookalike domains and check which ones actively resolve in DNS',
    supports: [EntityKind.DOMAIN],
    requiresApiKey: false,
    freeTier: 'Built-in DNS permutation scanner (no API key)',
    homepage: 'https://github.com/elceef/dnstwist',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const domain = ctx.value.trim().toLowerCase();
    const candidates = generateLookalikeDomains(domain);

    const checks = await Promise.all(
      candidates.map(async (cand) => {
        try {
          const ips = await resolve4(cand);
          return ips.length > 0 ? { domain: cand, ips } : null;
        } catch {
          return null;
        }
      }),
    );

    const active = checks.filter((c): c is { domain: string; ips: string[] } => Boolean(c));

    return {
      data: {
        base_domain: domain,
        candidates_checked: candidates.length,
        active_lookalikes_count: active.length,
        active_lookalikes: active.map((a) => `${a.domain} (${a.ips[0]})`),
      },
      relatedEntities: active.slice(0, 8).map((a) => ({
        kind: EntityKind.DOMAIN,
        value: a.domain,
        relation: 'lookalike_domain',
        confidence: 0.85,
      })),
      riskSignals: active.length > 0 ? [{
        type: 'typosquat_lookalikes_active',
        severity: active.length >= 4 ? ('MEDIUM' as const) : ('LOW' as const),
        score: Math.min(7, active.length + 1),
        description: `Found ${active.length} active lookalike/typosquat domain(s) for ${domain}: ${active.slice(0, 4).map((a) => a.domain).join(', ')}`,
      }] : [],
    };
  }
}
