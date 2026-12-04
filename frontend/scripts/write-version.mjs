import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const version = (process.env.APP_VERSION || 'dev').trim();
const commit = (process.env.APP_COMMIT || 'local').trim();
const builtAtUtc = (process.env.APP_BUILT_AT || new Date().toISOString()).trim();

const targetPath = resolve(process.cwd(), 'src/app/core/version.ts');
const content = `export interface AppBuildInfo {
  version: string;
  commit: string;
  builtAtUtc: string;
  dbSchemaVersion: number;
}

/**
 * Metadatos de build generados automáticamente en build Docker / CI.
 */
export const APP_BUILD_INFO: AppBuildInfo = {
  version: ${JSON.stringify(version)},
  commit: ${JSON.stringify(commit)},
  builtAtUtc: ${JSON.stringify(builtAtUtc)},
  dbSchemaVersion: 4,
};

export function formatBuildLabel(info: Pick<AppBuildInfo, 'version' | 'commit'>): string {
  const version = (info.version || 'dev').trim();
  const commit = (info.commit || '').trim();
  if (!commit || version === \`sha-\${commit}\` || version.includes(commit)) {
    return version;
  }
  return \`\${version} (\${commit})\`;
}
`;

writeFileSync(targetPath, content, 'utf8');
console.log(`[write-version] version=${version} commit=${commit} builtAtUtc=${builtAtUtc}`);
