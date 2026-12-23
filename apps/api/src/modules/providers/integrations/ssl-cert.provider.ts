import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as tls from 'node:tls';
import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return true;
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  const p = v4.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return false;
  return p[0] === 0 || p[0] === 10 || p[0] === 127 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}

async function assertPublicHost(raw: string): Promise<{ host: string; port: number }> {
  const cleaned = raw.trim().replace(/^https?:\/\//i, '').split('/')[0];
  const [hostPart, portPart] = cleaned.split(':');
  const host = (hostPart || '').toLowerCase();
  const port = portPart ? Number(portPart) : 443;
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private or internal hostnames are blocked');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid port');
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private or reserved IP addresses are blocked');
    return { host, port };
  }
  if (!host.includes('.')) throw new Error('Single-label internal hostnames are blocked');
  const records = await lookup(host, { all: true });
  if (!records.length) throw new Error('Could not resolve hostname');
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new Error('Hostname resolves to a private or reserved IP');
  }
  return { host, port };
}

function fetchTlsCert(host: string, port: number): Promise<{ cert: tls.PeerCertificate; protocol: string | null }> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: isIP(host) ? undefined : host,
        rejectUnauthorized: false,
        timeout: 7_000,
      },
      () => {
        const cert = socket.getPeerCertificate(false);
        const protocol = socket.getProtocol();
        socket.end();
        if (!cert || !Object.keys(cert).length) {
          reject(new Error('No peer TLS certificate presented'));
          return;
        }
        resolve({ cert, protocol });
      },
    );
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('TLS handshake timed out'));
    });
    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}

export class SslCertProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'ssl-cert',
    displayName: 'SSL/TLS Certificate Inspector',
    description: 'Live TLS handshake inspection: SAN domains, issuer, expiry, SHA-256 fingerprint, and TLS protocol version',
    supports: [EntityKind.DOMAIN, EntityKind.IP, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Direct TLS handshake (no API key)',
    homepage: 'https://crt.sh',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const { host, port } = await assertPublicHost(ctx.value);
    const { cert, protocol } = await fetchTlsCert(host, port);

    const rawSan = cert.subjectaltname || '';
    const sanDomains = Array.from(
      new Set(
        rawSan
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.startsWith('DNS:'))
          .map((s) => s.slice(4).replace(/^\*\./, '').toLowerCase())
          .filter((d) => d && d !== host && d.includes('.')),
      ),
    );

    const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
    const daysRemaining = validTo ? Math.floor((validTo.getTime() - Date.now()) / 86_400_000) : null;
    const isExpired = daysRemaining !== null && daysRemaining < 0;
    const isSelfSigned = Boolean(cert.subject?.CN && cert.issuer?.CN && cert.subject.CN === cert.issuer.CN);

    const riskSignals: ProviderRunResult<any>['riskSignals'] = [];
    if (isExpired) {
      riskSignals.push({
        type: 'ssl_expired',
        severity: 'MEDIUM' as const,
        score: 5,
        description: `TLS certificate on ${host}:${port} expired (${cert.valid_to})`,
      });
    } else if (isSelfSigned) {
      riskSignals.push({
        type: 'ssl_self_signed',
        severity: 'LOW' as const,
        score: 3,
        description: `Self-signed TLS certificate detected on ${host}:${port}`,
      });
    }

    return {
      data: {
        host,
        port,
        protocol: protocol || 'unknown',
        subject_cn: cert.subject?.CN || undefined,
        subject_org: cert.subject?.O || undefined,
        issuer_cn: cert.issuer?.CN || undefined,
        issuer_org: cert.issuer?.O || undefined,
        valid_from: cert.valid_from,
        valid_to: cert.valid_to,
        days_remaining: daysRemaining,
        fingerprint_sha256: cert.fingerprint256,
        serial_number: cert.serialNumber,
        san_count: sanDomains.length,
        san_domains: sanDomains.slice(0, 15),
      },
      relatedEntities: sanDomains.slice(0, 8).map((domain) => ({
        kind: EntityKind.DOMAIN,
        value: domain,
        relation: 'tls_san',
        confidence: 0.9,
      })),
      riskSignals,
    };
  }
}
