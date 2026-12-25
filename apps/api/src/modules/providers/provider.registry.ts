import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BaseProvider } from '@osint/plugin-sdk';
import { ShodanProvider } from './integrations/shodan.provider';
import { HibpProvider } from './integrations/hibp.provider';
import { VirusTotalProvider } from './integrations/virustotal.provider';
import { AbuseIpDbProvider } from './integrations/abuseipdb.provider';
import { WhoisProvider } from './integrations/whois.provider';
import { DnsProvider } from './integrations/dns.provider';
import { EtherscanProvider } from './integrations/etherscan.provider';
import { CryptoBlockchainProvider } from './integrations/crypto-blockchain.provider';
import { IpGeoProvider } from './integrations/ip-geo.provider';
import { CrtShProvider } from './integrations/crtsh.provider';
import { HoleheProvider } from './integrations/holehe.provider';
import { SherlockProvider } from './integrations/sherlock.provider';
import { UsernameOsintProvider } from './integrations/username-osint.provider';
import { WaybackProvider } from './integrations/wayback.provider';
import { HttpHeadersProvider } from './integrations/http-headers.provider';
import { EmailIntelProvider } from './integrations/email-intel.provider';
import { SslCertProvider } from './integrations/ssl-cert.provider';
import { BgpAsnProvider } from './integrations/bgp-asn.provider';
import { ThreatIntelProvider } from './integrations/threat-intel.provider';
import { PhoneIntelProvider } from './integrations/phone-intel.provider';
import { PortScanProvider } from './integrations/port-scan.provider';
import { VpnProxyTorProvider } from './integrations/vpn-proxy-tor.provider';
import { WebTechTrackersProvider } from './integrations/web-tech-trackers.provider';
import { DnsblBlacklistProvider } from './integrations/dnsbl-blacklist.provider';
import { RdapWhoisProvider } from './integrations/rdap-whois.provider';
import { GithubEmailLeakProvider } from './integrations/github-email-leak.provider';
import { WellKnownReconProvider } from './integrations/well-known-recon.provider';
import { FaviconHashProvider } from './integrations/favicon-hash.provider';
import { TyposquatDnstwistProvider } from './integrations/typosquat-dnstwist.provider';
import { ReverseIpOtxProvider } from './integrations/reverse-ip-otx.provider';
import { JsEndpointMinerProvider } from './integrations/js-endpoint-miner.provider';
import { MalwareBazaarThreatFoxProvider } from './integrations/malwarebazaar-threatfox.provider';
import { TelegramPublicProvider } from './integrations/telegram-public.provider';
import { GleifCompanyProvider } from './integrations/gleif-company.provider';
import { PgpKeyserverProvider } from './integrations/pgp-keyserver.provider';
import { EnsResolverProvider } from './integrations/ens-resolver.provider';
import { EntityKind } from '@osint/types';

@Injectable()
export class ProviderRegistry implements OnModuleInit {
  private readonly logger = new Logger(ProviderRegistry.name);
  private providers: Map<string, BaseProvider> = new Map();
  private uiKeys: Record<string, string> = {};
  private readonly keysFile = path.join(process.cwd(), '.osint-provider-keys.json');

  private readonly keyedFactories: Record<
    string,
    { envKey: string; create: (apiKey?: string) => BaseProvider }
  > = {
    etherscan: { envKey: 'ETHERSCAN_API_KEY', create: (apiKey) => new EtherscanProvider({ apiKey }) },
    shodan: { envKey: 'SHODAN_API_KEY', create: (apiKey) => new ShodanProvider({ apiKey }) },
    hibp: { envKey: 'HIBP_API_KEY', create: (apiKey) => new HibpProvider({ apiKey }) },
    virustotal: { envKey: 'VIRUSTOTAL_API_KEY', create: (apiKey) => new VirusTotalProvider({ apiKey }) },
    abuseipdb: { envKey: 'ABUSEIPDB_API_KEY', create: (apiKey) => new AbuseIpDbProvider({ apiKey }) },
  };

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    this.loadKeysFromDisk();
    for (const [name, cfg] of Object.entries(this.keyedFactories)) {
      const resolvedKey = this.uiKeys[name] || this.configService.get<string>(cfg.envKey);
      this.register(cfg.create(resolvedKey));
    }
    this.register(new WhoisProvider());
    this.register(new DnsProvider());
    this.register(new CryptoBlockchainProvider());
    this.register(new IpGeoProvider());
    this.register(new CrtShProvider());
    this.register(new UsernameOsintProvider());
    this.register(new HoleheProvider(this.configService.get<string>('HOLEHE_EXECUTABLE')));
    this.register(new SherlockProvider(this.configService.get<string>('SHERLOCK_EXECUTABLE')));
    this.register(new WaybackProvider());
    this.register(new HttpHeadersProvider());
    this.register(new EmailIntelProvider());
    this.register(new SslCertProvider());
    this.register(new BgpAsnProvider());
    this.register(new ThreatIntelProvider());
    this.register(new PhoneIntelProvider());
    this.register(new PortScanProvider());
    this.register(new VpnProxyTorProvider());
    this.register(new WebTechTrackersProvider());
    this.register(new DnsblBlacklistProvider());
    this.register(new RdapWhoisProvider());
    this.register(new GithubEmailLeakProvider());
    this.register(new WellKnownReconProvider());
    this.register(new FaviconHashProvider());
    this.register(new TyposquatDnstwistProvider());
    this.register(new ReverseIpOtxProvider());
    this.register(new JsEndpointMinerProvider());
    this.register(new MalwareBazaarThreatFoxProvider());
    this.register(new TelegramPublicProvider());
    this.register(new GleifCompanyProvider());
    this.register(new PgpKeyserverProvider());
    this.register(new EnsResolverProvider());
  }

  private loadKeysFromDisk() {
    try {
      if (fs.existsSync(this.keysFile)) {
        const raw = fs.readFileSync(this.keysFile, 'utf8');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && v.trim()) this.uiKeys[k] = v.trim();
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to load saved provider keys: ${(err as Error).message}`);
    }
  }

  private saveKeysToDisk() {
    try {
      fs.writeFileSync(this.keysFile, JSON.stringify(this.uiKeys, null, 2), { mode: 0o600 });
    } catch (err) {
      this.logger.warn(`Failed to persist provider keys: ${(err as Error).message}`);
    }
  }

  private maskKey(key?: string | null): string | null {
    if (!key) return null;
    if (key.length <= 8) return `${key.slice(0, 2)}••••`;
    return `${key.slice(0, 4)}••••${key.slice(-4)}`;
  }

  supportsApiKey(name: string): boolean {
    return Boolean(this.keyedFactories[name]);
  }

  getKeyInfo(name: string): { maskedKey: string | null; source: 'ui' | 'env' | null } {
    const cfg = this.keyedFactories[name];
    if (!cfg) return { maskedKey: null, source: null };
    if (this.uiKeys[name]) {
      return { maskedKey: this.maskKey(this.uiKeys[name]), source: 'ui' };
    }
    const envVal = this.configService.get<string>(cfg.envKey);
    if (envVal) {
      return { maskedKey: this.maskKey(envVal), source: 'env' };
    }
    return { maskedKey: null, source: null };
  }

  setApiKey(name: string, rawKey: string) {
    const cfg = this.keyedFactories[name];
    if (!cfg) throw new BadRequestException(`Provider "${name}" does not support API keys`);
    const clean = rawKey.trim();
    if (clean.length < 6) throw new BadRequestException('API key is too short');
    this.uiKeys[name] = clean;
    this.saveKeysToDisk();
    const freshProvider = cfg.create(clean);
    this.register(freshProvider);
    const info = this.getKeyInfo(name);
    return { name, enabled: freshProvider.isEnabled(), ...info };
  }

  removeApiKey(name: string) {
    const cfg = this.keyedFactories[name];
    if (!cfg) throw new BadRequestException(`Provider "${name}" does not support API keys`);
    delete this.uiKeys[name];
    this.saveKeysToDisk();
    const envVal = this.configService.get<string>(cfg.envKey);
    const freshProvider = cfg.create(envVal);
    this.register(freshProvider);
    const info = this.getKeyInfo(name);
    return { name, enabled: freshProvider.isEnabled(), ...info };
  }

  private register(provider: BaseProvider) {
    this.providers.set(provider.meta.name, provider);
  }

  getProvidersForEntity(kind: EntityKind): BaseProvider[] {
    return Array.from(this.providers.values()).filter(
      p => p.isEnabled() && p.supports(kind)
    );
  }

  getProvider(name: string): BaseProvider | undefined {
    return this.providers.get(name);
  }

  getAll(): BaseProvider[] {
    return Array.from(this.providers.values());
  }
}
