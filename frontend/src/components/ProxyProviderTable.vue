<template>
  <div class="provider-table">
    <div class="table-header">
      <div class="header-left">
        <el-button type="primary" :icon="Plus" @click="openAddDialog">添加代理订阅</el-button>
      </div>
      <el-tag type="info" effect="plain">
        共 {{ providerRows.length }} 个代理订阅源 (proxy-providers)
      </el-tag>
    </div>

    <el-table :data="providerRows" style="width: 100%" empty-text="暂未配置 proxy-providers 代理订阅">
      <el-table-column prop="name" label="订阅名称" width="160">
        <template #default="{ row }">
          <strong>{{ row.name }}</strong>
        </template>
      </el-table-column>
      <el-table-column prop="type" label="类型" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.type === 'http' ? 'primary' : 'warning'">
            {{ row.type || 'http' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="订阅地址 / 路径" min-width="280" show-overflow-tooltip>
        <template #default="{ row }">
          <span class="mono-text">{{ row.url || row.path || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="更新间隔" width="110">
        <template #default="{ row }">
          {{ row.interval ? `${row.interval}s` : '手动 (0)' }}
        </template>
      </el-table-column>
      <el-table-column label="健康检查 & 过滤" min-width="200">
        <template #default="{ row }">
          <el-tag v-if="row['health-check']?.enable" size="small" type="success" class="mr-1">
            测速 {{ row['health-check']?.interval || 300 }}s
          </el-tag>
          <el-tag v-if="row.proxy" size="small" type="info" class="mr-1">
            前置: {{ row.proxy }}
          </el-tag>
          <el-tag v-if="row['exclude-filter']" size="small" type="warning">
            排除过滤
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="170" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="openEditDialog(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="removeProvider(row.name)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? '编辑代理订阅 (proxy-provider)' : '添加代理订阅 (proxy-provider)'"
      width="620px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="130px">
        <el-form-item label="订阅标识名称" required>
          <el-input v-model="form.name" placeholder="例如：Airport1" :disabled="isEdit" />
        </el-form-item>

        <el-form-item label="类型 (type)">
          <el-radio-group v-model="form.type">
            <el-radio-button value="http">HTTP 远程订阅</el-radio-button>
            <el-radio-button value="file">本地文件</el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item v-if="form.type === 'http'" label="订阅 URL" required>
          <el-input v-model="form.url" placeholder="https://example.com/api/v1/client/subscribe?token=..." />
        </el-form-item>

        <el-form-item label="本地缓存路径">
          <el-input v-model="form.path" placeholder="可选，例如 ./ proxy_providers/airport1.yaml" />
        </el-form-item>

        <el-form-item label="自动更新间隔(秒)">
          <el-input-number v-model="form.interval" :min="0" :step="3600" style="width: 220px" />
          <span class="hint-text">0 表示仅手动更新，86400 为 24 小时</span>
        </el-form-item>

        <el-form-item label="下载经过代理">
          <el-input v-model="form.proxy" placeholder="可选，例如：直连 或 DIRECT" />
        </el-form-item>

        <el-form-item label="节点筛选 (filter)">
          <el-input v-model="form.filter" placeholder="可选正则，例如：港|日|新|美" />
        </el-form-item>

        <el-form-item label="节点排除 (exclude)">
          <el-input
            v-model="form.excludeFilter"
            placeholder="官网|剩余|流量|套餐|订阅|到期时间|Expire"
          />
        </el-form-item>

        <el-divider content-position="left">健康检查 (health-check)</el-divider>

        <el-form-item label="启用健康检查">
          <el-switch v-model="form.healthCheckEnable" />
        </el-form-item>

        <template v-if="form.healthCheckEnable">
          <el-form-item label="测速 URL">
            <el-input v-model="form.healthCheckUrl" placeholder="https://www.gstatic.com/generate_204" />
          </el-form-item>
          <el-form-item label="测速间隔(秒)">
            <el-input-number v-model="form.healthCheckInterval" :min="10" :step="60" />
          </el-form-item>
        </template>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveProvider">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import type { ClashConfig, ClashProxyProvider } from '@/types/clash-config'
import type { ConfigCategory } from '@/types/config-metadata'

const props = defineProps<{
  category?: ConfigCategory
  config: ClashConfig
}>()

const emit = defineEmits<{
  (e: 'update', field: string, value: unknown): void
}>()

const dialogVisible = ref(false)
const isEdit = ref(false)

const form = reactive({
  name: '',
  type: 'http' as 'http' | 'file',
  url: '',
  path: '',
  interval: 86400,
  proxy: '',
  filter: '',
  excludeFilter: '官网|剩余|流量|套餐|订阅|到期时间|Expire Date|Traffic',
  healthCheckEnable: true,
  healthCheckUrl: 'https://www.gstatic.com/generate_204',
  healthCheckInterval: 300
})

const providersMap = computed<Record<string, ClashProxyProvider>>(
  () => (props.config?.['proxy-providers'] as Record<string, ClashProxyProvider>) || {}
)

const providerRows = computed(() =>
  Object.entries(providersMap.value).map(([name, item]) => ({
    name,
    ...(item || { type: 'http' })
  }))
)

const openAddDialog = () => {
  isEdit.value = false
  Object.assign(form, {
    name: `Airport${providerRows.value.length + 1}`,
    type: 'http',
    url: '',
    path: '',
    interval: 86400,
    proxy: 'DIRECT',
    filter: '',
    excludeFilter: '官网|剩余|流量|套餐|订阅|到期时间|Expire Date|Traffic',
    healthCheckEnable: true,
    healthCheckUrl: 'https://www.gstatic.com/generate_204',
    healthCheckInterval: 300
  })
  dialogVisible.value = true
}

const openEditDialog = (row: ClashProxyProvider & { name: string }) => {
  isEdit.value = true
  Object.assign(form, {
    name: row.name,
    type: row.type === 'file' ? 'file' : 'http',
    url: row.url || '',
    path: row.path || '',
    interval: typeof row.interval === 'number' ? row.interval : 0,
    proxy: row.proxy || '',
    filter: row.filter || '',
    excludeFilter: row['exclude-filter'] || '',
    healthCheckEnable: Boolean(row['health-check']?.enable ?? true),
    healthCheckUrl: row['health-check']?.url || 'https://www.gstatic.com/generate_204',
    healthCheckInterval: row['health-check']?.interval || 300
  })
  dialogVisible.value = true
}

const saveProvider = () => {
  const name = form.name.trim()
  if (!name) {
    ElMessage.warning('请输入订阅标识名称')
    return
  }
  if (form.type === 'http' && !form.url.trim()) {
    ElMessage.warning('HTTP 类型代理订阅必须填写 URL')
    return
  }
  if (form.type === 'file' && !form.path.trim()) {
    ElMessage.warning('本地文件类型必须填写路径 path')
    return
  }

  const nextMap: Record<string, ClashProxyProvider> = { ...providersMap.value }
  if (!isEdit.value && nextMap[name]) {
    ElMessage.warning(`订阅名称 "${name}" 已存在`)
    return
  }

  const entry: ClashProxyProvider = {
    type: form.type,
    interval: form.interval
  }

  if (form.type === 'http') entry.url = form.url.trim()
  if (form.path.trim()) entry.path = form.path.trim()
  if (form.proxy.trim()) entry.proxy = form.proxy.trim()
  if (form.filter.trim()) entry.filter = form.filter.trim()
  if (form.excludeFilter.trim()) entry['exclude-filter'] = form.excludeFilter.trim()

  if (form.healthCheckEnable) {
    entry['health-check'] = {
      enable: true,
      url: form.healthCheckUrl.trim() || 'https://www.gstatic.com/generate_204',
      interval: form.healthCheckInterval || 300
    }
  }

  nextMap[name] = entry
  emit('update', 'proxy-providers', nextMap)
  dialogVisible.value = false
  ElMessage.success(isEdit.value ? '代理订阅已更新' : '代理订阅已添加')
}

const removeProvider = (name: string) => {
  const nextMap = { ...providersMap.value }
  delete nextMap[name]
  emit('update', 'proxy-providers', nextMap)
  ElMessage.success(`已删除代理订阅 "${name}"`)
}
</script>

<style scoped>
.provider-table {
  width: 100%;
}
.table-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.mono-text {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
}
.hint-text {
  margin-left: 12px;
  font-size: 12px;
  color: #909399;
}
.mr-1 {
  margin-right: 6px;
}
</style>
