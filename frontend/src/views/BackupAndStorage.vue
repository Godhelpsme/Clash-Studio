<template>
  <div class="backup-storage-page">
    <!-- 1. 存储引擎状态与离线全量快照 -->
    <el-card class="section-card" shadow="never" v-loading="statusLoading">
      <template #header>
        <div class="card-header">
          <div class="header-title">
            <span>存储引擎状态与离线全量快照</span>
            <el-tag
              v-if="storageStatus"
              :type="driverBadgeType(storageStatus.driver)"
              effect="dark"
              size="small"
              style="margin-left: 10px"
            >
              {{ driverDisplayName(storageStatus.driver) }}
            </el-tag>
            <el-tag
              v-if="storageStatus"
              :type="storageStatus.connected ? 'success' : 'danger'"
              size="small"
              style="margin-left: 6px"
            >
              {{ storageStatus.connected ? '运行正常' : '连接异常' }}
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button
              v-if="isDbDriver(storageStatus?.driver) && storageStatus?.mirrorLocalFiles"
              size="small"
              :loading="syncingMirror"
              @click="handleSyncMirror"
            >
              同步数据库到本地目录
            </el-button>
            <el-button size="small" :loading="exportingLocal" @click="handleExportLocal">
              导出离线备份包 (.json)
            </el-button>
            <el-button size="small" type="primary" plain @click="triggerLocalFileImport">
              导入离线备份包恢复
            </el-button>
            <input
              ref="fileInputRef"
              type="file"
              accept=".json"
              style="display: none"
              @change="handleLocalFileSelected"
            />
          </div>
        </div>
      </template>

      <el-descriptions v-if="storageStatus" :column="4" border size="small">
        <el-descriptions-item label="当前存储驱动">
          {{ storageStatus.driver.toUpperCase() }}
          <span v-if="isDbDriver(storageStatus.driver)" class="sub-note">
            ({{ storageStatus.dbHost || storageStatus.mysqlHost }} /
            {{ storageStatus.dbDatabase || storageStatus.mysqlDatabase }})
          </span>
        </el-descriptions-item>
        <el-descriptions-item label="配置文件数量">
          <strong>{{ storageStatus.stats.configsCount }}</strong> 份
        </el-descriptions-item>
        <el-descriptions-item label="规则集数量">
          <strong>{{ storageStatus.stats.rulesetsCount }}</strong> 份
        </el-descriptions-item>
        <el-descriptions-item label="历史版本备份">
          <strong>{{ storageStatus.stats.backupsCount }}</strong> 条
        </el-descriptions-item>
      </el-descriptions>

      <div v-if="storageStatus && isDbDriver(storageStatus.driver)" class="driver-tip">
        <span v-if="storageStatus.version" style="margin-right: 16px">
          数据库版本：<strong>{{ storageStatus.version }}</strong>
        </span>
        本地目录镜像写盘：
        <strong>
          {{
            storageStatus.mirrorLocalFiles
              ? '已开启（兼容同机 Mihomo Docker 共享卷直读）'
              : '已关闭（纯无状态数据库模式）'
          }}
        </strong>
      </div>
    </el-card>

    <!-- 2. MySQL ⇄ PostgreSQL / 本地存储 在线双向直连迁移 -->
    <el-card class="section-card" shadow="never">
      <template #header>
        <div class="card-header">
          <div class="header-title">
            <span>数据库在线双向迁移（MySQL ⇄ PostgreSQL / 本地目录）</span>
            <el-tag type="info" size="small" style="margin-left: 10px">
              全量迁移配置 · 规则集 · 历史备份 · 订阅 Token 与设置
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button size="small" @click="applyMigrationPreset('active-to-postgres')">
              当前引擎 → PostgreSQL
            </el-button>
            <el-button size="small" @click="applyMigrationPreset('active-to-mysql')">
              当前引擎 → MySQL
            </el-button>
            <el-button size="small" @click="applyMigrationPreset('mysql-to-postgres')">
              MySQL → PostgreSQL
            </el-button>
            <el-button size="small" @click="applyMigrationPreset('postgres-to-mysql')">
              PostgreSQL → MySQL
            </el-button>
            <el-button size="small" type="primary" plain @click="swapMigrationEndpoints">
              ⇄ 互换源与目标方向
            </el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="lastMigrationBanner"
        :type="lastMigrationBanner.type"
        :title="lastMigrationBanner.text"
        show-icon
        closable
        style="margin-bottom: 16px"
        @close="lastMigrationBanner = null"
      />

      <div class="migration-grid">
        <!-- 源存储面板 -->
        <div class="endpoint-box">
          <div class="endpoint-header">
            <span class="endpoint-badge source-badge">源存储 (Source)</span>
            <el-button
              size="small"
              :loading="testingSource"
              @click="handleTestEndpoint('source')"
            >
              测试源连接
            </el-button>
          </div>

          <el-form label-width="110px" size="small">
            <el-form-item label="数据来源">
              <el-radio-group v-model="sourceForm.useActive" @change="sourceTestInfo = null">
                <el-radio-button :value="true">
                  当前运行引擎 ({{ (storageStatus?.driver || 'file').toUpperCase() }})
                </el-radio-button>
                <el-radio-button :value="false">指定外部数据库 / 存储</el-radio-button>
              </el-radio-group>
            </el-form-item>

            <template v-if="!sourceForm.useActive">
              <el-form-item label="存储驱动">
                <el-select
                  v-model="sourceForm.driver"
                  style="width: 100%"
                  @change="onEndpointDriverChange(sourceForm, 'source')"
                >
                  <el-option label="MySQL / MariaDB / TiDB" value="mysql" />
                  <el-option label="PostgreSQL / Neon / Supabase" value="postgres" />
                  <el-option label="本地文件目录 (FILE)" value="file" />
                </el-select>
              </el-form-item>

              <template v-if="sourceForm.driver !== 'file'">
                <el-form-item label="连接配置方式">
                  <el-radio-group v-model="sourceForm.connMode">
                    <el-radio value="fields">主机与账号参数</el-radio>
                    <el-radio value="url">连接串 URI</el-radio>
                  </el-radio-group>
                </el-form-item>

                <el-form-item v-if="sourceForm.connMode === 'url'" label="连接 URI">
                  <el-input
                    v-model="sourceForm.url"
                    :placeholder="
                      sourceForm.driver === 'postgres'
                        ? 'postgresql://user:pass@host:5432/clash_studio'
                        : 'mysql://user:pass@host:3306/clash_studio'
                    "
                    clearable
                  />
                </el-form-item>

                <template v-else>
                  <div class="host-port-row">
                    <el-form-item label="主机地址" class="flex-grow">
                      <el-input v-model="sourceForm.host" placeholder="127.0.0.1" />
                    </el-form-item>
                    <el-form-item label="端口" label-width="54px" style="width: 155px">
                      <el-input-number
                        v-model="sourceForm.port"
                        :min="1"
                        :max="65535"
                        :controls="false"
                        style="width: 100%"
                      />
                    </el-form-item>
                  </div>
                  <el-form-item label="数据库名">
                    <el-input v-model="sourceForm.database" placeholder="clash_studio" />
                  </el-form-item>
                  <el-form-item label="用户名">
                    <el-input
                      v-model="sourceForm.user"
                      :placeholder="sourceForm.driver === 'postgres' ? 'postgres' : 'root'"
                    />
                  </el-form-item>
                  <el-form-item label="密码">
                    <el-input
                      v-model="sourceForm.password"
                      type="password"
                      show-password
                      placeholder="数据库登录密码"
                    />
                  </el-form-item>
                </template>

                <el-form-item label="TLS / SSL">
                  <el-checkbox v-model="sourceForm.ssl">启用 SSL 加密连接</el-checkbox>
                  <el-checkbox
                    v-if="sourceForm.ssl"
                    v-model="sourceForm.sslRejectUnauthorized"
                    style="margin-left: 12px"
                  >
                    严格校验证书
                  </el-checkbox>
                </el-form-item>
              </template>
            </template>
          </el-form>

          <div v-if="sourceTestInfo" class="conn-test-banner" :class="sourceTestInfo.ok ? 'ok' : 'err'">
            {{ sourceTestInfo.text }}
          </div>
        </div>

        <!-- 目标存储面板 -->
        <div class="endpoint-box">
          <div class="endpoint-header">
            <span class="endpoint-badge target-badge">目标存储 (Target)</span>
            <el-button
              size="small"
              :loading="testingTarget"
              @click="handleTestEndpoint('target')"
            >
              测试目标连接
            </el-button>
          </div>

          <el-form label-width="110px" size="small">
            <el-form-item label="写入目标">
              <el-radio-group v-model="targetForm.useActive" @change="targetTestInfo = null">
                <el-radio-button :value="false">指定外部数据库 / 存储</el-radio-button>
                <el-radio-button :value="true">
                  当前运行引擎 ({{ (storageStatus?.driver || 'file').toUpperCase() }})
                </el-radio-button>
              </el-radio-group>
            </el-form-item>

            <template v-if="!targetForm.useActive">
              <el-form-item label="存储驱动">
                <el-select
                  v-model="targetForm.driver"
                  style="width: 100%"
                  @change="onEndpointDriverChange(targetForm, 'target')"
                >
                  <el-option label="PostgreSQL / Neon / Supabase" value="postgres" />
                  <el-option label="MySQL / MariaDB / TiDB" value="mysql" />
                  <el-option label="本地文件目录 (FILE)" value="file" />
                </el-select>
              </el-form-item>

              <template v-if="targetForm.driver !== 'file'">
                <el-form-item label="连接配置方式">
                  <el-radio-group v-model="targetForm.connMode">
                    <el-radio value="fields">主机与账号参数</el-radio>
                    <el-radio value="url">连接串 URI</el-radio>
                  </el-radio-group>
                </el-form-item>

                <el-form-item v-if="targetForm.connMode === 'url'" label="连接 URI">
                  <el-input
                    v-model="targetForm.url"
                    :placeholder="
                      targetForm.driver === 'postgres'
                        ? 'postgresql://user:pass@host:5432/clash_studio'
                        : 'mysql://user:pass@host:3306/clash_studio'
                    "
                    clearable
                  />
                </el-form-item>

                <template v-else>
                  <div class="host-port-row">
                    <el-form-item label="主机地址" class="flex-grow">
                      <el-input v-model="targetForm.host" placeholder="127.0.0.1" />
                    </el-form-item>
                    <el-form-item label="端口" label-width="54px" style="width: 155px">
                      <el-input-number
                        v-model="targetForm.port"
                        :min="1"
                        :max="65535"
                        :controls="false"
                        style="width: 100%"
                      />
                    </el-form-item>
                  </div>
                  <el-form-item label="数据库名">
                    <el-input v-model="targetForm.database" placeholder="clash_studio" />
                  </el-form-item>
                  <el-form-item label="用户名">
                    <el-input
                      v-model="targetForm.user"
                      :placeholder="targetForm.driver === 'postgres' ? 'postgres' : 'root'"
                    />
                  </el-form-item>
                  <el-form-item label="密码">
                    <el-input
                      v-model="targetForm.password"
                      type="password"
                      show-password
                      placeholder="数据库登录密码"
                    />
                  </el-form-item>
                </template>

                <el-form-item label="TLS / SSL">
                  <el-checkbox v-model="targetForm.ssl">启用 SSL 加密连接</el-checkbox>
                  <el-checkbox
                    v-if="targetForm.ssl"
                    v-model="targetForm.sslRejectUnauthorized"
                    style="margin-left: 12px"
                  >
                    严格校验证书
                  </el-checkbox>
                </el-form-item>
              </template>
            </template>
          </el-form>

          <div v-if="targetTestInfo" class="conn-test-banner" :class="targetTestInfo.ok ? 'ok' : 'err'">
            {{ targetTestInfo.text }}
          </div>
        </div>
      </div>

      <div class="migration-footer">
        <div class="migration-options">
          <span class="opt-label">迁移策略：</span>
          <el-radio-group v-model="migrationOptions.mode" size="small">
            <el-radio-button value="merge">合并覆盖同名项 (Merge)</el-radio-button>
            <el-radio-button value="overwrite">清空目标后全量镜像 (Overwrite)</el-radio-button>
          </el-radio-group>

          <el-checkbox v-model="migrationOptions.includeBackups" style="margin-left: 16px">
            包含历史版本记录
          </el-checkbox>
          <el-checkbox v-model="migrationOptions.includeSettings">
            包含系统设置与订阅 Sub Token
          </el-checkbox>
        </div>

        <el-button
          type="primary"
          :loading="migratingStorage"
          @click="handleExecuteMigration"
        >
          立即执行在线迁移
        </el-button>
      </div>
    </el-card>

    <!-- 3. WebDAV 云端备份设置与定时调度 -->
    <el-card class="section-card" shadow="never">
      <template #header>
        <div class="card-header">
          <div class="header-title">
            <span>WebDAV 云端备份与定时自动同步</span>
            <el-tag
              v-if="webdavForm.autoBackup"
              type="success"
              size="small"
              style="margin-left: 10px"
            >
              定时备份已开启 (每 {{ webdavForm.intervalHours }} 小时)
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button size="small" :loading="testingWebdav" @click="handleTestWebdav">
              测试 WebDAV 连接
            </el-button>
            <el-button size="small" :loading="savingWebdav" @click="handleSaveWebdav">
              保存设置
            </el-button>
            <el-button
              type="primary"
              size="small"
              :loading="backingUpWebdav"
              @click="handleBackupNow"
            >
              立即备份到 WebDAV
            </el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="lastBackupBanner"
        :type="lastBackupBanner.type"
        :title="lastBackupBanner.text"
        :closable="false"
        show-icon
        style="margin-bottom: 16px"
      />

      <el-form :model="webdavForm" label-width="140px" class="webdav-form">
        <div class="form-grid">
          <el-form-item label="WebDAV 服务地址" required>
            <el-input
              v-model="webdavForm.url"
              placeholder="如坚果云 https://dav.jianguoyun.com/dav 或 Alist http://ip:5244/dav"
              clearable
            />
          </el-form-item>

          <el-form-item label="远端备份目录">
            <el-input
              v-model="webdavForm.remoteDir"
              placeholder="/clash-studio-backups"
            />
          </el-form-item>

          <el-form-item label="账号 / 用户名">
            <el-input v-model="webdavForm.username" placeholder="WebDAV 登录账号" clearable />
          </el-form-item>

          <el-form-item label="应用密码">
            <div style="display: flex; gap: 8px; width: 100%">
              <el-input
                v-model="webdavForm.password"
                type="password"
                show-password
                :placeholder="
                  webdavForm.hasPassword
                    ? '已加密保存密码（留空保持不变，输入新值覆盖）'
                    : '输入 WebDAV 密码或第三方应用授权码'
                "
              />
              <el-button
                v-if="webdavForm.hasPassword"
                type="danger"
                plain
                @click="clearWebdavPassword"
              >
                清空
              </el-button>
            </div>
          </el-form-item>
        </div>

        <el-divider content-position="left">定时备份与快照保留策略</el-divider>

        <div class="schedule-row">
          <el-form-item label="启用定时自动备份" style="margin-bottom: 0">
            <el-switch v-model="webdavForm.autoBackup" />
          </el-form-item>

          <el-form-item label="备份周期 (小时)" style="margin-bottom: 0">
            <el-input-number
              v-model="webdavForm.intervalHours"
              :min="0.5"
              :max="720"
              :step="6"
              style="width: 140px"
            />
          </el-form-item>

          <el-form-item label="最多保留快照数" style="margin-bottom: 0">
            <el-input-number
              v-model="webdavForm.maxKeep"
              :min="1"
              :max="200"
              :step="5"
              style="width: 140px"
            />
          </el-form-item>
        </div>
      </el-form>
    </el-card>

    <!-- 4. WebDAV 云端历史快照列表 -->
    <el-card class="section-card" shadow="never">
      <template #header>
        <div class="card-header">
          <span>WebDAV 云端历史快照列表 ({{ snapshots.length }})</span>
          <el-button
            size="small"
            :icon="Refresh"
            :loading="loadingSnapshots"
            @click="loadSnapshots(true)"
          >
            刷新云端快照
          </el-button>
        </div>
      </template>

      <el-table
        :data="snapshots"
        v-loading="loadingSnapshots"
        style="width: 100%"
        empty-text="暂无云端快照（请先配置 WebDAV 地址并点击“立即备份到 WebDAV”或“刷新云端快照”）"
      >
        <el-table-column prop="name" label="快照文件名" min-width="310">
          <template #default="{ row }">
            <code class="mono-text">{{ row.name }}</code>
          </template>
        </el-table-column>
        <el-table-column label="大小" width="120">
          <template #default="{ row }">
            {{ formatBytes(row.size) }}
          </template>
        </el-table-column>
        <el-table-column label="云端修改时间" width="210">
          <template #default="{ row }">
            {{ row.modified ? new Date(row.modified).toLocaleString('zh-CN') : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="操作" width="260" fixed="right">
          <template #default="{ row }">
            <el-button
              type="primary"
              size="small"
              :loading="restoringFilename === row.name"
              @click="handleRestoreFromCloud(row.name)"
            >
              一键恢复
            </el-button>
            <el-button size="small" @click="handleDownloadCloudSnapshot(row.name)">
              下载
            </el-button>
            <el-button
              type="danger"
              plain
              size="small"
              @click="handleDeleteCloudSnapshot(row.name)"
            >
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { studioAPI } from '@/api'
import type {
  StorageDriverType,
  StorageEndpointSpec,
  StorageStatusInfo,
  WebdavSnapshotItem,
  WorkspaceSnapshotBundle
} from '@/types/api'

interface EndpointFormState {
  useActive: boolean
  driver: StorageDriverType
  connMode: 'fields' | 'url'
  url: string
  host: string
  port: number
  database: string
  user: string
  password: string
  ssl: boolean
  sslRejectUnauthorized: boolean
}

const statusLoading = ref(false)
const syncingMirror = ref(false)
const exportingLocal = ref(false)
const storageStatus = ref<StorageStatusInfo | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)

const testingSource = ref(false)
const testingTarget = ref(false)
const migratingStorage = ref(false)
const sourceTestInfo = ref<{ ok: boolean; text: string } | null>(null)
const targetTestInfo = ref<{ ok: boolean; text: string } | null>(null)
const lastMigrationBanner = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const sourceForm = reactive<EndpointFormState>({
  useActive: true,
  driver: 'mysql',
  connMode: 'fields',
  url: '',
  host: '127.0.0.1',
  port: 3306,
  database: 'clash_studio',
  user: 'clash_studio',
  password: '',
  ssl: false,
  sslRejectUnauthorized: true
})

const targetForm = reactive<EndpointFormState>({
  useActive: false,
  driver: 'postgres',
  connMode: 'fields',
  url: '',
  host: '127.0.0.1',
  port: 5432,
  database: 'clash_studio',
  user: 'clash_studio',
  password: '',
  ssl: false,
  sslRejectUnauthorized: true
})

const migrationOptions = reactive({
  mode: 'merge' as 'merge' | 'overwrite',
  includeBackups: true,
  includeSettings: true
})

const testingWebdav = ref(false)
const savingWebdav = ref(false)
const backingUpWebdav = ref(false)
const loadingSnapshots = ref(false)
const restoringFilename = ref('')
const snapshots = ref<WebdavSnapshotItem[]>([])

const webdavForm = reactive({
  url: '',
  username: '',
  password: '',
  clearPassword: false,
  hasPassword: false,
  remoteDir: '/clash-studio-backups',
  autoBackup: false,
  intervalHours: 24,
  maxKeep: 15,
  lastBackupAt: null as string | null,
  lastBackupFile: null as string | null,
  lastBackupStatus: null as string | null,
  lastBackupError: null as string | null
})

const isDbDriver = (driver?: StorageDriverType) => driver === 'mysql' || driver === 'postgres'

const driverDisplayName = (driver: StorageDriverType) => {
  if (driver === 'mysql') return 'MySQL 数据库驱动'
  if (driver === 'postgres') return 'PostgreSQL 数据库驱动'
  return 'FILE 本地文件驱动'
}

const driverBadgeType = (driver: StorageDriverType) => {
  if (driver === 'mysql') return 'warning'
  if (driver === 'postgres') return 'success'
  return 'primary'
}

const lastBackupBanner = computed(() => {
  if (!webdavForm.lastBackupAt) return null
  const timeStr = new Date(webdavForm.lastBackupAt).toLocaleString('zh-CN')
  if (webdavForm.lastBackupStatus === 'failed') {
    return {
      type: 'error' as const,
      text: `上次备份失败 (${timeStr})：${webdavForm.lastBackupError || '未知原因'}`
    }
  }
  return {
    type: 'success' as const,
    text: `上次备份成功 (${timeStr}) ｜ 快照文件：${webdavForm.lastBackupFile || '-'}`
  }
})

const formatBytes = (bytes: number) => {
  if (!bytes || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const getErrMsg = (err: unknown) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
  (err instanceof Error ? err.message : String(err))

const onEndpointDriverChange = (form: EndpointFormState, side: 'source' | 'target') => {
  if (form.driver === 'postgres' && form.port === 3306) {
    form.port = 5432
  } else if (form.driver === 'mysql' && form.port === 5432) {
    form.port = 3306
  }
  if (side === 'source') sourceTestInfo.value = null
  else targetTestInfo.value = null
}

const applyMigrationPreset = (
  preset: 'active-to-postgres' | 'active-to-mysql' | 'mysql-to-postgres' | 'postgres-to-mysql'
) => {
  sourceTestInfo.value = null
  targetTestInfo.value = null

  if (preset === 'active-to-postgres') {
    sourceForm.useActive = true
    targetForm.useActive = false
    targetForm.driver = 'postgres'
    if (targetForm.port === 3306) targetForm.port = 5432
  } else if (preset === 'active-to-mysql') {
    sourceForm.useActive = true
    targetForm.useActive = false
    targetForm.driver = 'mysql'
    if (targetForm.port === 5432) targetForm.port = 3306
  } else if (preset === 'mysql-to-postgres') {
    sourceForm.useActive = false
    sourceForm.driver = 'mysql'
    if (sourceForm.port === 5432) sourceForm.port = 3306
    targetForm.useActive = false
    targetForm.driver = 'postgres'
    if (targetForm.port === 3306) targetForm.port = 5432
  } else if (preset === 'postgres-to-mysql') {
    sourceForm.useActive = false
    sourceForm.driver = 'postgres'
    if (sourceForm.port === 3306) sourceForm.port = 5432
    targetForm.useActive = false
    targetForm.driver = 'mysql'
    if (targetForm.port === 5432) targetForm.port = 3306
  }
}

const swapMigrationEndpoints = () => {
  const snapshotSource = { ...sourceForm }
  Object.assign(sourceForm, { ...targetForm })
  Object.assign(targetForm, snapshotSource)
  const tmpTest = sourceTestInfo.value
  sourceTestInfo.value = targetTestInfo.value
  targetTestInfo.value = tmpTest
}

const toEndpointSpec = (form: EndpointFormState): StorageEndpointSpec => {
  if (form.useActive) {
    return { useActive: true }
  }
  if (form.driver === 'file') {
    return { useActive: false, driver: 'file' }
  }
  if (form.connMode === 'url') {
    return {
      useActive: false,
      driver: form.driver,
      url: form.url.trim(),
      ssl: form.ssl,
      sslRejectUnauthorized: form.sslRejectUnauthorized
    }
  }
  return {
    useActive: false,
    driver: form.driver,
    host: form.host.trim(),
    port: form.port,
    database: form.database.trim(),
    user: form.user.trim(),
    password: form.password,
    ssl: form.ssl,
    sslRejectUnauthorized: form.sslRejectUnauthorized
  }
}

const describeEndpointLabel = (form: EndpointFormState) => {
  if (form.useActive) {
    return `当前运行引擎 (${(storageStatus.value?.driver || 'file').toUpperCase()})`
  }
  if (form.driver === 'file') return '本地文件目录 (FILE)'
  if (form.connMode === 'url') return `${form.driver.toUpperCase()} (URI)`
  return `${form.driver.toUpperCase()} (${form.host}:${form.port}/${form.database})`
}

const handleTestEndpoint = async (side: 'source' | 'target') => {
  const form = side === 'source' ? sourceForm : targetForm
  const loadingRef = side === 'source' ? testingSource : testingTarget
  const infoRef = side === 'source' ? sourceTestInfo : targetTestInfo

  if (!form.useActive && form.driver !== 'file' && form.connMode === 'url' && !form.url.trim()) {
    ElMessage.warning('请先填写数据库连接 URI')
    return
  }

  loadingRef.value = true
  try {
    const res = await studioAPI.testStorageConnection(toEndpointSpec(form))
    const schemaNote = res.schemaReady ? '数据表已就绪' : '空库/尚未建表（迁移时自动初始化）'
    infoRef.value = {
      ok: true,
      text: `连接成功 (${res.version}) ｜ ${schemaNote} ｜ 配置 ${res.stats.configsCount} 份 · 规则集 ${res.stats.rulesetsCount} 份 · 历史备份 ${res.stats.backupsCount} 条`
    }
  } catch (err) {
    infoRef.value = {
      ok: false,
      text: `连接失败：${getErrMsg(err)}`
    }
  } finally {
    loadingRef.value = false
  }
}

const handleExecuteMigration = async () => {
  const srcLabel = describeEndpointLabel(sourceForm)
  const dstLabel = describeEndpointLabel(targetForm)
  const modeDesc =
    migrationOptions.mode === 'overwrite'
      ? '【清空目标后全量镜像】目标库原有数据将被清空并完全替换为源端数据'
      : '【合并覆盖同名项】保留目标库其他记录，同名配置与规则集按源端最新内容覆盖'

  try {
    await ElMessageBox.confirm(
      `即将从「${srcLabel}」向「${dstLabel}」执行在线数据迁移。\n${modeDesc}。是否确认执行？`,
      '确认执行数据库在线迁移',
      {
        type: migrationOptions.mode === 'overwrite' ? 'warning' : 'info',
        confirmButtonText: '开始迁移',
        cancelButtonText: '取消'
      }
    )

    migratingStorage.value = true
    const res = await studioAPI.migrateStorage({
      source: toEndpointSpec(sourceForm),
      target: toEndpointSpec(targetForm),
      options: {
        mode: migrationOptions.mode,
        includeBackups: migrationOptions.includeBackups,
        includeSettings: migrationOptions.includeSettings
      }
    })

    const summary = `在线迁移成功 (${res.sourceDriver.toUpperCase()} → ${res.targetDriver.toUpperCase()})：共迁移 ${res.migratedConfigs} 份配置文件、${res.migratedRulesets} 份规则集、${res.migratedBackups} 条历史备份、${res.migratedSettings} 项系统设置`
    lastMigrationBanner.value = { type: 'success', text: summary }
    ElMessage.success(summary)

    if (targetForm.useActive) {
      await loadStorageStatus()
      await loadWebdavSettings()
    }
  } catch (err) {
    if (err !== 'cancel') {
      const msg = getErrMsg(err)
      lastMigrationBanner.value = { type: 'error', text: `迁移失败：${msg}` }
      ElMessage.error('迁移失败: ' + msg)
    }
  } finally {
    migratingStorage.value = false
  }
}

const loadStorageStatus = async () => {
  statusLoading.value = true
  try {
    const res = await studioAPI.getStorageStatus()
    storageStatus.value = res.status
    // 默认将目标数据库预设为与当前活动数据库互补的另一款引擎，方便一键互迁
    if (res.status.driver === 'postgres') {
      targetForm.driver = 'mysql'
      targetForm.port = 3306
    } else {
      targetForm.driver = 'postgres'
      targetForm.port = 5432
    }
  } catch (err) {
    ElMessage.error('获取存储状态失败: ' + getErrMsg(err))
  } finally {
    statusLoading.value = false
  }
}

const loadWebdavSettings = async () => {
  try {
    const res = await studioAPI.getWebdavSettings()
    const s = res.settings
    webdavForm.url = s.url || ''
    webdavForm.username = s.username || ''
    webdavForm.password = ''
    webdavForm.clearPassword = false
    webdavForm.hasPassword = Boolean(s.hasPassword)
    webdavForm.remoteDir = s.remoteDir || '/clash-studio-backups'
    webdavForm.autoBackup = Boolean(s.autoBackup)
    webdavForm.intervalHours = s.intervalHours || 24
    webdavForm.maxKeep = s.maxKeep || 15
    webdavForm.lastBackupAt = s.lastBackupAt
    webdavForm.lastBackupFile = s.lastBackupFile
    webdavForm.lastBackupStatus = s.lastBackupStatus
    webdavForm.lastBackupError = s.lastBackupError

    if (webdavForm.url) {
      await loadSnapshots(false)
    }
  } catch (err) {
    ElMessage.error('读取 WebDAV 配置失败: ' + getErrMsg(err))
  }
}

const handleSyncMirror = async () => {
  syncingMirror.value = true
  try {
    const res = await studioAPI.syncMysqlMirror()
    ElMessage.success(
      `已同步 ${res.mirroredConfigs} 份配置与 ${res.mirroredRulesets} 份规则集到本地共享目录`
    )
  } catch (err) {
    ElMessage.error('同步失败: ' + getErrMsg(err))
  } finally {
    syncingMirror.value = false
  }
}

const downloadJsonObject = (filename: string, obj: unknown) => {
  const blob = new Blob([JSON.stringify(obj, null, 2)], {
    type: 'application/json;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const handleExportLocal = async () => {
  exportingLocal.value = true
  try {
    const res = await studioAPI.exportLocalSnapshot()
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    downloadJsonObject(`clash-studio-backup-${ts}.json`, res.snapshot)
    ElMessage.success('离线全量备份包已导出')
  } catch (err) {
    ElMessage.error('导出失败: ' + getErrMsg(err))
  } finally {
    exportingLocal.value = false
  }
}

const triggerLocalFileImport = () => {
  if (fileInputRef.value) {
    fileInputRef.value.value = ''
    fileInputRef.value.click()
  }
}

const handleLocalFileSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  try {
    const text = await file.text()
    const snapshot = JSON.parse(text) as WorkspaceSnapshotBundle
    const cfgCount = snapshot.configs?.length || 0
    const ruleCount = snapshot.rulesets?.length || 0

    await ElMessageBox.confirm(
      `即将从本地备份文件 "${file.name}" 恢复 ${cfgCount} 份配置与 ${ruleCount} 份规则集（现有同名文件会自动生成历史备份）。是否继续？`,
      '确认恢复全量备份',
      { type: 'warning', confirmButtonText: '立即恢复', cancelButtonText: '取消' }
    )

    const res = await studioAPI.restoreLocalSnapshot(snapshot)
    ElMessage.success(
      `恢复完成：已写入 ${res.restoredConfigs} 份配置与 ${res.restoredRulesets} 份规则集`
    )
    await loadStorageStatus()
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('导入恢复失败: ' + getErrMsg(err))
    }
  }
}

const clearWebdavPassword = () => {
  webdavForm.password = ''
  webdavForm.clearPassword = true
  webdavForm.hasPassword = false
  ElMessage.info('点击“保存设置”后将清除已存密码')
}

const buildWebdavPayload = () => ({
  url: webdavForm.url.trim(),
  username: webdavForm.username.trim(),
  password: webdavForm.password || undefined,
  clearPassword: webdavForm.clearPassword || undefined,
  remoteDir: webdavForm.remoteDir.trim(),
  autoBackup: webdavForm.autoBackup,
  intervalHours: webdavForm.intervalHours,
  maxKeep: webdavForm.maxKeep
})

const handleTestWebdav = async () => {
  testingWebdav.value = true
  try {
    const res = await studioAPI.testWebdavConnection(buildWebdavPayload())
    ElMessage.success(`WebDAV 连接成功！远端目录 ${res.remoteDir} 已就绪`)
  } catch (err) {
    ElMessage.error('连接测试失败: ' + getErrMsg(err))
  } finally {
    testingWebdav.value = false
  }
}

const handleSaveWebdav = async () => {
  savingWebdav.value = true
  try {
    const res = await studioAPI.saveWebdavSettings(buildWebdavPayload())
    webdavForm.hasPassword = res.settings.hasPassword
    webdavForm.password = ''
    webdavForm.clearPassword = false
    ElMessage.success('WebDAV 设置已保存')
    if (webdavForm.url) {
      await loadSnapshots(false)
    }
  } catch (err) {
    ElMessage.error('保存失败: ' + getErrMsg(err))
  } finally {
    savingWebdav.value = false
  }
}

const loadSnapshots = async (showErrorToast = true) => {
  if (!webdavForm.url.trim()) {
    if (showErrorToast) ElMessage.warning('请先填写并保存 WebDAV 服务地址')
    return
  }
  loadingSnapshots.value = true
  try {
    const res = await studioAPI.listWebdavSnapshots()
    snapshots.value = res.snapshots || []
  } catch (err) {
    if (showErrorToast) {
      ElMessage.error('读取云端快照列表失败: ' + getErrMsg(err))
    }
  } finally {
    loadingSnapshots.value = false
  }
}

const handleBackupNow = async () => {
  if (!webdavForm.url.trim()) {
    ElMessage.warning('请先填写 WebDAV 地址')
    return
  }
  backingUpWebdav.value = true
  try {
    const saved = await studioAPI.saveWebdavSettings(buildWebdavPayload())
    webdavForm.hasPassword = saved.settings.hasPassword
    webdavForm.password = ''
    webdavForm.clearPassword = false

    const res = await studioAPI.createWebdavBackup()
    webdavForm.lastBackupAt = new Date().toISOString()
    webdavForm.lastBackupFile = res.filename
    webdavForm.lastBackupStatus = 'success'
    webdavForm.lastBackupError = null

    ElMessage.success(
      `已备份至 WebDAV：${res.filename}（含 ${res.configsCount} 份配置、${res.rulesetsCount} 份规则集${res.prunedCount ? `，已自动清理 ${res.prunedCount} 份旧快照` : ''}）`
    )
    await loadSnapshots(false)
  } catch (err) {
    ElMessage.error('WebDAV 备份失败: ' + getErrMsg(err))
  } finally {
    backingUpWebdav.value = false
  }
}

const handleRestoreFromCloud = async (filename: string) => {
  try {
    await ElMessageBox.confirm(
      `确定从云端快照 "${filename}" 恢复全量配置与规则集吗？（覆盖前会自动在当前存储引擎中创建历史备份）`,
      '确认从 WebDAV 恢复',
      { type: 'warning', confirmButtonText: '确认恢复', cancelButtonText: '取消' }
    )
    restoringFilename.value = filename
    const res = await studioAPI.restoreWebdavSnapshot(filename)
    ElMessage.success(
      `云端恢复成功！已恢复 ${res.restoredConfigs} 份配置文件与 ${res.restoredRulesets} 份规则集`
    )
    await loadStorageStatus()
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('恢复失败: ' + getErrMsg(err))
    }
  } finally {
    restoringFilename.value = ''
  }
}

const handleDownloadCloudSnapshot = async (filename: string) => {
  try {
    const res = await studioAPI.downloadWebdavSnapshot(filename)
    downloadJsonObject(filename, res.snapshot)
    ElMessage.success('云端快照已下载到本地')
  } catch (err) {
    ElMessage.error('下载失败: ' + getErrMsg(err))
  }
}

const handleDeleteCloudSnapshot = async (filename: string) => {
  try {
    await ElMessageBox.confirm(`确定删除 WebDAV 云端快照 "${filename}" 吗？`, '删除云端快照', {
      type: 'warning'
    })
    await studioAPI.deleteWebdavSnapshot(filename)
    ElMessage.success('已从 WebDAV 删除该快照')
    await loadSnapshots(false)
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('删除失败: ' + getErrMsg(err))
    }
  }
}

onMounted(() => {
  loadStorageStatus()
  loadWebdavSettings()
})
</script>

<style scoped>
.backup-storage-page {
  max-width: 1280px;
  margin: 0 auto;
  padding: 24px;
  height: calc(100vh - 60px);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.section-card {
  border-radius: 10px;
}
.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-weight: 600;
}
.header-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.header-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.sub-note {
  font-size: 12px;
  color: #909399;
  margin-left: 4px;
}
.driver-tip {
  margin-top: 12px;
  font-size: 12px;
  color: #606266;
}
.migration-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
  gap: 16px;
}
.endpoint-box {
  border: 1px solid #ebeef5;
  border-radius: 8px;
  padding: 16px;
  background: #fafafa;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.endpoint-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}
.endpoint-badge {
  font-size: 13px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 6px;
}
.source-badge {
  background: #ecf5ff;
  color: #409eff;
}
.target-badge {
  background: #f0f9eb;
  color: #67c23a;
}
.host-port-row {
  display: flex;
  gap: 10px;
}
.flex-grow {
  flex: 1;
}
.conn-test-banner {
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
}
.conn-test-banner.ok {
  background: #f0f9eb;
  color: #3b7a1e;
  border: 1px solid #e1f3d8;
}
.conn-test-banner.err {
  background: #fef0f0;
  color: #c45656;
  border: 1px solid #fde2e2;
}
.migration-footer {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px dashed #e4e7ed;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.migration-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 13px;
}
.opt-label {
  font-weight: 600;
  color: #606266;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 4px 20px;
}
.schedule-row {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  align-items: center;
}
.mono-text {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
}
</style>
