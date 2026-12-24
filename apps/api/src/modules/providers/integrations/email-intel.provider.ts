import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';
import { promises as dns } from 'dns';
import { createHash } from 'crypto';

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com',
  'yopmail.com', 'trashmail.com', 'sharklasers.com', 'dispostable.com',
  'getnada.com', 'temp-mail.org', 'mohmal.com', 'maildrop.cc',
]);

export class EmailIntelProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'email-intel',
    displayName: 'Email Domain, MX/SPF/DMARC & Gravatar',
    description: 'Inspect email domain MX records, SPF/DMARC posture, disposable-domain check, and public Gravatar profile',
    supports: [EntityKind.EMAIL],
    requiresApiKey: false,
    freeTier: 'Public DNS & Gravatar (no API key)',
    homepage: 'https://gravatar.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const email = ctx.value.trim().toLowerCase();
    const parts = email.split('@');
    if (parts.length !== 2 || !parts[1]) {
      return { data: { email, error: 'Invalid email format' } };
    }
    const domain = parts[1];
    const md5 = createHash('md5').update(email).digest('hex');

    const [mxRes, txtRes, dmarcRes, gravatarRes, ghRes] = await Promise.allSettled([
      dns.resolveMx(domain),
      dns.resolveTxt(domain),
      dns.resolveTxt(`_dmarc.${domain}`),
      fetch(`https://www.gravatar.com/${md5}.json`, {
        signal: AbortSignal.timeout(6_000),
        headers: { 'User-Agent': '0xDash-OSINT/1.0' },
      }).then(async (r) => (r.ok ? r.json() : null)),
      fetch(`https://api.github.com/search/users?q=${encodeURIComponent(`${email} in:email`)}&per_page=3`, {
        signal: AbortSignal.timeout(6_000),
        headers: { 'User-Agent': '0xDash-OSINT/1.0', Accept: 'application/vnd.github+json' },
      }).then(async (r) => (r.ok ? r.json() : null)),
    ]);

    const mx = mxRes.status === 'fulfilled' ? mxRes.value.map((m) => m.exchange) : [];
    const txtFlat = txtRes.status === 'fulfilled' ? txtRes.value.map((r) => r.join('')) : [];
    const spf = txtFlat.find((t) => t.toLowerCase().startsWith('v=spf1'));
    const dmarcFlat = dmarcRes.status === 'fulfilled' ? dmarcRes.value.map((r) => r.join('')) : [];
    const dmarc = dmarcFlat.find((t) => t.toLowerCase().startsWith('v=dmarc1'));
    const gravatarData = gravatarRes.status === 'fulfilled' ? (gravatarRes.value as any)?.entry?.[0] : null;
    const ghUsers: Array<{ login: string; html_url: string }> =
      ghRes.status === 'fulfilled' && Array.isArray((ghRes.value as any)?.items)
        ? (ghRes.value as any).items
        : [];
    const isDisposable = DISPOSABLE_DOMAINS.has(domain);

    const gravatarAccounts: string[] = Array.isArray(gravatarData?.accounts)
      ? gravatarData.accounts.map((a: any) => a.url).filter(Boolean)
      : [];
    const discoveredUsernames = Array.from(
      new Set([
        ...ghUsers.map((u) => u.login).filter(Boolean),
        ...(gravatarData?.preferredUsername ? [String(gravatarData.preferredUsername)] : []),
      ]),
    );

    const riskSignals = [];
    if (isDisposable) {
      riskSignals.push({
        type: 'disposable_email',
        severity: 'MEDIUM' as const,
        score: 5,
        description: `Email uses a known disposable/temporary domain (${domain})`,
      });
    }
    if (mx.length === 0) {
      riskSignals.push({
        type: 'no_mx_records',
        severity: 'LOW' as const,
        score: 2,
        description: `Domain ${domain} has no MX records`,
      });
    }

    return {
      data: {
        email,
        domain,
        disposable: isDisposable,
        mx_records: mx,
        spf: spf || 'missing',
        dmarc: dmarc || 'missing',
        gravatar_found: Boolean(gravatarData),
        gravatar_name: gravatarData?.displayName,
        gravatar_location: gravatarData?.currentLocation,
        gravatar_url: gravatarData?.profileUrl,
        gravatar_accounts: gravatarAccounts.slice(0, 6),
        github_matched_usernames: ghUsers.map((u) => u.login),
        discovered_usernames: discoveredUsernames,
      },
      relatedEntities: [
        {
          kind: EntityKind.DOMAIN,
          value: domain,
          relation: 'email_domain',
          confidence: 1.0,
        },
        ...discoveredUsernames.slice(0, 3).map((u) => ({
          kind: EntityKind.USERNAME,
          value: u,
          relation: 'email_to_username',
          confidence: 0.9,
        })),
        ...gravatarAccounts.slice(0, 4).map((url) => ({
          kind: EntityKind.URL,
          value: url,
          relation: 'gravatar_social',
          confidence: 0.85,
        })),
      ],
      riskSignals,
    };
  }
}
