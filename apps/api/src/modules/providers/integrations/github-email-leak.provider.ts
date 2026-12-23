import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class GithubEmailLeakProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'github-email-leak',
    displayName: 'GitHub Commit Email Finder',
    description: 'Inspect public GitHub profile & recent PushEvent commits to recover public author email addresses and repos',
    supports: [EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Public GitHub REST API (no API key)',
    homepage: 'https://github.com',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const username = ctx.value.trim().replace(/^@/, '');
    const headers = { 'User-Agent': 'OSINT-Whiteboard/1.0', Accept: 'application/vnd.github+json' };

    const [userRes, eventsRes, reposRes] = await Promise.all([
      fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, {
        signal: AbortSignal.timeout(9_000),
        headers,
      }),
      fetch(`https://api.github.com/users/${encodeURIComponent(username)}/events/public?per_page=30`, {
        signal: AbortSignal.timeout(9_000),
        headers,
      }),
      fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=3`, {
        signal: AbortSignal.timeout(9_000),
        headers,
      }).catch(() => null),
    ]);

    if (userRes.status === 404) {
      return { data: { username, found: false, note: 'GitHub user not found' } };
    }
    if (!userRes.ok) throw new Error(`GitHub API returned HTTP ${userRes.status}`);

    const profile = (await userRes.json()) as any;
    const events = eventsRes.ok ? ((await eventsRes.json()) as any[]) : [];
    const topRepos = reposRes?.ok ? ((await reposRes.json()) as any[]) : [];

    const emails = new Set<string>();
    const names = new Set<string>();
    const repos = new Set<string>();

    if (profile.email && typeof profile.email === 'string') emails.add(profile.email.toLowerCase());
    if (profile.name) names.add(profile.name);

    for (const ev of Array.isArray(events) ? events : []) {
      if (ev.repo?.name) repos.add(ev.repo.name);
      if (ev.type === 'PushEvent' && Array.isArray(ev.payload?.commits)) {
        for (const c of ev.payload.commits) {
          const em = String(c.author?.email || '').trim().toLowerCase();
          if (em && em.includes('@') && !em.endsWith('@users.noreply.github.com')) {
            emails.add(em);
          }
          if (c.author?.name) names.add(String(c.author.name));
        }
      }
    }

    // Also inspect latest commits of top 3 updated public repos (recovers emails missed by PushEvent)
    if (Array.isArray(topRepos) && topRepos.length > 0) {
      await Promise.allSettled(
        topRepos.slice(0, 3).map(async (repo: any) => {
          if (!repo?.full_name) return;
          repos.add(repo.full_name);
          const cRes = await fetch(
            `https://api.github.com/repos/${repo.full_name}/commits?per_page=5`,
            { signal: AbortSignal.timeout(6_000), headers },
          );
          if (!cRes.ok) return;
          const commits = (await cRes.json()) as any[];
          for (const item of Array.isArray(commits) ? commits : []) {
            const em = String(item.commit?.author?.email || '').trim().toLowerCase();
            if (em && em.includes('@') && !em.endsWith('@users.noreply.github.com')) {
              emails.add(em);
            }
            if (item.commit?.author?.name) names.add(String(item.commit.author.name));
          }
        }),
      );
    }

    const foundEmails = Array.from(emails);
    return {
      data: {
        username,
        profile_url: profile.html_url,
        name: profile.name || undefined,
        company: profile.company || undefined,
        location: profile.location || undefined,
        blog: profile.blog || undefined,
        public_repos: profile.public_repos ?? 0,
        followers: profile.followers ?? 0,
        commit_emails_found: foundEmails,
        commit_author_names: Array.from(names).slice(0, 6),
        recent_repos: Array.from(repos).slice(0, 8),
      },
      relatedEntities: foundEmails.slice(0, 5).map((email) => ({
        kind: EntityKind.EMAIL,
        value: email,
        relation: 'github_commit_email',
        confidence: 0.9,
      })),
      riskSignals: foundEmails.length > 0 ? [{
        type: 'github_commit_email_exposed',
        severity: 'LOW' as const,
        score: 2,
        description: `Recovered ${foundEmails.length} public email(s) from GitHub commits: ${foundEmails.join(', ')}`,
      }] : [],
    };
  }
}
