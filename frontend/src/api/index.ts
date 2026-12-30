import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type AxiosResponse
} from 'axios'
import type { ClashConfig, ClashCoreType, ClashProxy } from '@/types/clash-config'
import type {
  APIResponseBase,
  ConfigParseResponse,
  FileListResponse,
  FileReadResponse,
  FileUploadResponse,
  MihomoConnectionTestResponse,
  MihomoControllerSettings,
  MihomoReloadResponse,
  MihomoSettingsPayload,
  RemoteSubFetchResponse,
  RulesetItem,
  RulesetReadResponse,
  SmartToolkitFile,
  StorageConnectionTestResult,
  StorageEndpointSpec,
  StorageMigratePayload,
  StorageMigrateResult,
  StorageStatusInfo,
  SubTokenInfoResponse,
  TemplateItem,
  TemplateReadResponse,
  TemplateRenderRequest,
  TemplateRenderResponse,
  ValidationResult,
  WebdavPublicSettings,
  WebdavSettingsPayload,
  WebdavSnapshotItem,
  WorkspaceSnapshotBundle
} from '@/types/api'

const api: AxiosInstance = axios.create({
  baseURL: '/api',
  timeout: 30000
})

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    console.error('API Error:', error)
    return Promise.reject(error)
  }
)

const request = <T>(config: AxiosRequestConfig): Promise<T> =>
  api.request<T>(config).then((response: AxiosResponse<T>) => response.data)

export const fileAPI = {
  list: (): Promise<FileListResponse> =>
    request<FileListResponse>({ method: 'GET', url: '/files/list' }),
  read: (filename: string): Promise<FileReadResponse> =>
    request<FileReadResponse>({ method: 'GET', url: `/files/read/${encodeURIComponent(filename)}` }),
  save: (filename: string, config: ClashConfig): Promise<APIResponseBase> =>
    request<APIResponseBase>({
      method: 'POST',
      url: '/files/save',
      data: { filename, config }
    }),
  saveRaw: (filename: string, content: string): Promise<APIResponseBase & { filename: string; coreType: ClashCoreType }> =>
    request({
      method: 'POST',
      url: '/files/save-raw',
      data: { filename, content }
    }),
  upload: (file: File, options: AxiosRequestConfig = {}): Promise<FileUploadResponse> => {
    const formData = new FormData()
    formData.append('file', file)
    return request<FileUploadResponse>({
      ...options,
      method: 'POST',
      url: '/files/upload',
      data: formData,
      headers: { 'Content-Type': 'multipart/form-data', ...(options.headers || {}) }
    })
  },
  delete: (filename: string): Promise<APIResponseBase> =>
    request<APIResponseBase>({ method: 'DELETE', url: `/files/${encodeURIComponent(filename)}` })
}

export const configAPI = {
  parse: (content: string): Promise<ConfigParseResponse> =>
    request<ConfigParseResponse>({ method: 'POST', url: '/config/parse', data: { content } }),
  validate: (config: ClashConfig): Promise<ValidationResult> =>
    request<ValidationResult>({ method: 'POST', url: '/config/validate', data: { config } }),
  validateRaw: (content: string, coreType: ClashCoreType = 'mihomo'): Promise<ValidationResult> =>
    request<ValidationResult>({
      method: 'POST',
      url: '/config/validate-raw',
      data: { content, coreType }
    })
}

export const studioAPI = {
  listTemplates: (): Promise<APIResponseBase & { templates: TemplateItem[] }> =>
    request({ method: 'GET', url: '/studio/templates' }),
  readTemplate: (templateId: string): Promise<TemplateReadResponse> =>
    request({ method: 'GET', url: `/studio/templates/${encodeURIComponent(templateId)}` }),
  renderTemplate: (payload: TemplateRenderRequest): Promise<TemplateRenderResponse> =>
    request({ method: 'POST', url: '/studio/templates/render', data: payload }),
  listSmartToolkit: (): Promise<APIResponseBase & { files: SmartToolkitFile[] }> =>
    request({ method: 'GET', url: '/studio/smart-toolkit' }),
  readSmartToolkitFile: (name: string): Promise<APIResponseBase & SmartToolkitFile> =>
    request({ method: 'GET', url: `/studio/smart-toolkit/${encodeURIComponent(name)}` }),
  fetchRemoteSub: (
    url: string,
    options: { userAgent?: string; targetCore?: 'mihomo' | 'singbox' } = {}
  ): Promise<RemoteSubFetchResponse> =>
    request({
      method: 'POST',
      url: '/studio/converter/fetch-sub',
      data: { url, ...options }
    }),
  parsePayload: (
    text: string,
    targetCore: 'mihomo' | 'singbox' = 'mihomo'
  ): Promise<APIResponseBase & { format: string; proxies: ClashProxy[]; errors: unknown[] }> =>
    request({
      method: 'POST',
      url: '/studio/converter/parse-payload',
      data: { text, targetCore }
    }),
  listRulesets: (): Promise<APIResponseBase & { rulesets: RulesetItem[] }> =>
    request({ method: 'GET', url: '/studio/rulesets' }),
  readRuleset: (filename: string): Promise<RulesetReadResponse> =>
    request({ method: 'GET', url: `/studio/rulesets/${encodeURIComponent(filename)}` }),
  saveRuleset: (
    filename: string,
    content: string
  ): Promise<APIResponseBase & { filename: string; ruleCount: number }> =>
    request({
      method: 'POST',
      url: '/studio/rulesets/save',
      data: { filename, content }
    }),
  deleteRuleset: (filename: string): Promise<APIResponseBase> =>
    request({ method: 'DELETE', url: `/studio/rulesets/${encodeURIComponent(filename)}` }),
  getSubToken: (): Promise<SubTokenInfoResponse> =>
    request({ method: 'GET', url: '/studio/sub-token' }),
  rotateSubToken: (): Promise<SubTokenInfoResponse> =>
    request({ method: 'POST', url: '/studio/sub-token/rotate' }),
  getMihomoSettings: (): Promise<APIResponseBase & { settings: MihomoControllerSettings }> =>
    request({ method: 'GET', url: '/studio/mihomo/settings' }),
  saveMihomoSettings: (
    payload: MihomoSettingsPayload
  ): Promise<APIResponseBase & { settings: MihomoControllerSettings }> =>
    request({ method: 'POST', url: '/studio/mihomo/settings', data: payload }),
  testMihomoConnection: (
    payload: MihomoSettingsPayload = {}
  ): Promise<MihomoConnectionTestResponse> =>
    request({ method: 'POST', url: '/studio/mihomo/test', data: payload }),
  reloadMihomo: (
    payload: { filename?: string; mode?: 'path' | 'payload' } = {}
  ): Promise<MihomoReloadResponse> =>
    request({ method: 'POST', url: '/studio/mihomo/reload', data: payload }),
  getStorageStatus: (): Promise<APIResponseBase & { status: StorageStatusInfo }> =>
    request({ method: 'GET', url: '/studio/storage/status' }),
  syncMysqlMirror: (): Promise<
    APIResponseBase & { mirroredConfigs: number; mirroredRulesets: number }
  > => request({ method: 'POST', url: '/studio/storage/sync-mirror' }),
  testStorageConnection: (
    target: StorageEndpointSpec
  ): Promise<StorageConnectionTestResult> =>
    request({ method: 'POST', url: '/studio/storage/test-connection', data: { target } }),
  migrateStorage: (payload: StorageMigratePayload): Promise<StorageMigrateResult> =>
    request({ method: 'POST', url: '/studio/storage/migrate', data: payload }),
  exportLocalSnapshot: (): Promise<APIResponseBase & { snapshot: WorkspaceSnapshotBundle }> =>
    request({ method: 'GET', url: '/studio/storage/export' }),
  restoreLocalSnapshot: (
    snapshot: WorkspaceSnapshotBundle
  ): Promise<
    APIResponseBase & { restoredConfigs: number; restoredRulesets: number; targetDriver: string }
  > => request({ method: 'POST', url: '/studio/storage/restore', data: { snapshot } }),
  getWebdavSettings: (): Promise<APIResponseBase & { settings: WebdavPublicSettings }> =>
    request({ method: 'GET', url: '/studio/webdav/settings' }),
  saveWebdavSettings: (
    payload: WebdavSettingsPayload
  ): Promise<APIResponseBase & { settings: WebdavPublicSettings }> =>
    request({ method: 'POST', url: '/studio/webdav/settings', data: payload }),
  testWebdavConnection: (
    payload: WebdavSettingsPayload = {}
  ): Promise<APIResponseBase & { connected: boolean; url: string; remoteDir: string }> =>
    request({ method: 'POST', url: '/studio/webdav/test', data: payload }),
  listWebdavSnapshots: (): Promise<APIResponseBase & { snapshots: WebdavSnapshotItem[] }> =>
    request({ method: 'GET', url: '/studio/webdav/snapshots' }),
  createWebdavBackup: (): Promise<
    APIResponseBase & {
      filename: string
      size: number
      configsCount: number
      rulesetsCount: number
      prunedCount: number
    }
  > => request({ method: 'POST', url: '/studio/webdav/backup' }),
  restoreWebdavSnapshot: (
    filename: string
  ): Promise<
    APIResponseBase & { filename: string; restoredConfigs: number; restoredRulesets: number }
  > => request({ method: 'POST', url: '/studio/webdav/restore', data: { filename } }),
  downloadWebdavSnapshot: (
    filename: string
  ): Promise<APIResponseBase & { snapshot: WorkspaceSnapshotBundle }> =>
    request({ method: 'GET', url: `/studio/webdav/snapshots/${encodeURIComponent(filename)}` }),
  deleteWebdavSnapshot: (filename: string): Promise<APIResponseBase> =>
    request({ method: 'DELETE', url: `/studio/webdav/snapshots/${encodeURIComponent(filename)}` })
}

export default api
