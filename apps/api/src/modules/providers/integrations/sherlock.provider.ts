import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BaseProvider, ProviderMetadata, ProviderRunContext, ProviderRunResult } from '@osint/plugin-sdk';
import { EntityKind } from '@osint/types';

const execute = promisify(execFile);

export function parseSherlockResults(output: string): Array<{ site: string; url: string }> {
  const hits: Array<{ site: string; url: string }> = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\[\+\]\s+([^:]+):\s+(https?:\/\/\S+)\s*$/);
    if (match?.[1] && match[2]) hits.push({ site: match[1].trim(), url: match[2] });
  }
  return hits;
}

export class SherlockProvider extends BaseProvider {
  readonly meta: ProviderMetadata = {
    name: 'sherlock',
    displayName: 'Sherlock',
    description: 'Поиск публичных профилей через установленный Sherlock',
    supports: [EntityKind.USERNAME],
    requiresApiKey: false,
    freeTier: 'Локальная установка',
    homepage: 'https://github.com/sherlock-project/sherlock',
  };

  constructor(private readonly executable?: string) { super(); }

  isEnabled(): boolean { return Boolean(this.executable); }

  protected async query(ctx: ProviderRunContext): Promise<ProviderRunResult<unknown>> {
    const handle = ctx.value.trim().replace(/^@/, '');
    if (!this.executable || !/^[a-zA-Z0-9_.-]{1,64}$/.test(handle) || handle.startsWith('-')) {
      return { data: null };
    }
    const { stdout } = await execute(this.executable, [
      handle, '--print-found', '--no-color', '--local', '--timeout', '5',
    ], { timeout: 120_000, maxBuffer: 2_000_000 });
    const profiles = parseSherlockResults(stdout);
    if (!profiles.length) return { data: null };
    return {
      data: { profiles },
      relatedEntities: profiles.map(({ url }) => ({
        kind: EntityKind.URL, value: url, relation: 'possible_profile', confidence: 0.7,
      })),
    };
  }
}
