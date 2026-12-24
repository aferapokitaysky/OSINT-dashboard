import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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

async function assertPublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Only HTTP(S) allowed');
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Internal host blocked');
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private IP blocked');
    return parsed;
  }
  if (!host.includes('.')) throw new Error('Single-label host blocked');
  const recs = await lookup(host, { all: true });
  if (!recs.length) throw new Error('DNS lookup failed');
  for (const r of recs) {
    if (isPrivateIp(r.address)) throw new Error('Resolves to private IP');
  }
  return parsed;
}

export class WebTechTrackersProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'web-tech-trackers',
    displayName: 'Скриншот + Tech Stack & Трекеры (GA/YM/AdSense)',
    description: 'Capture live site screenshot, fingerprint CMS/frameworks/CDN, and extract Google Analytics, GTM, Yandex Metrika, AdSense & FB Pixel IDs',
    supports: [EntityKind.DOMAIN, EntityKind.URL],
    requiresApiKey: false,
    freeTier: 'Direct HTML inspection + public Microlink screenshot (no API key)',
    homepage: 'https://microlink.io',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const initialUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let currentUrl = (await assertPublicUrl(initialUrl)).toString();

    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      res = await fetch(currentUrl, {
        redirect: 'manual',
        signal: AbortSignal.timeout(9_000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OSINT-Whiteboard/1.0)' },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        currentUrl = (await assertPublicUrl(new URL(loc, currentUrl).toString())).toString();
        continue;
      }
      break;
    }
    if (!res) throw new Error('Failed to fetch target page');

    const html = (await res.text()).slice(0, 120_000);
    const headersText = [
      res.headers.get('server') || '',
      res.headers.get('x-powered-by') || '',
      res.headers.get('cf-ray') ? 'cloudflare' : '',
      res.headers.get('x-vercel-id') ? 'vercel' : '',
    ].join(' ').toLowerCase();

    // Tech stack heuristics
    const tech = new Set<string>();
    const addIf = (cond: boolean, name: string) => { if (cond) tech.add(name); };
    addIf(headersText.includes('cloudflare') || Boolean(res.headers.get('cf-ray')), 'Cloudflare');
    addIf(headersText.includes('nginx'), 'Nginx');
    addIf(headersText.includes('apache'), 'Apache');
    addIf(headersText.includes('vercel'), 'Vercel');
    addIf(headersText.includes('php'), 'PHP');
    addIf(headersText.includes('express'), 'Express');
    addIf(/\/_next\/static|__NEXT_DATA__/i.test(html), 'Next.js');
    addIf(/__NUXT__|\/_nuxt\//i.test(html), 'Nuxt.js');
    addIf(/wp-content|wp-includes/i.test(html), 'WordPress');
    addIf(/bitrix\/js|bitrix\/templates/i.test(html), '1C-Bitrix');
    addIf(/tildacdn\.com|tilda-blocks/i.test(html), 'Tilda');
    addIf(/cdn\.shopify\.com/i.test(html), 'Shopify');
    addIf(/react-root|data-reactroot/i.test(html), 'React');
    addIf(/jquery(\.min)?\.js/i.test(html), 'jQuery');
    addIf(/bootstrap(\.min)?\.css/i.test(html), 'Bootstrap');
    addIf(/tailwindcss|tw-/i.test(html), 'Tailwind CSS');
    addIf(/gtag\(|googletagmanager\.com/i.test(html), 'Google Analytics / GTM');
    addIf(/mc\.yandex\.ru\/metrika/i.test(html), 'Yandex Metrika');

    // Reverse Analytics / AdSense / Tracker IDs
    const gaIds = Array.from(new Set([...(html.match(/\bUA-\d{4,10}-\d{1,4}\b/g) ?? []), ...(html.match(/\bG-[A-Z0-9]{6,12}\b/g) ?? [])]));
    const gtmIds = Array.from(new Set(html.match(/\bGTM-[A-Z0-9]{5,10}\b/g) ?? []));
    const ymIds = Array.from(new Set(Array.from(html.matchAll(/ym\(\s*(\d{5,10})\s*,/g)).map((m) => `YM-${m[1]}`)));
    const adsenseIds = Array.from(new Set(html.match(/\bca-pub-\d{10,20}\b/g) ?? []));
    const fbPixels = Array.from(new Set(Array.from(html.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/g)).map((m) => `FB-${m[1]}`)));

    const allTrackers = [...gaIds, ...gtmIds, ...ymIds, ...adsenseIds, ...fbPixels];

    // Public Microlink screenshot (best-effort, no API key)
    let screenshotUrl: string | undefined;
    try {
      const mlRes = await fetch(
        `https://api.microlink.io/?url=${encodeURIComponent(currentUrl)}&screenshot=true&meta=false`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (mlRes.ok) {
        const ml = (await mlRes.json()) as any;
        if (ml.data?.screenshot?.url) screenshotUrl = ml.data.screenshot.url;
      }
    } catch {
      // Optional screenshot
    }

    return {
      data: {
        final_url: currentUrl,
        status_code: res.status,
        screenshot_url: screenshotUrl,
        technologies: Array.from(tech),
        google_analytics_ids: gaIds,
        gtm_ids: gtmIds,
        yandex_metrika_ids: ymIds,
        adsense_ids: adsenseIds,
        facebook_pixels: fbPixels,
      },
      relatedEntities: allTrackers.slice(0, 6).map((trackerId) => ({
        kind: EntityKind.USERNAME,
        value: trackerId,
        relation: 'shares_tracker',
        confidence: 0.95,
      })),
      riskSignals: allTrackers.length > 0 ? [{
        type: 'analytics_trackers_found',
        severity: 'INFO' as const,
        score: 1,
        description: `Found ${allTrackers.length} tracker ID(s) for reverse-analytics pivot: ${allTrackers.slice(0, 4).join(', ')}`,
      }] : [],
    };
  }
}
