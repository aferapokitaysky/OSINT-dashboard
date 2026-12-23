import {
  BaseProvider,
  ProviderMetadata,
  ProviderRunContext,
  ProviderRunResult,
} from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

const COUNTRY_CODES: Record<string, { country: string; iso: string; region: string }> = {
  '1': { country: 'United States / Canada', iso: 'US/CA', region: 'North America' },
  '7': { country: 'Russia / Kazakhstan', iso: 'RU/KZ', region: 'Eurasia' },
  '20': { country: 'Egypt', iso: 'EG', region: 'Africa' },
  '30': { country: 'Greece', iso: 'GR', region: 'Europe' },
  '31': { country: 'Netherlands', iso: 'NL', region: 'Europe' },
  '32': { country: 'Belgium', iso: 'BE', region: 'Europe' },
  '33': { country: 'France', iso: 'FR', region: 'Europe' },
  '34': { country: 'Spain', iso: 'ES', region: 'Europe' },
  '39': { country: 'Italy', iso: 'IT', region: 'Europe' },
  '40': { country: 'Romania', iso: 'RO', region: 'Europe' },
  '41': { country: 'Switzerland', iso: 'CH', region: 'Europe' },
  '43': { country: 'Austria', iso: 'AT', region: 'Europe' },
  '44': { country: 'United Kingdom', iso: 'GB', region: 'Europe' },
  '45': { country: 'Denmark', iso: 'DK', region: 'Europe' },
  '46': { country: 'Sweden', iso: 'SE', region: 'Europe' },
  '47': { country: 'Norway', iso: 'NO', region: 'Europe' },
  '48': { country: 'Poland', iso: 'PL', region: 'Europe' },
  '49': { country: 'Germany', iso: 'DE', region: 'Europe' },
  '55': { country: 'Brazil', iso: 'BR', region: 'South America' },
  '61': { country: 'Australia', iso: 'AU', region: 'Oceania' },
  '65': { country: 'Singapore', iso: 'SG', region: 'Asia' },
  '81': { country: 'Japan', iso: 'JP', region: 'Asia' },
  '82': { country: 'South Korea', iso: 'KR', region: 'Asia' },
  '86': { country: 'China', iso: 'CN', region: 'Asia' },
  '90': { country: 'Turkey', iso: 'TR', region: 'Eurasia' },
  '91': { country: 'India', iso: 'IN', region: 'Asia' },
  '357': { country: 'Cyprus', iso: 'CY', region: 'Europe' },
  '371': { country: 'Latvia', iso: 'LV', region: 'Europe' },
  '372': { country: 'Estonia', iso: 'EE', region: 'Europe' },
  '375': { country: 'Belarus', iso: 'BY', region: 'Europe' },
  '380': { country: 'Ukraine', iso: 'UA', region: 'Europe' },
  '420': { country: 'Czech Republic', iso: 'CZ', region: 'Europe' },
  '971': { country: 'United Arab Emirates', iso: 'AE', region: 'Middle East' },
  '972': { country: 'Israel', iso: 'IL', region: 'Middle East' },
  '995': { country: 'Georgia', iso: 'GE', region: 'Caucasus' },
};

export class PhoneIntelProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'phone-intel',
    displayName: 'Phone Number OSINT & Normalization',
    description: 'Normalize E.164 format, identify country/region prefix, validate length, and generate direct messenger lookup links',
    supports: [EntityKind.PHONE],
    requiresApiKey: false,
    freeTier: 'Built-in offline telecom prefix intelligence (no API key)',
    homepage: 'https://www.itu.int/rec/T-REC-E.164',
  };

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<any>> {
    const raw = ctx.value.trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return {
        data: {
          input: raw,
          valid_e164_length: false,
          note: 'Phone number should contain 7 to 15 digits (ITU E.164)',
        },
      };
    }

    const e164 = `+${digits}`;
    let matchedPrefix = '';
    let meta: { country: string; iso: string; region: string } | undefined;
    for (const len of [3, 2, 1]) {
      const pref = digits.slice(0, len);
      if (COUNTRY_CODES[pref]) {
        matchedPrefix = `+${pref}`;
        meta = COUNTRY_CODES[pref];
        break;
      }
    }

    return {
      data: {
        input: raw,
        e164,
        digits_count: digits.length,
        valid_e164_length: true,
        dial_code: matchedPrefix || 'unknown',
        country: meta?.country || 'Unknown',
        iso_code: meta?.iso || 'N/A',
        region: meta?.region || 'Unknown',
        telegram_link: `https://t.me/+${digits}`,
        whatsapp_link: `https://wa.me/${digits}`,
        viber_link: `viber://chat?number=%2B${digits}`,
      },
      riskSignals: [{
        type: 'phone_intel',
        severity: 'INFO' as const,
        score: 1,
        description: `Normalized ${e164} (${meta ? `${meta.country} [${meta.iso}]` : 'unknown country prefix'})`,
      }],
    };
  }
}
