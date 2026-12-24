import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

const KNOWN_WALLET_LABELS: Record<string, { label: string; category: 'sanctioned' | 'mixer' | 'exchange' }> = {
  // Public OFAC-sanctioned Tornado Cash & Ronin/Lazarus addresses
  '0x8589427373d6d84e98730d7795d8f6f8731fda16': { label: 'Tornado Cash: Router (OFAC Sanctioned)', category: 'sanctioned' },
  '0x722122df12d4e14e13ac3b6895a86e84145b6967': { label: 'Tornado Cash: Proxy (OFAC Sanctioned)', category: 'sanctioned' },
  '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b': { label: 'Tornado Cash: Main Router (OFAC Sanctioned)', category: 'sanctioned' },
  '0x098b716b8aaf21512996dc57eb0615e2383e2f96': { label: 'Lazarus Group / Ronin Bridge Exploiter (OFAC)', category: 'sanctioned' },
  // Well-known public exchange hot wallets
  '0x28c6c06298d514db089934071355e5743bf21d60': { label: 'Binance Hot Wallet 14', category: 'exchange' },
  '0x21a31ee1afc51d94c2efccaa2092ad1028285549': { label: 'Binance Hot Wallet 15', category: 'exchange' },
  '0x71660c4005ba85c37ccec55d0c4493e66fe775d3': { label: 'Coinbase Hot Wallet', category: 'exchange' },
};

async function fetchUsdSpot(symbol: 'BTC' | 'ETH' | 'SOL' | 'LTC' | 'DOGE' | 'TRX'): Promise<number | null> {
  try {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${symbol}-USD/spot`, {
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    const n = Number(json?.data?.amount);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function detectChain(addr: string): 'BTC' | 'ETH' | 'TRON' | 'LTC' | 'DOGE' | 'SOL' | 'UNKNOWN' {
  const v = addr.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(v)) return 'ETH';
  if (/^(bc1[a-zA-HJ-NP-Z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(v)) return 'BTC';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(v)) return 'TRON';
  if (/^(ltc1[a-zA-HJ-NP-Z0-9]{25,62}|[LM][a-km-zA-HJ-NP-Z1-9]{26,33})$/.test(v)) return 'LTC';
  if (/^D[5-9A-HJ-NP-U][1-9A-HJ-NP-Za-km-z]{32}$/.test(v)) return 'DOGE';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) return 'SOL';
  return 'UNKNOWN';
}

export class CryptoBlockchainProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'crypto-blockchain',
    displayName: 'Crypto Explorer (BTC / ETH / TRON / SOL / LTC / DOGE)',
    description: 'Inspect balances, transaction counts, tokens, and counterparty graph for Bitcoin, Ethereum, TRON, Solana, Litecoin, and Dogecoin',
    supports: [EntityKind.CRYPTO_WALLET],
    requiresApiKey: false,
    freeTier: 'Public explorer & RPC APIs (no API key)',
    homepage: 'https://blockstream.info',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const address = ctx.value.trim();
    const chain = detectChain(address);
    const knownTag = KNOWN_WALLET_LABELS[address.toLowerCase()];

    const tagSignals = knownTag
      ? [{
          type: knownTag.category === 'sanctioned' ? 'ofac_sanctioned_wallet' : 'known_wallet_label',
          severity: knownTag.category === 'sanctioned' ? ('CRITICAL' as const) : ('INFO' as const),
          score: knownTag.category === 'sanctioned' ? 10 : 1,
          description: `Public Attribution Tag: ${knownTag.label}`,
        }]
      : [];

    if (chain === 'BTC') {
      const [infoRes, txsRes, btcUsd] = await Promise.all([
        fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(10_000) }),
        fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}/txs`, { signal: AbortSignal.timeout(10_000) }),
        fetchUsdSpot('BTC'),
      ]);
      if (!infoRes.ok) throw new Error(`Blockstream returned HTTP ${infoRes.status}`);
      const info = (await infoRes.json()) as any;
      const txs = txsRes.ok ? ((await txsRes.json()) as any[]) : [];

      const funded = (info.chain_stats?.funded_txo_sum ?? 0) / 1e8;
      const spent = (info.chain_stats?.spent_txo_sum ?? 0) / 1e8;
      const balanceBtc = Number((funded - spent).toFixed(8));
      const txCount = (info.chain_stats?.tx_count ?? 0) + (info.mempool_stats?.tx_count ?? 0);

      const counterparties = new Map<string, string>();
      for (const tx of txs.slice(0, 8)) {
        const isSender = (tx.vin ?? []).some((v: any) => v.prevout?.scriptpubkey_address === address);
        for (const vout of tx.vout ?? []) {
          const a = vout.scriptpubkey_address;
          if (a && a !== address && counterparties.size < 6) {
            counterparties.set(a, isSender ? 'sent_btc_to' : 'received_btc_from');
          }
        }
      }

      return {
        data: {
          network: 'Bitcoin (BTC)',
          address,
          attribution_tag: knownTag?.label,
          balance_btc: balanceBtc,
          balance_usd: btcUsd ? Number((balanceBtc * btcUsd).toFixed(2)) : undefined,
          total_received_btc: Number(funded.toFixed(8)),
          total_spent_btc: Number(spent.toFixed(8)),
          tx_count: txCount,
          counterparties_sampled: counterparties.size,
          recent_txids: txs.slice(0, 5).map((t) => t.txid),
          explorer_url: `https://blockstream.info/address/${address}`,
        },
        relatedEntities: Array.from(counterparties.entries()).map(([cp, relation]) => ({
          kind: EntityKind.CRYPTO_WALLET,
          value: cp,
          relation,
          confidence: 0.9,
        })),
        riskSignals: [
          ...tagSignals,
          ...(txCount > 0 ? [{
            type: 'crypto_activity',
            severity: balanceBtc >= 1 ? ('MEDIUM' as const) : ('INFO' as const),
            score: balanceBtc >= 1 ? 5 : 1,
            description: `Bitcoin wallet active: ${txCount} txs, balance ${balanceBtc} BTC${btcUsd ? ` (~$${(balanceBtc * btcUsd).toFixed(0)})` : ''}`,
          }] : []),
        ],
      };
    }

    if (chain === 'ETH') {
      const [infoRes, txRes] = await Promise.all([
        fetch(`https://api.ethplorer.io/getAddressInfo/${encodeURIComponent(address)}?apiKey=freekey`, {
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(`https://api.ethplorer.io/getAddressTransactions/${encodeURIComponent(address)}?apiKey=freekey&limit=8`, {
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null),
      ]);
      if (!infoRes.ok) throw new Error(`Ethplorer returned HTTP ${infoRes.status}`);
      const info = (await infoRes.json()) as any;
      const txs = txRes?.ok ? ((await txRes.json()) as any[]) : [];
      const ethBalance = Number((info.ETH?.balance ?? 0).toFixed(6));
      const usdPrice = info.ETH?.price?.rate ?? 0;
      const tokens = (info.tokens ?? []).slice(0, 10).map((t: any) => {
        const decimals = Number(t.tokenInfo?.decimals ?? 18);
        const bal = t.rawBalance ? Number(t.rawBalance) / Math.pow(10, decimals) : t.balance ?? 0;
        return `${t.tokenInfo?.symbol || 'TOKEN'}: ${Number(bal).toFixed(4)}`;
      });

      const counterparties = new Map<string, string>();
      const addrLow = address.toLowerCase();
      if (Array.isArray(txs)) {
        for (const tx of txs) {
          const from = String(tx.from || '').toLowerCase();
          const to = String(tx.to || '').toLowerCase();
          if (from === addrLow && to && to !== addrLow && counterparties.size < 6) {
            counterparties.set(tx.to, 'sent_eth_to');
          } else if (to === addrLow && from && from !== addrLow && counterparties.size < 6) {
            counterparties.set(tx.from, 'received_eth_from');
          }
        }
      }

      return {
        data: {
          network: 'Ethereum (ETH)',
          address,
          attribution_tag: knownTag?.label,
          balance_eth: ethBalance,
          balance_usd: usdPrice ? Number((ethBalance * usdPrice).toFixed(2)) : undefined,
          tx_count: info.countTxs ?? 0,
          is_contract: Boolean(info.contractInfo),
          tokens,
          counterparties_sampled: counterparties.size,
          explorer_url: `https://etherscan.io/address/${address}`,
        },
        relatedEntities: Array.from(counterparties.entries()).map(([cp, relation]) => ({
          kind: EntityKind.CRYPTO_WALLET,
          value: cp,
          relation,
          confidence: 0.9,
        })),
        riskSignals: [
          ...tagSignals,
          ...((info.countTxs ?? 0) > 0 ? [{
            type: 'crypto_activity',
            severity: ethBalance >= 5 ? ('MEDIUM' as const) : ('INFO' as const),
            score: ethBalance >= 5 ? 5 : 1,
            description: `Ethereum wallet active: ${info.countTxs} txs, ${ethBalance} ETH${tokens.length ? ` · Tokens: ${tokens.slice(0, 4).join(', ')}` : ''}`,
          }] : []),
        ],
      };
    }

    if (chain === 'TRON') {
      const [infoRes, txRes] = await Promise.all([
        fetch(`https://apilist.tronscanapi.com/api/accountv2?address=${encodeURIComponent(address)}`, {
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(`https://apilist.tronscanapi.com/api/transaction?sort=-timestamp&limit=8&address=${encodeURIComponent(address)}`, {
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null),
      ]);
      if (!infoRes.ok) throw new Error(`TronScan returned HTTP ${infoRes.status}`);
      const info = (await infoRes.json()) as any;
      const txPayload = txRes?.ok ? ((await txRes.json()) as any) : null;
      const trxBalance = Number(((info.balance ?? 0) / 1e6).toFixed(4));
      const txCount = info.totalTransactionCount ?? 0;
      const tokens = (info.withPriceTokens ?? []).slice(0, 8).map((t: any) => {
        const dec = Number(t.tokenDecimal ?? 6);
        const bal = Number(t.balance ?? 0) / Math.pow(10, dec);
        return `${t.tokenAbbr || t.tokenName}: ${bal.toFixed(2)}`;
      });

      const counterparties = new Map<string, string>();
      for (const tx of (txPayload?.data ?? []).slice(0, 8)) {
        const from = tx.ownerAddress;
        const to = tx.toAddress;
        if (from === address && to && to !== address && counterparties.size < 6) {
          counterparties.set(to, 'sent_trx_to');
        } else if (to === address && from && from !== address && counterparties.size < 6) {
          counterparties.set(from, 'received_trx_from');
        }
      }

      return {
        data: {
          network: 'TRON (TRX)',
          address,
          balance_trx: trxBalance,
          tx_count: txCount,
          tokens,
          counterparties_sampled: counterparties.size,
          explorer_url: `https://tronscan.org/#/address/${address}`,
        },
        relatedEntities: Array.from(counterparties.entries()).map(([cp, relation]) => ({
          kind: EntityKind.CRYPTO_WALLET,
          value: cp,
          relation,
          confidence: 0.9,
        })),
        riskSignals: txCount > 0 ? [{
          type: 'crypto_activity',
          severity: 'INFO' as const,
          score: 2,
          description: `TRON wallet active: ${txCount} txs, ${trxBalance} TRX`,
        }] : [],
      };
    }

    if (chain === 'SOL') {
      const rpcUrl = 'https://api.mainnet-beta.solana.com';
      const [balRes, sigRes] = await Promise.all([
        fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [address] }),
          signal: AbortSignal.timeout(10_000),
        }),
        fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'getSignaturesForAddress', params: [address, { limit: 8 }] }),
          signal: AbortSignal.timeout(10_000),
        }),
      ]);
      if (!balRes.ok) throw new Error(`Solana RPC returned HTTP ${balRes.status}`);
      const balJson = (await balRes.json()) as any;
      const sigJson = sigRes.ok ? ((await sigRes.json()) as any) : null;
      const solBalance = Number(((balJson.result?.value ?? 0) / 1e9).toFixed(6));
      const sigs = Array.isArray(sigJson?.result) ? sigJson.result : [];

      return {
        data: {
          network: 'Solana (SOL)',
          address,
          balance_sol: solBalance,
          recent_signatures_count: sigs.length,
          recent_signatures: sigs.slice(0, 5).map((s: any) => s.signature),
          explorer_url: `https://solscan.io/account/${address}`,
        },
        riskSignals: sigs.length > 0 ? [{
          type: 'crypto_activity',
          severity: solBalance >= 50 ? ('MEDIUM' as const) : ('INFO' as const),
          score: solBalance >= 50 ? 5 : 1,
          description: `Solana wallet active: ${solBalance} SOL (${sigs.length} recent signatures)`,
        }] : [],
      };
    }

    if (chain === 'LTC' || chain === 'DOGE') {
      const coin = chain.toLowerCase();
      const res = await fetch(
        `https://api.blockcypher.com/v1/${coin}/main/addrs/${encodeURIComponent(address)}/balance`,
        { signal: AbortSignal.timeout(10_000) },
      );
      if (!res.ok) throw new Error(`BlockCypher (${chain}) returned HTTP ${res.status}`);
      const info = (await res.json()) as any;
      const balance = Number(((info.final_balance ?? 0) / 1e8).toFixed(6));
      const received = Number(((info.total_received ?? 0) / 1e8).toFixed(6));
      const sent = Number(((info.total_sent ?? 0) / 1e8).toFixed(6));
      const txCount = info.final_n_tx ?? info.n_tx ?? 0;

      return {
        data: {
          network: chain === 'LTC' ? 'Litecoin (LTC)' : 'Dogecoin (DOGE)',
          address,
          balance,
          total_received: received,
          total_sent: sent,
          tx_count: txCount,
          explorer_url: `https://live.blockcypher.com/${coin}/address/${address}/`,
        },
        riskSignals: txCount > 0 ? [{
          type: 'crypto_activity',
          severity: 'INFO' as const,
          score: 2,
          description: `${chain} wallet active: ${txCount} txs, balance ${balance} ${chain}`,
        }] : [],
      };
    }

    return {
      data: {
        network: 'Unknown',
        address,
        note: 'Supported formats: BTC (1/3/bc1), ETH (0x...), TRON (T...), SOL (base58), LTC (L/M/ltc1), DOGE (D...)',
      },
    };
  }
}
