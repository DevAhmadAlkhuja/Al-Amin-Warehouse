export const backupChannels = {
  create: 'backups:create',
  restore: 'backups:restore',
} as const;

export interface BackupApi {
  create(): Promise<boolean>;
  restore(): Promise<boolean>;
}
