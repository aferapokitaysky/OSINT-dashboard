import { resolve4 } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

async function checkTorExitNode(ipv4: string): Promise<boolean> {
  if (isIP(ipv4) !== 4) return false;
  const reversed = ipv4.split('.').reverse().join('.');
  // Official Tor Project exit list DNSBL query
  try {
    const records = await resolve4(`${reversed}.dnsel.torproject.org`);
    return records.includes('127.0.0.2');
  } catch {
    return false;
  }
}

export class VpnProxyTorProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'vpn-proxy-tor',
    displayName: 'VPN, прокси, Tor, хостинг',
    description: 'Detect VPN/proxy anonymizers, datacenter/hosting providers, mobile carriers, and official Tor exit nodes',
    supports: [EntityKind.IP],
    requiresApiKey: false,
    freeTier: 'Public ip-api.com + Tor DNSBL (no API key)',
    homepage: 'https://metrics.torproject.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const ip = ctx.value.trim();
    const [ipApiRes, isTorExit] = await Promise.all([
      fetch(
        `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,city,isp,org,as,reverse,mobile,proxy,hosting,query`,
        { signal: AbortSignal.timeout(9_000) },
      ).catch(() => null),
      checkTorExitNode(ip),
    ]);

    let info: Record<string, any> = {};
    if (ipApiRes?.ok) {
      info = (await ipApiRes.json()) as Record<string, any>;
    }

    const isProxyOrVpn = Boolean(info.proxy);
    const isHosting = Boolean(info.hosting);
    const isMobile = Boolean(info.mobile);

    const classifications: string[] = [];
    if (isTorExit) classifications.push('Tor Exit Node');
    if (isProxyOrVpn) classifications.push('VPN / Proxy');
    if (isHosting) classifications.push('Hosting / Datacenter');
    if (isMobile) classifications.push('Mobile Carrier');
    if (classifications.length === 0) classifications.push('Residential / Regular ISP');

    const riskSignals: NonNullable<ProviderRunResult<any>['riskSignals']> = [];
    if (isTorExit) {
      riskSignals.push({
        type: 'tor_exit_node',
        severity: 'MEDIUM' as const,
        score: 6,
        description: `${ip} is listed as an active Tor exit node (dnsel.torproject.org)`,
      });
    } else if (isProxyOrVpn) {
      riskSignals.push({
        type: 'vpn_or_proxy',
        severity: 'LOW' as const,
        score: 3,
        description: `${ip} flagged as VPN / Proxy anonymizer (${info.isp || info.org || 'unknown ISP'})`,
      });
    }

    return {
      data: {
        ip,
        classification: classifications.join(' · '),
        is_tor_exit: isTorExit,
        is_vpn_or_proxy: isProxyOrVpn,
        is_hosting: isHosting,
        is_mobile: isMobile,
        reverse_dns: info.reverse || undefined,
        isp: info.isp || undefined,
        organization: info.org || undefined,
        asn: info.as || undefined,
        location: [info.city, info.country].filter(Boolean).join(', ') || undefined,
      },
      riskSignals,
    };
  }
}
