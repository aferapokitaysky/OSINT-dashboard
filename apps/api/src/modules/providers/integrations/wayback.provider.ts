import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class WaybackProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'wayback',
    displayName: 'Wayback Machine (Web Archive)',
    description: 'Fetch historical snapshots, first/last seen timestamps, and archived URLs via Internet Archive CDX API',
    supports: [EntityKind.DOMAIN, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Public Archive.org CDX API (no API key)',
    homepage: 'https://web.archive.org',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const target = ctx.value.trim();
    const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(target)}&output=json&limit=25&fl=timestamp,original,statuscode,mimetype&collapse=timestamp:6`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': 'OSINT-Whiteboard/1.0' },
    });
    if (!res.ok) throw new Error(`Wayback CDX returned HTTP ${res.status}`);
    const rows = (await res.json()) as string[][];
    const records = rows.slice(1); // skip header row

    if (records.length === 0) {
      return {
        data: {
          target,
          snapshots_found: 0,
          archive_url: `https://web.archive.org/web/*/${target}`,
        },
      };
    }

    const fmtTs = (ts: string) =>
      ts.length >= 8 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : ts;

    const firstSeen = fmtTs(records[0][0]);
    const lastSeen = fmtTs(records[records.length - 1][0]);
    const sampleUrls = Array.from(new Set(records.map((r) => r[1]))).slice(0, 10);

    return {
      data: {
        target,
        snapshots_sampled: records.length,
        first_seen: firstSeen,
        last_seen: lastSeen,
        latest_snapshot_url: `https://web.archive.org/web/${records[records.length - 1][0]}/${records[records.length - 1][1]}`,
        archive_calendar: `https://web.archive.org/web/*/${target}`,
        sample_urls: sampleUrls,
      },
      riskSignals: [{
        type: 'wayback_history',
        severity: 'INFO' as const,
        score: 1,
        description: `Archived on Wayback Machine (${firstSeen} → ${lastSeen}, ${records.length} sampled snapshots)`,
      }],
    };
  }
}
