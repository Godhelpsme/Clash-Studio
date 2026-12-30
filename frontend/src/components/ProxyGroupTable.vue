<template>
  <div class="proxy-group-table">
    <div class="table-header">
      <el-button type="primary" :icon="Plus" @click="showAddDialog">添加代理组</el-button>
      <el-tag type="info" effect="plain">
        支持 Mihomo Smart 智能组、include-all 全节点聚合与正则国家筛选
      </el-tag>
    </div>

    <el-table :data="proxyGroups" style="width: 100%">
      <el-table-column prop="name" label="策略组名称" width="200">
        <template #default="{ row }">
          <strong>{{ row.name }}</strong>
        </template>
      </el-table-column>
      <el-table-column prop="type" label="类型" width="130">
        <template #default="{ row }">
          <el-tag :type="row.type === 'smart' ? 'warning' : row.type === 'select' ? 'primary' : 'success'" size="small">
            {{ row.type }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="节点来源与筛选规则" min-width="320">
        <template #default="{ row }">
          <div class="source-tags">
            <el-tag v-if="row['include-all']" size="small" type="success" effect="dark">
              include-all (全部节点+订阅)
            </el-tag>
            <el-tag
              v-for="prov in row.use || []"
              :key="prov"
              size="small"
              type="warning"
            >
              订阅: {{ prov }}
            </el-tag>
            <span v-if="row.proxies && row.proxies.length > 0" class="proxy-count">
              静态列表 {{ row.proxies.length }} 项
              <el-button link type="primary" size="small" @click="viewProxies(row)">
                详情
              </el-button>
            </span>
            <el-tag v-if="row.filter" size="small" type="info" class="filter-tag" :title="row.filter">
              正则: {{ row.filter.length > 26 ? row.filter.slice(0, 26) + '…' : row.filter }}
            </el-tag>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="180" fixed="right">
        <template #default="{ row, $index }">
          <el-button size="small" @click="editGroup(row, $index)">编辑</el-button>
          <el-button size="small" type="danger" @click="deleteGroup($index)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? '编辑代理组' : '添加代理组'"
      width="650px"
      :close-on-click-modal="false"
    >
      <el-form :model="currentGroup" label-width="135px">
        <el-form-item label="名称" required>
          <el-input v-model="currentGroup.name" placeholder="例如：🚀 默认代理 或 🇭🇰 香港自动" />
        </el-form-item>

        <el-form-item label="策略组类型" required>
          <el-select v-model="currentGroup.type" style="width: 100%">
            <el-option label="select（手动选择）" value="select" />
            <el-option label="url-test（自动延迟测速）" value="url-test" />
            <el-option label="fallback（故障转移）" value="fallback" />
            <el-option label="load-balance（负载均衡）" value="load-balance" />
            <el-option label="smart（Mihomo 智能权重 / LightGBM）" value="smart" />
            <el-option label="relay（链式代理）" value="relay" />
          </el-select>
        </el-form-item>

        <el-divider content-position="left">节点聚合来源（三选一或组合）</el-divider>

        <el-form-item label="包含全部 (include-all)">
          <el-switch v-model="currentGroup['include-all']" />
          <span class="form-hint">自动纳入所有 proxies 与 proxy-providers 节点</span>
        </el-form-item>

        <el-form-item label="引用代理订阅 (use)" v-if="availableProviderNames.length > 0">
          <el-select
            v-model="currentGroup.use"
            multiple
            clearable
            placeholder="选择 proxy-providers 订阅源"
            style="width: 100%"
          >
            <el-option
              v-for="pName in availableProviderNames"
              :key="pName"
              :label="pName"
              :value="pName"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="指定代理列表 (proxies)">
          <el-select
            v-model="currentGroup.proxies"
            multiple
            filterable
            allow-create
            default-first-option
            placeholder="选择已有节点/策略组，或输入自定义名称回车"
            style="width: 100%"
          >
            <el-option
              v-for="proxy in availableProxies"
              :key="proxy"
              :label="proxy"
              :value="proxy"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="筛选正则 (filter)">
          <el-input v-model="currentGroup.filter" placeholder="例如：(?=.*(港|HK|(?i)Hong))^((?!(台|日|韩|新|美)).)*$" clearable />
          <div class="preset-chips">
            <span class="chip-label">快捷预设：</span>
            <el-tag
              v-for="preset in filterPresets"
              :key="preset.label"
              size="small"
              class="clickable-chip"
              @click="currentGroup.filter = preset.pattern"
            >
              {{ preset.label }}
            </el-tag>
          </div>
        </el-form-item>

        <el-form-item label="排除正则 (exclude)">
          <el-input
            v-model="currentGroup['exclude-filter']"
            placeholder="官网|剩余|流量|套餐|订阅|到期时间"
            clearable
          />
        </el-form-item>

        <template v-if="['url-test', 'fallback', 'load-balance', 'smart'].includes(currentGroup.type)">
          <el-divider content-position="left">测速与高级策略参数</el-divider>

          <el-form-item label="测速 URL">
            <el-input v-model="currentGroup.url" placeholder="https://www.gstatic.com/generate_204" />
          </el-form-item>

          <el-form-item label="测速间隔(秒)">
            <el-input-number v-model="currentGroup.interval" :min="10" :step="60" />
          </el-form-item>

          <el-form-item v-if="currentGroup.type === 'url-test'" label="容差(ms)">
            <el-input-number v-model="currentGroup.tolerance" :min="0" :step="10" />
          </el-form-item>

          <el-form-item v-if="currentGroup.type === 'load-balance'" label="均衡策略">
            <el-select v-model="currentGroup.strategy" style="width: 100%">
              <el-option label="consistent-hashing（一致性哈希）" value="consistent-hashing" />
              <el-option label="round-robin（轮询）" value="round-robin" />
            </el-select>
          </el-form-item>

          <template v-if="currentGroup.type === 'smart'">
            <el-form-item label="连接策略 (strategy)">
              <el-select v-model="currentGroup.strategy" style="width: 100%">
                <el-option label="sticky-sessions（会话保持）" value="sticky-sessions" />
                <el-option label="round-robin（轮询）" value="round-robin" />
              </el-select>
            </el-form-item>
            <el-form-item label="启用 LightGBM 模型">
              <el-switch v-model="currentGroup.uselightgbm" />
              <span class="form-hint">需配合配置目录 Model.bin 使用</span>
            </el-form-item>
            <el-form-item label="采集训练数据">
              <el-switch v-model="currentGroup.collectdata" />
              <span class="form-hint">开启后输出 smart_weight_data 供训练脚本使用</span>
            </el-form-item>
            <el-form-item label="优先级权重">
              <el-input
                v-model="currentGroup['policy-priority']"
                placeholder="例如：Premium:0.9;SG:1.3"
              />
            </el-form-item>
          </template>
        </template>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveGroup">保存</el-button>
      </template>
    </el-dialog>

    <el-drawer v-model="detailVisible" :title="detailTitle" size="40%" :with-header="true">
      <div class="proxy-tags" v-if="detailProxies.length > 0">
        <el-tag v-for="proxy in detailProxies" :key="proxy" size="small" class="proxy-tag">
          {{ proxy }}
        </el-tag>
      </div>
      <el-empty v-else description="暂无静态节点（通过 include-all 或订阅动态匹配）" />
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import type { ClashConfig, ClashProxyGroup } from '@/types/clash-config'
import type { ConfigCategory } from '@/types/config-metadata'

const props = defineProps<{
  category?: ConfigCategory
  config: ClashConfig
}>()

const emit = defineEmits<{
  (e: 'update', field: string, value: unknown): void
}>()

const filterPresets = [
  { label: '🇭🇰 香港', pattern: '(?=.*(港|HK|(?i)Hong))^((?!(台|日|韩|新|深|美)).)*$' },
  { label: '🇯🇵 日本', pattern: '(?=.*(日|JP|(?i)Japan))^((?!(港|台|韩|新|美)).)*$' },
  { label: '🇸🇬 狮城', pattern: '(?=.*(新加坡|坡|狮城|SG|Singapore))^((?!(港|台|韩|日|美)).)*$' },
  { label: '🇺🇸 美国', pattern: '(?=.*(美|US|(?i)States|America))^((?!(港|台|日|韩|新)).)*$' },
  { label: '排除信息节点', pattern: '^((?!(官网|剩余|流量|套餐|订阅|到期时间|直连|Expire)).)*$' }
]

const dialogVisible = ref(false)
const isEdit = ref(false)
const editIndex = ref(-1)
const currentGroup = ref<ClashProxyGroup>({
  name: '',
  type: 'select',
  proxies: []
})

const detailVisible = ref(false)
const detailGroup = ref<ClashProxyGroup | null>(null)

const proxyGroups = computed<ClashProxyGroup[]>(() => props.config['proxy-groups'] || [])

const availableProviderNames = computed(() =>
  Object.keys(props.config['proxy-providers'] || {})
)

const availableProxies = computed(() => {
  const builtIn = ['DIRECT', 'REJECT', 'PASS']
  const proxies = (props.config.proxies || []).map(p => p.name).filter(Boolean)
  const groups = (props.config['proxy-groups'] || [])
    .filter(g => g.name && g.name !== currentGroup.value.name)
    .map(g => g.name)

  return [...new Set([...builtIn, ...proxies, ...groups])]
})

const detailTitle = computed(() =>
  detailGroup.value?.name ? `${detailGroup.value.name} - 节点列表` : '节点列表'
)
const detailProxies = computed(() => detailGroup.value?.proxies || [])

const viewProxies = (group: ClashProxyGroup) => {
  detailGroup.value = group
  detailVisible.value = true
}

const showAddDialog = () => {
  isEdit.value = false
  editIndex.value = -1
  currentGroup.value = {
    name: '',
    type: 'select',
    proxies: [],
    use: [],
    'include-all': false,
    filter: '',
    'exclude-filter': '',
    url: 'https://www.gstatic.com/generate_204',
    interval: 300,
    tolerance: 50,
    strategy: 'sticky-sessions',
    uselightgbm: false,
    collectdata: false,
    'policy-priority': ''
  }
  dialogVisible.value = true
}

const editGroup = (row: ClashProxyGroup, index: number) => {
  isEdit.value = true
  editIndex.value = index
  currentGroup.value = {
    ...row,
    proxies: Array.isArray(row.proxies) ? [...row.proxies] : [],
    use: Array.isArray(row.use) ? [...row.use] : [],
    'include-all': Boolean(row['include-all'])
  }
  dialogVisible.value = true
}

const replaceGroupNameInProxyGroups = (
  groups: ClashProxyGroup[],
  oldName: string,
  newName: string
) =>
  (groups || []).map(group => {
    if (group.proxies && Array.isArray(group.proxies)) {
      return {
        ...group,
        proxies: group.proxies.map(p => (p === oldName ? newName : p))
      }
    }
    return group
  })

const replaceGroupNameInRules = (rules: string[], oldName: string, newName: string) =>
  (rules || []).map(rule => {
    if (typeof rule !== 'string') return rule
    const parts = rule.split(',')
    if (parts.length < 2) return rule
    const policyIndex = parts[0] === 'MATCH' ? 1 : parts.length >= 3 ? 2 : 1
    if (policyIndex < parts.length && parts[policyIndex] === oldName) {
      parts[policyIndex] = newName
      return parts.join(',')
    }
    return rule
  })

const buildCleanGroupObject = (raw: ClashProxyGroup): ClashProxyGroup => {
  const cleaned: ClashProxyGroup = {
    name: raw.name.trim(),
    type: raw.type
  }

  const dedupedProxies = [...new Set((raw.proxies || []).filter(Boolean))]
  if (dedupedProxies.length > 0) cleaned.proxies = dedupedProxies

  const dedupedUse = [...new Set((raw.use || []).filter(Boolean))]
  if (dedupedUse.length > 0) cleaned.use = dedupedUse

  if (raw['include-all']) cleaned['include-all'] = true
  if (raw.filter && raw.filter.trim()) cleaned.filter = raw.filter.trim()
  if (raw['exclude-filter'] && raw['exclude-filter'].trim()) {
    cleaned['exclude-filter'] = raw['exclude-filter'].trim()
  }

  if (['url-test', 'fallback', 'load-balance', 'smart'].includes(raw.type)) {
    if (raw.url) cleaned.url = raw.url
    if (typeof raw.interval === 'number') cleaned.interval = raw.interval
  }
  if (raw.type === 'url-test' && typeof raw.tolerance === 'number') {
    cleaned.tolerance = raw.tolerance
  }
  if (['load-balance', 'smart'].includes(raw.type) && raw.strategy) {
    cleaned.strategy = raw.strategy
  }
  if (raw.type === 'smart') {
    if (raw.uselightgbm !== undefined) cleaned.uselightgbm = Boolean(raw.uselightgbm)
    if (raw.collectdata !== undefined) cleaned.collectdata = Boolean(raw.collectdata)
    if (raw['policy-priority']?.trim()) {
      cleaned['policy-priority'] = raw['policy-priority'].trim()
    }
  }

  // Preserve extra unknown properties (e.g. icon, hidden, lazy)
  for (const [k, v] of Object.entries(raw)) {
    if (!(k in cleaned) && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)) {
      if (k === 'include-all' && v === false) continue
      if (['tolerance', 'uselightgbm', 'collectdata', 'policy-priority', 'strategy', 'url', 'interval'].includes(k)) continue
      cleaned[k] = v
    }
  }

  return cleaned
}

const saveGroup = () => {
  if (!currentGroup.value.name || !currentGroup.value.name.trim()) {
    ElMessage.error('请填写代理组名称')
    return
  }

  const hasProxies = (currentGroup.value.proxies?.length || 0) > 0
  const hasUse = (currentGroup.value.use?.length || 0) > 0
  const hasIncludeAll = Boolean(currentGroup.value['include-all'])

  if (!hasProxies && !hasUse && !hasIncludeAll) {
    ElMessage.error('请至少配置代理列表 (proxies)、引用代理订阅 (use) 或开启 include-all')
    return
  }

  const cleanedObj = buildCleanGroupObject(currentGroup.value)
  let newGroups = [...proxyGroups.value]

  if (isEdit.value) {
    const oldName = newGroups[editIndex.value]?.name
    const newName = cleanedObj.name
    newGroups[editIndex.value] = cleanedObj

    if (oldName && oldName !== newName) {
      newGroups = replaceGroupNameInProxyGroups(newGroups, oldName, newName)
      const newRules = replaceGroupNameInRules(props.config.rules || [], oldName, newName)
      emit('update', 'rules', newRules)
      emit('update', 'proxy-groups', newGroups)
      dialogVisible.value = false
      ElMessage.success('修改成功，已同步更新关联策略组和规则')
      return
    }
  } else {
    newGroups.push(cleanedObj)
  }

  emit('update', 'proxy-groups', newGroups)
  dialogVisible.value = false
  ElMessage.success(isEdit.value ? '修改成功' : '添加成功')
}

const deleteGroup = (index: number) => {
  const newGroups = proxyGroups.value.filter((_, i) => i !== index)
  emit('update', 'proxy-groups', newGroups)
  ElMessage.success('删除成功')
}
</script>

<style scoped>
.proxy-group-table {
  width: 100%;
}
.table-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}
.source-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.proxy-count {
  font-size: 13px;
  color: #606266;
}
.filter-tag {
  font-family: Consolas, Monaco, monospace;
}
.form-hint {
  margin-left: 10px;
  font-size: 12px;
  color: #909399;
}
.preset-chips {
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.chip-label {
  font-size: 12px;
  color: #909399;
}
.clickable-chip {
  cursor: pointer;
}
.proxy-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 0;
  max-height: calc(100vh - 180px);
  overflow: auto;
}
</style>
