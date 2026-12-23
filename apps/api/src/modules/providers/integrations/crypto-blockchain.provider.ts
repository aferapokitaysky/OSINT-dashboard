import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

function detectChain(addr: string): 'BTC' | 'ETH' | 'TRON' | 'UNKNOWN' {
  const v = addr.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(v)) return 'ETH';
  if (/^(bc1[a-zA-HJ-NP-Z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(v)) return 'BTC';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(v)) return 'TRON';
  return 'UNKNOWN';
}

export class CryptoBlockchainProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'crypto-blockchain',
    displayName: 'Crypto Blockchain Explorer (BTC / ETH / TRON)',
    description: 'Inspect balances, transaction counts, tokens, and recent counterparties for Bitcoin, Ethereum, and TRON addresses',
    supports: [EntityKind.CRYPTO_WALLET],
    requiresApiKey: false,
    freeTier: 'Public explorer APIs (no API key)',
    homepage: 'https://blockstream.info',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const address = ctx.value.trim();
    const chain = detectChain(address);

    if (chain === 'BTC') {
      const [infoRes, txsRes] = await Promise.all([
        fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(10_000) }),
        fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}/txs`, { signal: AbortSignal.timeout(10_000) }),
      ]);
      if (!infoRes.ok) throw new Error(`Blockstream returned HTTP ${infoRes.status}`);
      const info = (await infoRes.json()) as any;
      const txs = txsRes.ok ? ((await txsRes.json()) as any[]) : [];

      const funded = (info.chain_stats?.funded_txo_sum ?? 0) / 1e8;
      const spent = (info.chain_stats?.spent_txo_sum ?? 0) / 1e8;
      const balanceBtc = Number((funded - spent).toFixed(8));
      const txCount = (info.chain_stats?.tx_count ?? 0) + (info.mempool_stats?.tx_count ?? 0);

      const counterparties = new Set<string>();
      for (const tx of txs.slice(0, 6)) {
        for (const vout of tx.vout ?? []) {
          const a = vout.scriptpubkey_address;
          if (a && a !== address && counterparties.size < 5) counterparties.add(a);
        }
      }

      return {
        data: {
          network: 'Bitcoin (BTC)',
          address,
          balance_btc: balanceBtc,
          total_received_btc: Number(funded.toFixed(8)),
          total_spent_btc: Number(spent.toFixed(8)),
          tx_count: txCount,
          recent_txids: txs.slice(0, 5).map((t) => t.txid),
          explorer_url: `https://blockstream.info/address/${address}`,
        },
        relatedEntities: Array.from(counterparties).map((cp) => ({
          kind: EntityKind.CRYPTO_WALLET,
          value: cp,
          relation: 'transacted_with',
          confidence: 0.9,
        })),
        riskSignals: txCount > 0 ? [{
          type: 'crypto_activity',
          severity: balanceBtc >= 1 ? ('MEDIUM' as const) : ('INFO' as const),
          score: balanceBtc >= 1 ? 5 : 1,
          description: `Bitcoin wallet active: ${txCount} txs, balance ${balanceBtc} BTC (received ${funded.toFixed(6)} BTC)`,
        }] : [],
      };
    }

    if (chain === 'ETH') {
      const res = await fetch(
        `https://api.ethplorer.io/getAddressInfo/${encodeURIComponent(address)}?apiKey=freekey`,
        { signal: AbortSignal.timeout(10_000) },
      );
      if (!res.ok) throw new Error(`Ethplorer returned HTTP ${res.status}`);
      const info = (await res.json()) as any;
      const ethBalance = Number((info.ETH?.balance ?? 0).toFixed(6));
      const usdPrice = info.ETH?.price?.rate ?? 0;
      const tokens = (info.tokens ?? []).slice(0, 10).map((t: any) => {
        const decimals = Number(t.tokenInfo?.decimals ?? 18);
        const bal = t.rawBalance ? Number(t.rawBalance) / Math.pow(10, decimals) : t.balance ?? 0;
        return `${t.tokenInfo?.symbol || 'TOKEN'}: ${Number(bal).toFixed(4)}`;
      });

      return {
        data: {
          network: 'Ethereum (ETH)',
          address,
          balance_eth: ethBalance,
          balance_usd: usdPrice ? Number((ethBalance * usdPrice).toFixed(2)) : undefined,
          tx_count: info.countTxs ?? 0,
          is_contract: Boolean(info.contractInfo),
          tokens,
          explorer_url: `https://etherscan.io/address/${address}`,
        },
        riskSignals: (info.countTxs ?? 0) > 0 ? [{
          type: 'crypto_activity',
          severity: ethBalance >= 5 ? ('MEDIUM' as const) : ('INFO' as const),
          score: ethBalance >= 5 ? 5 : 1,
          description: `Ethereum wallet active: ${info.countTxs} txs, ${ethBalance} ETH${tokens.length ? ` · Tokens: ${tokens.slice(0, 4).join(', ')}` : ''}`,
        }] : [],
      };
    }

    if (chain === 'TRON') {
      const res = await fetch(
        `https://apilist.tronscanapi.com/api/accountv2?address=${encodeURIComponent(address)}`,
        { signal: AbortSignal.timeout(10_000) },
      );
      if (!res.ok) throw new Error(`TronScan returned HTTP ${res.status}`);
      const info = (await res.json()) as any;
      const trxBalance = Number(((info.balance ?? 0) / 1e6).toFixed(4));
      const txCount = info.totalTransactionCount ?? 0;
      const tokens = (info.withPriceTokens ?? []).slice(0, 8).map((t: any) => {
        const dec = Number(t.tokenDecimal ?? 6);
        const bal = Number(t.balance ?? 0) / Math.pow(10, dec);
        return `${t.tokenAbbr || t.tokenName}: ${bal.toFixed(2)}`;
      });

      return {
        data: {
          network: 'TRON (TRX)',
          address,
          balance_trx: trxBalance,
          tx_count: txCount,
          tokens,
          explorer_url: `https://tronscan.org/#/address/${address}`,
        },
        riskSignals: txCount > 0 ? [{
          type: 'crypto_activity',
          severity: 'INFO' as const,
          score: 2,
          description: `TRON wallet active: ${txCount} txs, ${trxBalance} TRX`,
        }] : [],
      };
    }

    return {
      data: {
        network: 'Unknown',
        address,
        note: 'Supported formats: Bitcoin (1/3/bc1), Ethereum (0x...), TRON (T...)',
      },
    };
  }
}
