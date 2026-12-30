import type { ClashConfig, ClashCoreType, ClashProxy } from './clash-config'

export interface APIResponseBase {
  success: boolean
  message?: string
  error?: string
}

export interface FileInfo {
  name: string
  path: string
  size: number
  modified: string
  coreType?: ClashCoreType
}

export interface UploadedFileInfo {
  name: string
  path: string
  size: number
  coreType?: ClashCoreType
}

export interface FileListResponse extends APIResponseBase {
  files: FileInfo[]
}

export interface FileReadResponse extends APIResponseBase {
  filename: string
  content: string
  config: ClashConfig | null
  format?: 'yaml' | 'json' | 'dae'
  coreType?: ClashCoreType
}

export interface FileUploadResponse extends APIResponseBase {
  file: UploadedFileInfo
}

export interface ConfigParseResponse extends APIResponseBase {
  config: ClashConfig
}

export interface ValidationError {
  type?: string
  index?: number
  field?: string
  message?: string
  msg?: string
}

export interface ValidationResult {
  success: boolean
  valid: boolean
  coreType?: ClashCoreType
  errors: ValidationError[] | string[]
  warnings: ValidationError[] | string[]
  errorDetails?: ValidationError[]
  warningDetails?: ValidationError[]
}

export interface TemplateItem {
  id: string
  name: string
  coreType: ClashCoreType
  ext: string
  relativePath: string
  tags: string[]
  description: string
  size: number
}

export interface TemplateReadResponse extends APIResponseBase {
  template: TemplateItem
  content: string
}

export interface TemplateRenderRequest {
  templateId: string
  subscriptionUrl?: string
  shareLinks?: string
  fetchRemoteNodes?: boolean
  useHostedRules?: boolean
  hostedRulesBaseUrl?: string
  saveAsFilename?: string
}

export interface TemplateRenderResponse extends APIResponseBase {
  template: TemplateItem
  content: string
  config: ClashConfig | null
  injectedNodesCount: number
  warnings: Array<string | { line?: number; error?: string }>
  savedFile?: {
    filename: string
    coreType: ClashCoreType
  } | null
}

export interface SmartToolkitFile {
  name: string
  relativePath: string
  language: string
  description: string
  size?: number
  content?: string
}

export interface SubscriptionUserInfo {
  upload?: number
  download?: number
  total?: number
  expire?: number
  [key: string]: unknown
}

export interface RemoteSubFetchResponse extends APIResponseBase {
  format: string
  proxies: ClashProxy[]
  singboxOutbounds?: Record<string, unknown>[]
  shareLinksCount: number
  errors: Array<string | { line?: number; error?: string }>
  userInfo?: SubscriptionUserInfo | null
  byteLength: number
}

export interface RulesetItem {
  name: string
  format: string
  size: number
  modified: string
  ruleCount: number
}

export interface RulesetReadResponse extends APIResponseBase {
  filename: string
  content: string
  ruleCount: number
}

export interface SubTokenInfoResponse extends APIResponseBase {
  token: string
  lockedByEnv: boolean
}

export interface MihomoControllerSettings {
  controllerUrl: string
  hasSecret: boolean
  mihomoConfigDir: string
  reloadMode: 'path' | 'payload'
  autoReload: boolean
}

export interface MihomoSettingsPayload {
  controllerUrl?: string
  secret?: string
  clearSecret?: boolean
  mihomoConfigDir?: string
  reloadMode?: 'path' | 'payload'
  autoReload?: boolean
}

export interface MihomoConnectionTestResponse extends APIResponseBase {
  connected: boolean
  controllerUrl: string
  version: string
  meta: boolean
}

export interface MihomoReloadResponse extends APIResponseBase {
  reloaded: boolean
  mode: 'path' | 'payload'
  filename: string | null
  targetPath: string | null
  controllerUrl: string
}

export type StorageDriverType = 'file' | 'mysql' | 'postgres'

export interface StorageStatusInfo {
  driver: StorageDriverType
  connected: boolean
  version?: string
  mirrorLocalFiles: boolean
  dbHost?: string
  dbDatabase?: string
  mysqlHost?: string
  mysqlDatabase?: string
  error?: string
  stats: {
    configsCount: number
    rulesetsCount: number
    backupsCount: number
  }
}

export interface StorageEndpointSpec {
  useActive: boolean
  driver?: StorageDriverType
  url?: string
  host?: string
  port?: number
  database?: string
  user?: string
  password?: string
  ssl?: boolean
  sslRejectUnauthorized?: boolean
}

export interface StorageConnectionTestResult extends APIResponseBase {
  connected: boolean
  driver: StorageDriverType
  version: string
  host: string
  database: string
  schemaReady: boolean
  stats: {
    configsCount: number
    rulesetsCount: number
    backupsCount: number
    settingsCount?: number
  }
}

export interface StorageMigratePayload {
  source: StorageEndpointSpec
  target: StorageEndpointSpec
  options?: {
    mode?: 'merge' | 'overwrite'
    includeBackups?: boolean
    includeSettings?: boolean
  }
}

export interface StorageMigrateResult extends APIResponseBase {
  sourceDriver: StorageDriverType
  targetDriver: StorageDriverType
  mode: 'merge' | 'overwrite'
  migratedConfigs: number
  migratedRulesets: number
  migratedBackups: number
  migratedSettings: number
}

export interface WorkspaceSnapshotBundle {
  app: string
  version: number
  exportedAt: string
  sourceDriver: StorageDriverType
  configs: Array<{ name: string; coreType: ClashCoreType; content: string }>
  rulesets: Array<{ name: string; format: string; content: string }>
  settings?: Record<string, unknown>
}

export interface WebdavPublicSettings {
  url: string
  username: string
  hasPassword: boolean
  remoteDir: string
  autoBackup: boolean
  intervalHours: number
  maxKeep: number
  lastBackupAt: string | null
  lastBackupFile: string | null
  lastBackupStatus: string | null
  lastBackupError: string | null
}

export interface WebdavSettingsPayload {
  url?: string
  username?: string
  password?: string
  clearPassword?: boolean
  remoteDir?: string
  autoBackup?: boolean
  intervalHours?: number
  maxKeep?: number
}

export interface WebdavSnapshotItem {
  name: string
  size: number
  modified: string | null
}
