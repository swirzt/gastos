export interface AppBuildInfo {
  version: string;
  commit: string;
  builtAtUtc: string;
  dbSchemaVersion: number;
}

/**
 * Metadatos de build de la PWA.
 * En builds Docker / GitHub Actions se sobrescribe automáticamente vía `scripts/write-version.mjs`.
 */
export const APP_BUILD_INFO: AppBuildInfo = {
  version: 'dev',
  commit: 'local',
  builtAtUtc: '',
  dbSchemaVersion: 4,
};

export function formatBuildLabel(info: Pick<AppBuildInfo, 'version' | 'commit'>): string {
  const version = (info.version || 'dev').trim();
  const commit = (info.commit || '').trim();
  if (!commit || version === `sha-${commit}` || version.includes(commit)) {
    return version;
  }
  return `${version} (${commit})`;
}
