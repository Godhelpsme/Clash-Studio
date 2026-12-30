<template>
  <div class="ruleset-manager">
    <div class="ruleset-layout">
      <!-- 左侧规则集列表 -->
      <el-card class="sidebar-card" shadow="never">
        <template #header>
          <div class="sidebar-header">
            <span>本地规则集 (rules/)</span>
            <el-button type="primary" size="small" :icon="Plus" @click="openNewDialog">
              新建
            </el-button>
          </div>
        </template>

        <div v-loading="listLoading" class="ruleset-list">
          <div
            v-for="item in rulesets"
            :key="item.name"
            class="ruleset-item"
            :class="{ active: currentFilename === item.name }"
            @click="selectRuleset(item.name)"
          >
            <div class="item-main">
              <span class="item-name">{{ item.name }}</span>
              <el-tag size="small" :type="item.name.endsWith('.json') ? 'warning' : 'primary'">
                {{ item.ruleCount }} 条
              </el-tag>
            </div>
            <div class="item-sub">
              <span>{{ item.name.endsWith('.json') ? 'sing-box JSON' : 'Mihomo / Clash List' }}</span>
            </div>
          </div>
        </div>
      </el-card>

      <!-- 右侧规则编辑器 -->
      <el-card class="editor-card" shadow="never">
        <template #header>
          <div class="editor-header" v-if="currentFilename">
            <div class="header-title">
              <strong>{{ currentFilename }}</strong>
              <el-tag size="small" type="success" style="margin-left: 10px">
                有效条目: {{ liveRuleCount }}
              </el-tag>
            </div>
            <div class="header-actions">
              <el-button size="small" :icon="Link" @click="copyHostedUrl">
                复制托管直链
              </el-button>
              <el-button
                v-if="!currentFilename.endsWith('.json')"
                size="small"
                @click="copyMihomoSnippet"
              >
                复制 Mihomo 引用片段
              </el-button>
              <el-button size="small" type="danger" plain @click="handleDelete">
                删除
              </el-button>
              <el-button type="primary" size="small" :loading="saving" @click="handleSave">
                保存修改
              </el-button>
            </div>
          </div>
          <div v-else>请选择左侧规则集文件</div>
        </template>

        <div v-if="currentFilename" v-loading="reading">
          <el-alert
            type="info"
            :closable="false"
            show-icon
            style="margin-bottom: 12px"
          >
            <template #title>
              客户端订阅托管地址：<code class="url-code">{{ currentHostedUrl }}</code>
            </template>
          </el-alert>

          <el-input
            v-model="editorContent"
            type="textarea"
            :rows="24"
            spellcheck="false"
            class="rule-textarea"
            placeholder="每行一条规则，例如 DOMAIN-SUFFIX,example.com 或 sing-box rule-set JSON..."
          />
        </div>
        <el-empty v-else description="从左侧选择或新建规则集（支持 .list / .json / .yaml）" />
      </el-card>
    </div>

    <el-dialog v-model="newDialogVisible" title="新建规则集文件" width="460px">
      <el-form :model="newForm" label-width="95px">
        <el-form-item label="文件名称" required>
          <el-input v-model="newForm.filename" placeholder="例如：custom-direct.list 或 my-srs.json" />
        </el-form-item>
        <el-form-item label="初始模板">
          <el-radio-group v-model="newForm.preset">
            <el-radio value="list">Mihomo .list 文本</el-radio>
            <el-radio value="json">sing-box .json 规则源</el-radio>
          </el-radio-group>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="newDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="createNewRuleset">创建</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Link } from '@element-plus/icons-vue'
import { studioAPI } from '@/api'
import type { RulesetItem } from '@/types/api'

const rulesets = ref<RulesetItem[]>([])
const listLoading = ref(false)
const reading = ref(false)
const saving = ref(false)

const currentFilename = ref('')
const editorContent = ref('')
const subToken = ref('')

const newDialogVisible = ref(false)
const newForm = reactive({
  filename: '',
  preset: 'list' as 'list' | 'json'
})

const currentHostedUrl = computed(() => {
  if (!currentFilename.value || !subToken.value) return ''
  return `${window.location.origin}/api/sub/${subToken.value}/rules/${encodeURIComponent(currentFilename.value)}`
})

const liveRuleCount = computed(() => {
  if (!currentFilename.value) return 0
  if (currentFilename.value.endsWith('.json')) {
    try {
      const obj = JSON.parse(editorContent.value)
      if (!Array.isArray(obj?.rules)) return 0
      let count = 0
      for (const r of obj.rules) {
        if (r && typeof r === 'object') {
          for (const v of Object.values(r)) {
            if (Array.isArray(v)) count += v.length
            else if (typeof v === 'string') count += 1
          }
        }
      }
      return count
    } catch {
      return 0
    }
  }
  return editorContent.value
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#') && l !== 'payload:').length
})

const loadList = async () => {
  listLoading.value = true
  try {
    const [res, tokenRes] = await Promise.all([
      studioAPI.listRulesets(),
      studioAPI.getSubToken()
    ])
    rulesets.value = res.rulesets || []
    subToken.value = tokenRes.token
    if (!currentFilename.value && rulesets.value.length > 0) {
      await selectRuleset(rulesets.value[0].name)
    }
  } catch (err: unknown) {
    ElMessage.error('加载规则集失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    listLoading.value = false
  }
}

const selectRuleset = async (filename: string) => {
  currentFilename.value = filename
  reading.value = true
  try {
    const res = await studioAPI.readRuleset(filename)
    editorContent.value = res.content
  } catch (err: unknown) {
    ElMessage.error('读取规则集失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    reading.value = false
  }
}

const handleSave = async () => {
  if (!currentFilename.value) return
  saving.value = true
  try {
    await studioAPI.saveRuleset(currentFilename.value, editorContent.value)
    ElMessage.success('规则集已保存（原文件已自动备份）')
    await loadList()
  } catch (err: unknown) {
    const msg =
      (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
      (err instanceof Error ? err.message : String(err))
    ElMessage.error('保存失败: ' + msg)
  } finally {
    saving.value = false
  }
}

const handleDelete = async () => {
  if (!currentFilename.value) return
  try {
    await ElMessageBox.confirm(`确认删除规则集 "${currentFilename.value}" 吗？`, '确认删除', {
      type: 'warning'
    })
    await studioAPI.deleteRuleset(currentFilename.value)
    ElMessage.success('已删除')
    currentFilename.value = ''
    editorContent.value = ''
    await loadList()
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('删除失败')
    }
  }
}

const copyHostedUrl = async () => {
  if (!currentHostedUrl.value) return
  await navigator.clipboard.writeText(currentHostedUrl.value)
  ElMessage.success('规则集托管直链已复制')
}

const copyMihomoSnippet = async () => {
  if (!currentFilename.value) return
  const key = currentFilename.value.replace(/\.(list|yaml|yml)$/i, '').replace(/[^a-zA-Z0-9_!-]/g, '_')
  const behavior = currentFilename.value.includes('fakeipfilter') ? 'domain' : 'classical'
  const format = currentFilename.value.endsWith('.list') ? 'text' : 'yaml'
  const snippet = `  ${key}:\n    type: http\n    behavior: ${behavior}\n    format: ${format}\n    interval: 86400\n    url: "${currentHostedUrl.value}"`
  await navigator.clipboard.writeText(snippet)
  ElMessage.success('Mihomo rule-providers 配置片段已复制')
}

const openNewDialog = () => {
  newForm.filename = ''
  newForm.preset = 'list'
  newDialogVisible.value = true
}

const createNewRuleset = async () => {
  let name = newForm.filename.trim()
  if (!name) {
    ElMessage.warning('请输入文件名')
    return
  }
  if (!/\.(list|json|yaml|yml)$/i.test(name)) {
    name += newForm.preset === 'json' ? '.json' : '.list'
  }
  const initialContent = name.endsWith('.json')
    ? JSON.stringify({ version: 2, rules: [{ domain_suffix: ['example.com'] }] }, null, 2)
    : '# 自定义规则列表\nDOMAIN-SUFFIX,example.com\n'

  try {
    await studioAPI.saveRuleset(name, initialContent)
    newDialogVisible.value = false
    await loadList()
    await selectRuleset(name)
    ElMessage.success(`规则集 ${name} 已创建`)
  } catch (err: unknown) {
    const msg =
      (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
      (err instanceof Error ? err.message : String(err))
    ElMessage.error('创建失败: ' + msg)
  }
}

onMounted(() => {
  loadList()
})
</script>

<style scoped>
.ruleset-manager {
  max-width: 1280px;
  margin: 0 auto;
  padding: 20px 24px;
  height: calc(100vh - 60px);
  overflow: auto;
}
.ruleset-layout {
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: 16px;
  min-height: calc(100vh - 110px);
}
.sidebar-header,
.editor-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.header-actions {
  display: flex;
  gap: 8px;
}
.ruleset-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ruleset-item {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid #ebeef5;
  cursor: pointer;
  transition: all 0.2s;
}
.ruleset-item:hover {
  border-color: #c6e2ff;
  background: #f5f9ff;
}
.ruleset-item.active {
  border-color: #409eff;
  background: #ecf5ff;
}
.item-main {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 600;
  font-size: 13px;
}
.item-sub {
  margin-top: 4px;
  font-size: 11px;
  color: #909399;
}
.url-code {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
  color: #1d4ed8;
}
.rule-textarea :deep(textarea) {
  font-family: 'JetBrains Mono', Consolas, Monaco, monospace;
  font-size: 13px;
  line-height: 1.5;
  background: #1e1e2e;
  color: #cdd6f4;
  padding: 12px;
}
</style>
