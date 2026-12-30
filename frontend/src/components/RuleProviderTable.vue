<template>
  <div class="rule-provider-table">
    <div class="table-header">
      <div class="header-left">
        <el-button type="primary" :icon="Plus" @click="openAddDialog">添加规则集</el-button>
        <el-button type="success" plain :icon="Connection" @click="openLocalRulesetPicker">
          一键引入本机托管规则集
        </el-button>
      </div>
      <div class="header-right">
        <el-input
          v-model="searchKeyword"
          placeholder="搜索规则集名称或 URL..."
          clearable
          style="width: 260px"
        />
      </div>
    </div>

    <el-table :data="filteredRows" style="width: 100%" empty-text="暂未配置 rule-providers 规则集">
      <el-table-column prop="name" label="规则集名称" width="190">
        <template #default="{ row }">
          <strong>{{ row.name }}</strong>
        </template>
      </el-table-column>
      <el-table-column prop="behavior" label="行为 (behavior)" width="130">
        <template #default="{ row }">
          <el-tag size="small" type="primary">{{ row.behavior || 'domain' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="format" label="格式" width="100">
        <template #default="{ row }">
          <el-tag size="small" type="info">{{ row.format || 'yaml' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="远程 URL / 本地路径" min-width="300" show-overflow-tooltip>
        <template #default="{ row }">
          <span class="mono-text">{{ row.url || row.path || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="更新间隔" width="110">
        <template #default="{ row }">
          {{ row.interval ? `${row.interval}s` : '-' }}
        </template>
      </el-table-column>
      <el-table-column label="操作" width="170" fixed="right">
        <template #default="{ row }">
          <el-button size="small" @click="openEditDialog(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="removeProvider(row.name)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <!-- 添加 / 编辑规则集对话框 -->
    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? '编辑规则集 (rule-provider)' : '添加规则集 (rule-provider)'"
      width="580px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="120px">
        <el-form-item label="规则集名称" required>
          <el-input v-model="form.name" placeholder="例如：ai_domain 或 direct_custom" :disabled="isEdit" />
        </el-form-item>

        <el-form-item label="类型 (type)">
          <el-radio-group v-model="form.type">
            <el-radio-button value="http">HTTP 远程</el-radio-button>
            <el-radio-button value="file">本地文件</el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item label="行为模式">
          <el-select v-model="form.behavior" style="width: 100%">
            <el-option label="domain（纯域名列表）" value="domain" />
            <el-option label="ipcidr（IP 段列表）" value="ipcidr" />
            <el-option label="classical（传统复合规则，如 direct.list / proxy.list）" value="classical" />
          </el-select>
        </el-form-item>

        <el-form-item label="文件格式">
          <el-select v-model="form.format" style="width: 100%">
            <el-option label="mrs（Mihomo 高性能二进制规则集）" value="mrs" />
            <el-option label="text（纯文本行格式 .list）" value="text" />
            <el-option label="yaml（payload 列表格式 .yaml）" value="yaml" />
          </el-select>
        </el-form-item>

        <el-form-item v-if="form.type === 'http'" label="规则集 URL" required>
          <el-input v-model="form.url" placeholder="https://..." />
        </el-form-item>

        <el-form-item label="保存/读取路径">
          <el-input v-model="form.path" placeholder="可选，例如 ./ruleset/ai_domain.mrs" />
        </el-form-item>

        <el-form-item label="更新间隔(秒)">
          <el-input-number v-model="form.interval" :min="0" :step="3600" />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveProvider">保存</el-button>
      </template>
    </el-dialog>

    <!-- 一键引用本机托管规则集 -->
    <el-dialog
      v-model="pickerVisible"
      title="引入本机 Clash Studio 托管规则集"
      width="640px"
    >
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="选中的规则集将自动使用本服务订阅直链 (/api/sub/<token>/rules/<file>) 写入 rule-providers"
        style="margin-bottom: 14px"
      />
      <el-table
        :data="availableLocalRulesets"
        v-loading="pickerLoading"
        @selection-change="onSelectionChange"
        style="width: 100%"
      >
        <el-table-column type="selection" width="48" />
        <el-table-column prop="name" label="规则文件名" />
        <el-table-column prop="ruleCount" label="规则条数" width="100" />
        <el-table-column label="推荐行为" width="130">
          <template #default="{ row }">
            <el-tag size="small">
              {{ row.name.includes('fakeipfilter') ? 'domain' : 'classical' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>

      <template #footer>
        <el-button @click="pickerVisible = false">取消</el-button>
        <el-button
          type="primary"
          :disabled="selectedLocalRulesets.length === 0"
          @click="confirmImportLocalRulesets"
        >
          导入选中 ({{ selectedLocalRulesets.length }})
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { Plus, Connection } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { studioAPI } from '@/api'
import type { ClashConfig, ClashRuleProvider } from '@/types/clash-config'
import type { ConfigCategory } from '@/types/config-metadata'
import type { RulesetItem } from '@/types/api'

const props = defineProps<{
  category?: ConfigCategory
  config: ClashConfig
}>()

const emit = defineEmits<{
  (e: 'update', field: string, value: unknown): void
}>()

const searchKeyword = ref('')
const dialogVisible = ref(false)
const isEdit = ref(false)

const pickerVisible = ref(false)
const pickerLoading = ref(false)
const availableLocalRulesets = ref<RulesetItem[]>([])
const selectedLocalRulesets = ref<RulesetItem[]>([])
const subToken = ref('')

const form = reactive({
  name: '',
  type: 'http' as 'http' | 'file',
  behavior: 'domain' as 'domain' | 'ipcidr' | 'classical',
  format: 'mrs' as 'mrs' | 'text' | 'yaml',
  url: '',
  path: '',
  interval: 86400
})

const providersMap = computed<Record<string, ClashRuleProvider>>(
  () => (props.config?.['rule-providers'] as Record<string, ClashRuleProvider>) || {}
)

const allRows = computed(() =>
  Object.entries(providersMap.value).map(([name, item]) => ({
    name,
    ...(item || { type: 'http', behavior: 'domain' })
  }))
)

const filteredRows = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase()
  if (!kw) return allRows.value
  return allRows.value.filter(
    r =>
      r.name.toLowerCase().includes(kw) ||
      String(r.url || '').toLowerCase().includes(kw) ||
      String(r.behavior || '').toLowerCase().includes(kw)
  )
})

const openAddDialog = () => {
  isEdit.value = false
  Object.assign(form, {
    name: '',
    type: 'http',
    behavior: 'domain',
    format: 'mrs',
    url: '',
    path: '',
    interval: 86400
  })
  dialogVisible.value = true
}

const openEditDialog = (row: ClashRuleProvider & { name: string }) => {
  isEdit.value = true
  Object.assign(form, {
    name: row.name,
    type: row.type === 'file' ? 'file' : 'http',
    behavior: row.behavior || 'domain',
    format: row.format || 'yaml',
    url: row.url || '',
    path: row.path || '',
    interval: typeof row.interval === 'number' ? row.interval : 86400
  })
  dialogVisible.value = true
}

const saveProvider = () => {
  const name = form.name.trim()
  if (!name) {
    ElMessage.warning('请填写规则集名称')
    return
  }
  if (form.type === 'http' && !form.url.trim()) {
    ElMessage.warning('请填写规则集远程 URL')
    return
  }

  const nextMap: Record<string, ClashRuleProvider> = { ...providersMap.value }
  if (!isEdit.value && nextMap[name]) {
    ElMessage.warning(`规则集 "${name}" 已存在`)
    return
  }

  const entry: ClashRuleProvider = {
    type: form.type,
    behavior: form.behavior,
    format: form.format,
    interval: form.interval
  }
  if (form.type === 'http') entry.url = form.url.trim()
  if (form.path.trim()) entry.path = form.path.trim()

  nextMap[name] = entry
  emit('update', 'rule-providers', nextMap)
  dialogVisible.value = false
  ElMessage.success(isEdit.value ? '规则集已更新' : '规则集已添加')
}

const removeProvider = (name: string) => {
  const nextMap = { ...providersMap.value }
  delete nextMap[name]
  emit('update', 'rule-providers', nextMap)
  ElMessage.success(`已删除规则集 "${name}"`)
}

const openLocalRulesetPicker = async () => {
  pickerVisible.value = true
  pickerLoading.value = true
  try {
    const [rulesRes, tokenRes] = await Promise.all([
      studioAPI.listRulesets(),
      studioAPI.getSubToken()
    ])
    availableLocalRulesets.value = (rulesRes.rulesets || []).filter(r => !r.name.endsWith('.json'))
    subToken.value = tokenRes.token
  } catch (err: unknown) {
    ElMessage.error('获取本机规则集失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    pickerLoading.value = false
  }
}

const onSelectionChange = (rows: RulesetItem[]) => {
  selectedLocalRulesets.value = rows
}

const confirmImportLocalRulesets = () => {
  const origin = window.location.origin
  const nextMap: Record<string, ClashRuleProvider> = { ...providersMap.value }

  for (const item of selectedLocalRulesets.value) {
    const key = item.name
      .replace(/\.(list|yaml|yml)$/i, '')
      .replace(/[^a-zA-Z0-9_!-]/g, '_')
    const isFakeIp = item.name.toLowerCase().includes('fakeipfilter')
    nextMap[key] = {
      type: 'http',
      behavior: isFakeIp ? 'domain' : 'classical',
      format: item.name.endsWith('.list') ? 'text' : 'yaml',
      interval: 86400,
      url: `${origin}/api/sub/${subToken.value}/rules/${encodeURIComponent(item.name)}`
    }
  }

  emit('update', 'rule-providers', nextMap)
  pickerVisible.value = false
  ElMessage.success(`成功引入 ${selectedLocalRulesets.value.length} 个本机托管规则集`)
}
</script>

<style scoped>
.rule-provider-table {
  width: 100%;
}
.table-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  gap: 12px;
}
.header-left {
  display: flex;
  gap: 10px;
}
.mono-text {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
}
</style>
