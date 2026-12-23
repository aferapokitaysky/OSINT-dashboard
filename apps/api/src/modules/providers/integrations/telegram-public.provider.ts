import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

export class TelegramPublicProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'telegram-public',
    displayName: 'Telegram Public Channel / User Parser',
    description: 'Inspect public Telegram channels & profiles (t.me/s/): title, bio, subscribers, avatar, mentioned @channels, domains, and crypto wallets',
    supports: [EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Public t.me/s/ web preview (no API key)',
    homepage: 'https://t.me',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const handle = ctx.value.trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\/(s\/)?/i, '').split('/')[0];
    const ua = { 'User-Agent': 'Mozilla/5.0 (compatible; 0xDash-OSINT/1.0)' };

    const [previewRes, channelRes] = await Promise.all([
      fetch(`https://t.me/${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8_000), headers: ua }).catch(() => null),
      fetch(`https://t.me/s/${encodeURIComponent(handle)}`, { signal: AbortSignal.timeout(8_000), headers: ua }).catch(() => null),
    ]);

    const previewHtml = previewRes?.ok ? (await previewRes.text()).slice(0, 40_000) : '';
    const channelHtml = channelRes?.ok ? (await channelRes.text()).slice(0, 140_000) : '';

    if (!previewHtml.includes('tgme_page_title') && !channelHtml.includes('tgme_channel_info_header_title')) {
      return { data: { handle, found: false, note: 'Public Telegram profile/channel not found' } };
    }

    const titleMatch =
      previewHtml.match(/<div class="tgme_page_title"[^>]*><span[^>]*>([^<]+)<\/span>/i) ||
      channelHtml.match(/<div class="tgme_channel_info_header_title"[^>]*><span[^>]*>([^<]+)<\/span>/i);
    const descMatch = previewHtml.match(/<div class="tgme_page_description"[^>]*>([\s\S]*?)<\/div>/i);
    const extraMatch = previewHtml.match(/<div class="tgme_page_extra"[^>]*>([^<]+)<\/div>/i);
    const avatarMatch = previewHtml.match(/<img class="tgme_page_photo_image"[^>]+src="([^"]+)"/i);

    const title = titleMatch ? titleMatch[1].trim() : handle;
    const description = descMatch ? descMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) : undefined;
    const membersOrStatus = extraMatch ? extraMatch[1].trim() : undefined;
    const avatarUrl = avatarMatch ? avatarMatch[1] : undefined;

    // Extract mentions, external links, and crypto wallets from public channel posts
    const corpus = `${description || ''}\n${channelHtml}`;
    const mentions = Array.from(
      new Set(
        (corpus.match(/@([a-zA-Z0-9_]{4,32})\b/g) ?? [])
          .map((m) => m.slice(1).toLowerCase())
          .filter((m) => m !== handle.toLowerCase()),
      ),
    ).slice(0, 10);

    const externalUrls = Array.from(
      new Set(
        (corpus.match(/https?:\/\/(?!(?:t\.me|telegram\.org|cdn\d*\.telesco\.pe|telegram\.me))[^\s"'<>)]+/gi) ?? []),
      ),
    ).slice(0, 10);

    const wallets = Array.from(
      new Set([
        ...(corpus.match(/\b(?:bc1[a-zA-HJ-NP-Z0-9]{25,62}|0x[a-fA-F0-9]{40}|T[1-9A-HJ-NP-Za-km-z]{33})\b/g) ?? []),
      ]),
    ).slice(0, 6);

    const relatedEntities: NonNullable<ProviderRunResult<any>['relatedEntities']> = [
      ...mentions.slice(0, 5).map((m) => ({ kind: EntityKind.USERNAME, value: m, relation: 'tg_mentions', confidence: 0.85 })),
      ...wallets.slice(0, 4).map((w) => ({ kind: EntityKind.CRYPTO_WALLET, value: w, relation: 'tg_posted_wallet', confidence: 0.9 })),
      ...externalUrls.slice(0, 4).map((u) => ({ kind: EntityKind.URL, value: u, relation: 'tg_linked_url', confidence: 0.85 })),
    ];

    return {
      data: {
        handle: `@${handle}`,
        url: `https://t.me/${handle}`,
        title,
        members_or_status: membersOrStatus,
        description,
        avatar_url: avatarUrl,
        mentioned_handles: mentions.map((m) => `@${m}`),
        posted_wallets: wallets,
        external_urls: externalUrls,
      },
      relatedEntities,
      riskSignals: wallets.length > 0 ? [{
        type: 'telegram_crypto_posted',
        severity: 'INFO' as const,
        score: 2,
        description: `Public Telegram @${handle} posted ${wallets.length} crypto wallet(s)`,
      }] : [],
    };
  }
}
