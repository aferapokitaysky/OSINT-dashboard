import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BaseProvider, ProviderMetadata, ProviderRunContext, ProviderRunResult } from '@osint/plugin-sdk';
import { EntityKind, registerSchema } from '@osint/types';

const execute = promisify(execFile);

export function parseHoleheResults(output: string): string[] {
  const sites = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = line.trim().match(/^\[\+\]\s+([a-z0-9.-]+)(?:\s|$)/i);
    if (match?.[1]?.includes('.')) sites.add(match[1]);
  }
  return [...sites];
}

export class HoleheProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'holehe', displayName: 'Holehe',
    description: 'Проверка публичных признаков регистрации через локальный Holehe',
    supports: [EntityKind.EMAIL], requiresApiKey: false, freeTier: 'Локальная установка',
    homepage: 'https://github.com/megadose/holehe',
  };

  constructor(private readonly executable?: string) { super(); }

  isEnabled(): boolean { return Boolean(this.executable); }

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<unknown>> {
    const email = ctx.value.trim();
    if (!this.executable || !registerSchema.shape.email.safeParse(email).success || email.startsWith('-')) {
      return { data: null };
    }
    const { stdout } = await execute(this.executable, [email, '--only-used', '--no-color'], {
      timeout: 60_000, maxBuffer: 1_000_000,
    });
    const sites = parseHoleheResults(stdout);
    return sites.length ? { data: { sites } } : { data: null };
  }
}
