export type Tab = 'users' | 'appearance' | 'config' | 'sku' | 'integrations' | 'activity' | 'backups';

export interface FlipkartLog { id: string; action: string; details: unknown; createdAt: string }
export interface UserRow { id: string; name: string; email: string; isActive: boolean; lastLoginAt: string | null; createdAt: string; role: { code: string; name: string } }
export interface CompanyInfo { name: string; address: string; gstin: string; phone: string; email: string; instagramUrl?: string; facebookUrl?: string; youtubeUrl?: string; whatsappPhone?: string; whatsappMessage?: string }
export interface GoogleDriveStatus { configured: boolean; missing: string[]; connected: boolean; viaEnvToken: boolean; accountName: string | null; accountEmail: string | null; connectedAt: string | null; folder: string; redirectUri: string }
export interface LastUpload { fileName: string; webUrl: string | null; at: string }
export interface BackupNotice { kind: 'success' | 'error'; text: string }
export interface IntegrationRow { id: string; key: string; name: string; provider: string; isEnabled: boolean; canEnable: boolean; statusNote: string; adapterRegistered: boolean; liveSyncConfigured?: boolean; lastSyncAt?: string | null; lastSyncSummary?: string | null }
export interface LogRow { id: string; createdAt: string; user: { name: string; email: string } | null; action: string; entityType: string; entityId: string | null; details: unknown }
export interface InitialData {
  users: UserRow[]; skuRules: import('@/lib/sku').SkuSettings; companyInfo: CompanyInfo; categories: { id: string; name: string; code: string }[]; colours: { id: string; name: string; code: string }[];
  integrations: IntegrationRow[]; website: { webhookPath: string; secretConfigured: boolean }; logs: LogRow[]; availableAdapters: string[];
  backups: string[]; backupLocations?: Record<string, { local: boolean; r2?: boolean; s3: boolean; googleDrive: boolean }>; flipkartRecent: FlipkartLog[]; syncStatus?: { key: string; name: string; channelCode: string; provider: string; configured: boolean; enabled: boolean; lastSyncAt: string | null; lastSyncSummary: string | null }[];
}
