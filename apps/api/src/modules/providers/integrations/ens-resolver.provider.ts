import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class EnsResolverProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'ens-resolver',
    displayName: 'ENS / Web3 Name Resolver (.eth ↔ 0x)',
    description: 'Resolve Ethereum Name Service (*.eth) domains to 0x addresses and reverse-resolve 0x wallets to human-readable ENS names',
    supports: [EntityKind.DOMAIN, EntityKind.CRYPTO_WALLET],
    requiresApiKey: false,
    freeTier: 'Public ENS resolution API (no API key)',
    homepage: 'https://app.ens.domains',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const isEthWallet = /^0x[a-fA-F0-9]{40}$/.test(raw);
    const isEthName = /\.eth$/i.test(raw);

    if (!isEthWallet && !isEthName) {
      return { data: { input: raw, note: 'ENS resolver applies to *.eth domains and 0x Ethereum wallets' } };
    }

    const res = await fetch(`https://api.ensideas.com/ens/resolve/${encodeURIComponent(raw)}`, {
      signal: AbortSignal.timeout(8_000),
      headers: { 'User-Agent': '0xDash-OSINT/1.0' },
    });
    if (!res.ok) throw new Error(`ENS API returned HTTP ${res.status}`);
    const info = (await res.json()) as any;

    const relatedEntities: NonNullable<ProviderRunResult<any>['relatedEntities']> = [];
    if (isEthName && info.address) {
      relatedEntities.push({
        kind: EntityKind.CRYPTO_WALLET,
        value: info.address,
        relation: 'ens_resolves_to',
        confidence: 0.98,
      });
    } else if (isEthWallet && info.name) {
      relatedEntities.push({
        kind: EntityKind.DOMAIN,
        value: info.name,
        relation: 'ens_reverse_name',
        confidence: 0.98,
      });
    }

    return {
      data: {
        input: raw,
        ens_name: info.name || undefined,
        display_name: info.displayName || undefined,
        resolved_address: info.address || undefined,
        avatar_url: info.avatar || undefined,
        ens_app_url: info.name ? `https://app.ens.domains/${encodeURIComponent(info.name)}` : undefined,
      },
      relatedEntities,
      riskSignals: info.name || info.address ? [{
        type: 'ens_identity_resolved',
        severity: 'INFO' as const,
        score: 1,
        description: `ENS identity: ${info.name || raw} ↔ ${info.address || 'unassigned'}`,
      }] : [],
    };
  }
}
