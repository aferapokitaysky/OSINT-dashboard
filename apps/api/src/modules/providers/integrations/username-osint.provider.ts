import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

interface PlatformHit {
  platform: string;
  category: 'dev' | 'social' | 'gaming' | 'security';
  url: string;
  name?: string;
  bio?: string;
  avatar?: string;
}

const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; 0xDash-OSINT/1.0)' };

async function fetchJson(url: string, timeoutMs = 6_500): Promise<any | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: UA });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchText(url: string, timeoutMs = 6_500): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: UA });
    if (!res.ok) return null;
    return (await res.text()).slice(0, 60_000);
  } catch {
    return null;
  }
}

export class UsernameOsintProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'username-osint',
    displayName: 'Username SOCMINT Scanner (35 платформ)',
    description: 'Deep concurrent username discovery across 35 social, dev, security, and gaming platforms with false-positive verification & alias pivot',
    supports: [EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Public profile APIs & verified page markers (no API key)',
    homepage: 'https://github.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const handle = ctx.value.trim().replace(/^@/, '');
    const enc = encodeURIComponent(handle);

    const probes: Array<Promise<PlatformHit | null>> = [
      // 1. GitHub (JSON API)
      fetchJson(`https://api.github.com/users/${enc}`).then((d) =>
        d?.login ? { platform: 'GitHub', category: 'dev', url: d.html_url || `https://github.com/${handle}`, name: d.name || undefined, bio: d.bio || undefined, avatar: d.avatar_url || undefined } : null,
      ),
      // 2. GitLab (JSON API)
      fetchJson(`https://gitlab.com/api/v4/users?username=${enc}`).then((arr) =>
        Array.isArray(arr) && arr.length > 0 ? { platform: 'GitLab', category: 'dev', url: arr[0].web_url || `https://gitlab.com/${handle}`, name: arr[0].name || undefined, avatar: arr[0].avatar_url || undefined } : null,
      ),
      // 3. Reddit (JSON API)
      fetchJson(`https://www.reddit.com/user/${enc}/about.json`).then((d) =>
        d?.data?.name ? { platform: 'Reddit', category: 'social', url: `https://www.reddit.com/user/${handle}`, name: d.data.subreddit?.title || d.data.name, bio: d.data.subreddit?.public_description || undefined } : null,
      ),
      // 4. Dev.to (JSON API)
      fetchJson(`https://dev.to/api/users/by_username?url=${enc}`).then((d) =>
        d?.username ? { platform: 'Dev.to', category: 'dev', url: `https://dev.to/${handle}`, name: d.name || undefined, bio: d.summary || undefined, avatar: d.profile_image || undefined } : null,
      ),
      // 5. Telegram (verified tgme_page_title marker)
      fetchText(`https://t.me/${enc}`).then((html) => {
        if (!html || !html.includes('tgme_page_title')) return null;
        const m = html.match(/<div class="tgme_page_title"[^>]*><span[^>]*>([^<]+)<\/span>/i);
        const title = m ? m[1].trim() : undefined;
        return { platform: 'Telegram', category: 'social', url: `https://t.me/${handle}`, name: title };
      }),
      // 6. Bluesky (official public API)
      fetchJson(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${enc}.bsky.social`).then((d) =>
        d?.did ? { platform: 'Bluesky', category: 'social', url: `https://bsky.app/profile/${handle}.bsky.social`, name: d.displayName || undefined, bio: d.description || undefined, avatar: d.avatar || undefined } : null,
      ),
      // 7. Keybase (JSON API)
      fetchJson(`https://keybase.io/_/api/1.0/user/lookup.json?usernames=${enc}`).then((d) => {
        const u = d?.them?.[0];
        return u?.basics?.username ? { platform: 'Keybase', category: 'security', url: `https://keybase.io/${handle}`, name: u.profile?.full_name || undefined, bio: u.profile?.bio || undefined } : null;
      }),
      // 8. HackerNews (Firebase JSON API)
      fetchJson(`https://hacker-news.firebaseio.com/v0/user/${enc}.json`).then((d) =>
        d?.id ? { platform: 'HackerNews', category: 'dev', url: `https://news.ycombinator.com/user?id=${handle}`, bio: typeof d.about === 'string' ? d.about.slice(0, 120) : undefined } : null,
      ),
      // 9. Docker Hub (JSON API)
      fetchJson(`https://hub.docker.com/v2/users/${enc}/`).then((d) =>
        d?.username ? { platform: 'DockerHub', category: 'dev', url: `https://hub.docker.com/u/${handle}`, name: d.full_name || undefined } : null,
      ),
      // 10. npm Registry (JSON API)
      fetchJson(`https://registry.npmjs.org/-/v1/search?text=maintainer:${enc}&size=1`).then((d) =>
        (d?.total ?? 0) > 0 ? { platform: 'npm', category: 'dev', url: `https://www.npmjs.com/~${handle}` } : null,
      ),
      // 11. PyPI
      fetchText(`https://pypi.org/user/${enc}/`).then((html) =>
        html && html.includes('author-profile') ? { platform: 'PyPI', category: 'dev', url: `https://pypi.org/user/${handle}/` } : null,
      ),
      // 12. Codeberg (Forgejo JSON API)
      fetchJson(`https://codeberg.org/api/v1/users/${enc}`).then((d) =>
        d?.login ? { platform: 'Codeberg', category: 'dev', url: `https://codeberg.org/${handle}`, name: d.full_name || undefined } : null,
      ),
      // 13. Bitbucket (JSON API)
      fetchJson(`https://api.bitbucket.org/2.0/users/${enc}`).then((d) =>
        d?.uuid ? { platform: 'Bitbucket', category: 'dev', url: `https://bitbucket.org/${handle}`, name: d.display_name || undefined } : null,
      ),
      // 14. Codeforces (JSON API)
      fetchJson(`https://codeforces.com/api/user.info?handles=${enc}`).then((d) => {
        const u = d?.status === 'OK' ? d.result?.[0] : null;
        return u ? { platform: 'Codeforces', category: 'dev', url: `https://codeforces.com/profile/${handle}`, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || undefined } : null;
      }),
      // 15. Chess.com (JSON API)
      fetchJson(`https://api.chess.com/pub/player/${enc.toLowerCase()}`).then((d) =>
        d?.username ? { platform: 'Chess.com', category: 'gaming', url: d.url || `https://www.chess.com/member/${handle}`, name: d.name || undefined, avatar: d.avatar || undefined } : null,
      ),
      // 16. Lichess (JSON API)
      fetchJson(`https://lichess.org/api/user/${enc}`).then((d) =>
        d?.id && !d?.disabled ? { platform: 'Lichess', category: 'gaming', url: d.url || `https://lichess.org/@/${handle}`, bio: d.profile?.bio || undefined } : null,
      ),
      // 17. Steam (verified persona marker)
      fetchText(`https://steamcommunity.com/id/${enc}`).then((html) => {
        if (!html || html.includes('The specified profile could not be found') || !html.includes('actual_persona_name')) return null;
        const m = html.match(/<span class="actual_persona_name">([^<]+)<\/span>/i);
        return { platform: 'Steam', category: 'gaming', url: `https://steamcommunity.com/id/${handle}`, name: m ? m[1].trim() : undefined };
      }),
      // 18. Habr (verified user card marker)
      fetchText(`https://habr.com/ru/users/${enc}/`).then((html) =>
        html && html.includes('tm-user-card') ? { platform: 'Habr', category: 'dev', url: `https://habr.com/ru/users/${handle}/` } : null,
      ),
      // 19. Mastodon.social (JSON API)
      fetchJson(`https://mastodon.social/api/v1/accounts/lookup?acct=${enc}`).then((d) =>
        d?.id ? { platform: 'Mastodon', category: 'social', url: d.url || `https://mastodon.social/@${handle}`, name: d.display_name || undefined, avatar: d.avatar || undefined } : null,
      ),
      // 20. TryHackMe (JSON API)
      fetchJson(`https://tryhackme.com/api/user/exist/${enc}`).then((d) =>
        d?.success === true ? { platform: 'TryHackMe', category: 'security', url: `https://tryhackme.com/p/${handle}` } : null,
      ),
      // 21. HackerOne
      fetchText(`https://hackerone.com/${enc}`).then((html) =>
        html && html.includes(`"username":"${handle}"`) ? { platform: 'HackerOne', category: 'security', url: `https://hackerone.com/${handle}` } : null,
      ),
      // 22. Medium
      fetchText(`https://medium.com/@${enc}`).then((html) =>
        html && html.includes(`@${handle}`) && !html.includes('PAGE NOT FOUND') ? { platform: 'Medium', category: 'social', url: `https://medium.com/@${handle}` } : null,
      ),
      // 23. Linktree
      fetchText(`https://linktr.ee/${enc}`).then((html) =>
        html && html.includes('__NEXT_DATA__') && !html.includes('The page you’re looking for doesn’t exist') && !html.includes("doesn't exist")
          ? { platform: 'Linktree', category: 'social', url: `https://linktr.ee/${handle}` }
          : null,
      ),
      // 24. Gravatar
      fetchJson(`https://gravatar.com/${enc}.json`).then((d) => {
        const entry = d?.entry?.[0];
        return entry ? { platform: 'Gravatar', category: 'social', url: entry.profileUrl || `https://gravatar.com/${handle}`, name: entry.displayName || undefined } : null;
      }),
      // 25. VK (verified profile title)
      fetchText(`https://vk.com/${enc}`).then((html) => {
        if (!html || html.includes('404 Not Found') || html.includes('Page not found') || !html.includes('og:title')) return null;
        const m = html.match(/<meta property="og:title" content="([^"]+)"/i);
        const title = m ? m[1].trim() : undefined;
        if (!title || title.toLowerCase() === 'vk' || title.toLowerCase().includes('вконтакте')) return null;
        return { platform: 'VK', category: 'social', url: `https://vk.com/${handle}`, name: title };
      }),
      // 26. HuggingFace (JSON API)
      fetchJson(`https://huggingface.co/api/users/${enc}/overview`).then((d) =>
        d?.user ? { platform: 'HuggingFace', category: 'dev', url: `https://huggingface.co/${handle}`, name: d.fullname || undefined, avatar: d.avatarUrl || undefined } : null,
      ),
      // 27. Kaggle
      fetchText(`https://www.kaggle.com/${enc}`).then((html) =>
        html && html.includes(`"userName":"${handle}"`) ? { platform: 'Kaggle', category: 'dev', url: `https://www.kaggle.com/${handle}` } : null,
      ),
      // 28. Replit
      fetchText(`https://replit.com/@${enc}`).then((html) =>
        html && html.includes(`"@${handle}"`) && !html.includes('Page not found') ? { platform: 'Replit', category: 'dev', url: `https://replit.com/@${handle}` } : null,
      ),
      // 29. YouTube (@handle)
      fetchText(`https://www.youtube.com/@${enc}`).then((html) => {
        if (!html || !html.includes('canonicalBaseUrl') || html.includes('404 Not Found')) return null;
        const m = html.match(/<meta property="og:title" content="([^"]+)"/i);
        return { platform: 'YouTube', category: 'social', url: `https://www.youtube.com/@${handle}`, name: m ? m[1].trim() : undefined };
      }),
      // 30. TikTok (@handle)
      fetchText(`https://www.tiktok.com/@${enc}`).then((html) =>
        html && html.includes(`"uniqueId":"${handle}"`) ? { platform: 'TikTok', category: 'social', url: `https://www.tiktok.com/@${handle}` } : null,
      ),
      // 31. Twitch
      fetchText(`https://www.twitch.tv/${enc}`).then((html) =>
        html && html.includes(`"login":"${handle.toLowerCase()}"`) ? { platform: 'Twitch', category: 'gaming', url: `https://www.twitch.tv/${handle}` } : null,
      ),
      // 32. SoundCloud
      fetchText(`https://soundcloud.com/${enc}`).then((html) =>
        html && html.includes('soundcloud://users:') ? { platform: 'SoundCloud', category: 'social', url: `https://soundcloud.com/${handle}` } : null,
      ),
      // 33. Patreon
      fetchText(`https://www.patreon.com/${enc}`).then((html) =>
        html && html.includes('creator-page') && !html.includes('Page Not Found') ? { platform: 'Patreon', category: 'social', url: `https://www.patreon.com/${handle}` } : null,
      ),
      // 34. GitHub Gist
      fetchJson(`https://api.github.com/users/${enc}/gists?per_page=1`).then((arr) =>
        Array.isArray(arr) && arr.length > 0 ? { platform: 'GitHub Gist', category: 'dev', url: `https://gist.github.com/${handle}` } : null,
      ),
      // 35. SourceForge
      fetchText(`https://sourceforge.net/u/${enc}/profile/`).then((html) =>
        html && html.includes('user-profile') && !html.includes('Error 404') ? { platform: 'SourceForge', category: 'dev', url: `https://sourceforge.net/u/${handle}/profile/` } : null,
      ),
    ];

    const settled = await Promise.allSettled(probes);
    const found: PlatformHit[] = [];
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) found.push(s.value);
    }

    const names = Array.from(new Set(found.map((f) => f.name).filter((v): v is string => Boolean(v))));
    const avatars = Array.from(new Set(found.map((f) => f.avatar).filter((v): v is string => Boolean(v))));

    const aliasPivots = names.filter(
      (n) => /^[\w.-]{3,32}$/.test(n) && n.toLowerCase() !== handle.toLowerCase(),
    );

    return {
      data: {
        username: handle,
        platforms_checked: probes.length,
        profiles_found: found.length,
        platforms: found.map((f) => f.platform),
        discovered_names: names.slice(0, 8),
        avatar_url: avatars[0],
        urls: found.map((f) => f.url),
        details: found.map((f) => ({
          platform: f.platform,
          category: f.category,
          url: f.url,
          ...(f.name ? { name: f.name } : {}),
          ...(f.bio ? { bio: f.bio.slice(0, 140) } : {}),
        })),
      },
      relatedEntities: [
        ...found.slice(0, 12).map((p) => ({
          kind: EntityKind.URL,
          value: p.url,
          relation: `profile_${p.platform.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          confidence: 0.85,
        })),
        ...aliasPivots.slice(0, 3).map((alias) => ({
          kind: EntityKind.USERNAME,
          value: alias,
          relation: 'alias_name',
          confidence: 0.8,
        })),
      ],
      riskSignals: found.length > 0 ? [{
        type: 'username_socmint_hits',
        severity: found.length >= 5 ? ('LOW' as const) : ('INFO' as const),
        score: Math.min(6, found.length),
        description: `Username "${handle}" matched on ${found.length}/${probes.length} platforms: ${found.map((f) => f.platform).join(', ')}`,
      }] : [],
    };
  }
}
