import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BaseProvider } from '@osint/plugin-sdk';
import { ShodanProvider } from './integrations/shodan.provider';
import { HibpProvider } from './integrations/hibp.provider';
import { VirusTotalProvider } from './integrations/virustotal.provider';
import { AbuseIpDbProvider } from './integrations/abuseipdb.provider';
import { WhoisProvider } from './integrations/whois.provider';
import { DnsProvider } from './integrations/dns.provider';
import { CryptoBlockchainProvider } from './integrations/crypto-blockchain.provider';
import { IpGeoProvider } from './integrations/ip-geo.provider';
import { CrtShProvider } from './integrations/crtsh.provider';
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
import { EntityKind } from '@osint/types';

@Injectable()
export class ProviderRegistry implements OnModuleInit {
  private providers: Map<string, BaseProvider> = new Map();

  constructor(private readonly configService: ConfigService) {}

  onModuleInit() {
    this.register(new ShodanProvider({
      apiKey: this.configService.get('SHODAN_API_KEY'),
    }));
    this.register(new HibpProvider({
      apiKey: this.configService.get('HIBP_API_KEY'),
    }));
    this.register(new VirusTotalProvider({
      apiKey: this.configService.get('VIRUSTOTAL_API_KEY'),
    }));
    this.register(new AbuseIpDbProvider({
      apiKey: this.configService.get('ABUSEIPDB_API_KEY'),
    }));
    this.register(new WhoisProvider());
    this.register(new DnsProvider());
    this.register(new CryptoBlockchainProvider());
    this.register(new IpGeoProvider());
    this.register(new CrtShProvider());
    this.register(new UsernameOsintProvider());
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
