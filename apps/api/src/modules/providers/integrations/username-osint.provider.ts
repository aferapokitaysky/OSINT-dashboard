import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class UsernameOsintProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'username-osint',
    displayName: 'Username Social & Dev Lookup',
    description: 'Check public profiles across GitHub, GitLab, Reddit, and Dev.to',
    supports: [EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Public profile APIs (no API key)',
    homepage: 'https://github.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const handle = ctx.value.trim().replace(/^@/, '');
    const ua = { 'User-Agent': 'OSINT-Whiteboard/1.0' };

    const checks = await Promise.allSettled([
      fetch(`https://api.github.com/users/${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8_000), headers: ua }).then(async (r) =>
        r.ok ? { platform: 'GitHub', url: `https://github.com/${handle}`, data: await r.json() } : null,
      ),
      fetch(`https://gitlab.com/api/v4/users?username=${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8_000), headers: ua }).then(async (r) => {
        if (!r.ok) return null;
        const arr = (await r.json()) as any[];
        return arr.length > 0 ? { platform: 'GitLab', url: arr[0].web_url || `https://gitlab.com/${handle}`, data: arr[0] } : null;
      }),
      fetch(`https://www.reddit.com/user/${encodeURIComponent(handle)}/about.json`, { signal: AbortSignal.timeout(8_000), headers: ua }).then(async (r) =>
        r.ok ? { platform: 'Reddit', url: `https://www.reddit.com/user/${handle}`, data: await r.json() } : null,
      ),
      fetch(`https://dev.to/api/users/by_username?url=${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8_000), headers: ua }).then(async (r) =>
        r.ok ? { platform: 'Dev.to', url: `https://dev.to/${handle}`, data: await r.json() } : null,
      ),
    ]);

    const found: Array<{ platform: string; url: string; name?: string; bio?: string }> = [];
    for (const c of checks) {
      if (c.status === 'fulfilled' && c.value) {
        const d: any = c.value.data;
        found.push({
          platform: c.value.platform,
          url: c.value.url,
          name: d?.name || d?.data?.subreddit?.title || undefined,
          bio: d?.bio || d?.summary || undefined,
        });
      }
    }

    return {
      data: {
        username: handle,
        profiles_found: found.length,
        platforms: found.map((f) => f.platform),
        urls: found.map((f) => f.url),
        details: found,
      },
      relatedEntities: found.map((p) => ({
        kind: EntityKind.URL,
        value: p.url,
        relation: `profile_${p.platform.toLowerCase()}`,
        confidence: 0.85,
      })),
      riskSignals: found.length > 0 ? [{
        type: 'username_match',
        severity: 'INFO' as const,
        score: found.length,
        description: `Username "${handle}" found on ${found.length} platform(s): ${found.map((f) => f.platform).join(', ')}`,
      }] : [],
    };
  }
}
