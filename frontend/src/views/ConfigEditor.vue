<template>
  <div class="config-editor">
    <div class="editor-header">
      <el-button :icon="ArrowLeft" @click="goBack">返回工作台</el-button>
      <div class="current-file">
        <el-icon><Document /></el-icon>
        <span>{{ configStore.currentFile }}</span>
        <el-tag size="small" :type="coreTagType" effect="plain">
          {{ configStore.coreType.toUpperCase() }}
        </el-tag>
      </div>

      <el-radio-group
        v-if="isMihomo"
        v-model="editorMode"
        size="small"
        @change="handleModeSwitch"
      >
        <el-radio-button value="visual">可视化编辑</el-radio-button>
        <el-radio-button value="raw">源码编辑 (保留注释)</el-radio-button>
      </el-radio-group>

      <div class="actions">
        <el-button :icon="Link" @click="copySubscriptionUrl">复制订阅直链</el-button>
        <el-button
          v-if="isMihomo"
          type="success"
          plain
          :icon="RefreshRight"
          :loading="reloadingMihomo"
          @click="triggerMihomoReload(false)"
        >
          热重载到 Mihomo
        </el-button>
        <el-button
          v-if="isMihomo && editorMode === 'visual'"
          :icon="View"
          :loading="previewing"
          @click="previewYAML"
        >
          预览YAML
        </el-button>
        <el-button
          v-if="isMihomo && editorMode === 'raw'"
          size="default"
          @click="syncVisualToRaw"
        >
          从表单覆盖生成YAML
        </el-button>
        <el-button type="primary" :icon="Check" @click="saveCurrent" :loading="saving">
          {{ editorMode === 'raw' || !isMihomo ? '保存源码' : '保存配置' }}
        </el-button>
      </div>
    </div>

    <div class="editor-content" v-loading="isMihomo && !metadata">
      <template v-if="isMihomo && editorMode === 'visual'">
        <el-tabs v-model="activeTab" v-if="metadata">
          <el-tab-pane
            v-for="category in metadata.categories"
            :key="category.id"
            :label="category.name"
            :name="category.id"
            lazy
          >
            <component
              :is="getComponentForCategory(category)"
              :category="category"
              :config="configStore.config || {}"
              @update="updateConfig"
            />
          </el-tab-pane>
        </el-tabs>
      </template>

      <div v-else class="raw-wrapper">
        <RawCodeEditor v-model="rawDraft" :core-type="configStore.coreType" />
      </div>
    </div>

    <el-dialog
      v-model="previewVisible"
      title="YAML预览"
      width="70%"
      :close-on-click-modal="false"
    >
      <el-input
        v-model="yamlPreview"
        type="textarea"
        :rows="22"
        readonly
        style="font-family: 'Consolas', 'Monaco', monospace"
      />
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft, Document, View, Check, Link, RefreshRight } from '@element-plus/icons-vue'
import yaml from 'js-yaml'
import { fileAPI, configAPI, studioAPI } from '@/api'
import { useConfigStore } from '@/stores/config'
import { useLoadingStore } from '@/stores/loading'
import { EventBus } from '@/utils/event-bus'
import { dumpYAMLAsync } from '@/utils/yaml-async'
import BasicConfigForm from '@/components/BasicConfigForm.vue'
import ProxyProviderTable from '@/components/ProxyProviderTable.vue'
import ProxyTable from '@/components/ProxyTable.vue'
import ProxyGroupTable from '@/components/ProxyGroupTable.vue'
import RuleProviderTable from '@/components/RuleProviderTable.vue'
import RuleTable from '@/components/RuleTable.vue'
import RawCodeEditor from '@/components/RawCodeEditor.vue'

const router = useRouter()
const configStore = useConfigStore()
const loadingStore = useLoadingStore()

const activeTab = ref('basic')
const metadata = ref(null)
const saving = ref(false)
const previewing = ref(false)
const previewVisible = ref(false)
const yamlPreview = ref('')

const isMihomo = computed(() => configStore.coreType === 'mihomo')
const editorMode = ref('visual')
const rawDraft = ref('')
const visualDirty = ref(false)
const reloadingMihomo = ref(false)

const triggerMihomoReload = async (isAuto = false) => {
  if (!isMihomo.value || !configStore.currentFile) return
  try {
    const settingsRes = await studioAPI.getMihomoSettings()
    const s = settingsRes.settings
    if (!s.controllerUrl) {
      if (!isAuto) {
        ElMessage.warning('请先配置 Mihomo Controller 地址')
        EventBus.emit('open-mihomo-settings')
      }
      return
    }
    if (isAuto && !s.autoReload) return

    reloadingMihomo.value = true
    const res = await studioAPI.reloadMihomo({ filename: configStore.currentFile })
    ElMessage.success(
      isAuto
        ? `已保存并自动热重载至 Mihomo (${res.targetPath || '远程推送'})`
        : `Mihomo 热重载成功！(${res.targetPath || '远程推送'})`
    )
  } catch (err) {
    const msg = err?.response?.data?.error || err?.message || String(err)
    ElMessage.warning((isAuto ? '配置已保存，但自动热重载失败: ' : 'Mihomo 热重载失败: ') + msg)
  } finally {
    reloadingMihomo.value = false
  }
}

const coreTagType = computed(() => {
  if (configStore.coreType === 'singbox') return 'warning'
  if (configStore.coreType === 'dae' || configStore.coreType === 'honk') return 'success'
  return 'primary'
})

const goBack = async () => {
  try {
    await ElMessageBox.confirm('确定要返回配置工作台吗？未保存的更改将丢失。', '确认返回', {
      confirmButtonText: '确定',
      cancelButtonText: '取消',
      type: 'warning'
    })
    router.push('/')
  } catch {
    // cancelled
  }
}

const getComponentForCategory = (category) => {
  if (category.id === 'proxy-providers') return ProxyProviderTable
  if (category.id === 'proxies') return ProxyTable
  if (category.id === 'proxy-groups') return ProxyGroupTable
  if (category.id === 'rule-providers') return RuleProviderTable
  if (category.id === 'rules') return RuleTable
  return BasicConfigForm
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const updateConfig = (key, value) => {
  if (!key || typeof key !== 'string') return
  const config = { ...(configStore.config || {}) }
  if (key.includes('.')) {
    const keys = key.split('.')
    if (keys.some((k) => !k || DANGEROUS_KEYS.has(k))) return
    let obj = config
    for (let i = 0; i < keys.length - 1; i++) {
      if (!obj[keys[i]] || typeof obj[keys[i]] !== 'object') obj[keys[i]] = {}
      obj = obj[keys[i]]
    }
    obj[keys[keys.length - 1]] = value
  } else {
    if (DANGEROUS_KEYS.has(key)) return
    config[key] = value
  }
  configStore.setConfig(config)
  visualDirty.value = true
}

const syncVisualToRaw = async () => {
  try {
    rawDraft.value = await dumpYAMLAsync(configStore.config || {}, {
      indent: 2,
      lineWidth: -1,
      noRefs: true
    })
    visualDirty.value = false
    ElMessage.success('已从当前可视化表单生成 YAML')
  } catch {
    rawDraft.value = yaml.dump(configStore.config || {}, {
      indent: 2,
      lineWidth: -1,
      noRefs: true
    })
    visualDirty.value = false
  }
}

const handleModeSwitch = async (mode) => {
  if (mode === 'raw') {
    if (visualDirty.value || !rawDraft.value) {
      await syncVisualToRaw()
    }
  } else if (mode === 'visual' && rawDraft.value.trim()) {
    try {
      const res = await configAPI.parse(rawDraft.value)
      if (res.success && res.config) {
        configStore.setConfig(res.config)
        configStore.setOriginalContent(rawDraft.value)
        visualDirty.value = false
      }
    } catch (err) {
      const msg = err?.response?.data?.error || err?.message || 'YAML 解析失败'
      ElMessage.error('源码包含 YAML 语法错误，请先修正后再切回可视化模式: ' + msg)
      editorMode.value = 'raw'
    }
  }
}

const copySubscriptionUrl = async () => {
  if (!configStore.currentFile) return
  try {
    const tokenRes = await studioAPI.getSubToken()
    const url = `${window.location.origin}/api/sub/${tokenRes.token}/config/${encodeURIComponent(configStore.currentFile)}`
    await navigator.clipboard.writeText(url)
    ElMessage.success('客户端订阅直链已复制到剪贴板！')
  } catch (err) {
    ElMessage.error('获取订阅链接失败: ' + (err?.message || String(err)))
  }
}

const normalizeIndex = (index, length) => {
  if (typeof index !== 'number' || !Number.isFinite(index)) return null
  const i = Math.trunc(index)
  if (i >= 0 && i < length) return i
  if (i >= 1 && i <= length) return i - 1
  return null
}

const locateValidationError = (err) => {
  const config = configStore.config || {}
  const proxies = Array.isArray(config.proxies) ? config.proxies : []
  const rules = Array.isArray(config.rules) ? config.rules : []

  if (err && typeof err === 'object') {
    const type = err.type
    if (type === 'proxy' || type === 'proxies') {
      const idx = normalizeIndex(err.index, proxies.length)
      if (idx == null) return null
      return {
        tab: 'proxies',
        event: 'highlight-proxy-error',
        payload: { index: idx, field: err.field, message: err.message || err.msg }
      }
    }
    if (type === 'rule' || type === 'rules') {
      const idx = normalizeIndex(err.index, rules.length)
      if (idx == null) return null
      return {
        tab: 'rules',
        event: 'highlight-rule-error',
        payload: { index: idx, field: err.field, message: err.message || err.msg }
      }
    }
  }

  const text = String(err || '').trim()
  if (!text) return null

  if (text.startsWith('代理')) {
    let idx = null
    const mIndex = text.match(/^代理\s*#(\d+)\s*:/)
    if (mIndex) idx = Number(mIndex[1]) - 1
    if (idx == null) {
      const mName = text.match(/^代理\s*"([^"]+)"\s*:/)
      if (mName) {
        const nameOrIndex = mName[1]
        idx = /^\d+$/.test(nameOrIndex)
          ? Number(nameOrIndex) - 1
          : proxies.findIndex(p => p?.name === nameOrIndex)
      }
    }
    if (idx == null || idx < 0) return null
    return {
      tab: 'proxies',
      event: 'highlight-proxy-error',
      payload: { index: idx, message: text }
    }
  }

  if (text.startsWith('规则')) {
    const mIndex = text.match(/^规则\s*#(\d+)/)
    if (!mIndex) return null
    const idx = Number(mIndex[1]) - 1
    if (idx < 0) return null
    return {
      tab: 'rules',
      event: 'highlight-rule-error',
      payload: { index: idx, field: 'rule', message: text }
    }
  }

  return null
}

const highlightByValidationError = async (err) => {
  const location = locateValidationError(err)
  if (!location) return
  activeTab.value = location.tab
  await nextTick()
  EventBus.emit(location.event, location.payload)
}

const saveRawMode = async () => {
  if (!configStore.currentFile) return
  saving.value = true
  const token = loadingStore.start('校验并保存源码中...')
  try {
    const check = await configAPI.validateRaw(rawDraft.value, configStore.coreType)
    if (!check.valid) {
      const errs = (check.errors || []).map(e => (typeof e === 'string' ? e : e.message || ''))
      await ElMessageBox.confirm(
        `校验发现 ${errs.length} 处问题：\n\n${errs.slice(0, 5).join('\n')}\n\n是否继续尝试保存？`,
        '配置校验提示',
        { confirmButtonText: '继续保存', cancelButtonText: '取消', type: 'warning' }
      )
    }

    const res = await fileAPI.saveRaw(configStore.currentFile, rawDraft.value)
    if (res.success) {
      configStore.setOriginalContent(rawDraft.value)
      if (isMihomo.value) {
        const parsed = await configAPI.parse(rawDraft.value).catch(() => null)
        if (parsed?.config) configStore.setConfig(parsed.config)
      }
      visualDirty.value = false
      ElMessage.success('源码保存成功（已完整保留原始格式与注释）')
      await triggerMihomoReload(true)
    }
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') {
      const msg = err?.response?.data?.error || err?.message || String(err)
      ElMessage.error('保存失败: ' + msg)
    }
  } finally {
    loadingStore.finish(token)
    saving.value = false
  }
}

const saveVisualMode = async () => {
  saving.value = true
  const token = loadingStore.start('验证中...')
  loadingStore.update({ token, percent: 20 })

  try {
    const validateRes = await configAPI.validate(configStore.config || {})
    loadingStore.update({ token, msg: '验证中...', percent: 50 })

    const rawErrors =
      Array.isArray(validateRes?.errorDetails) && validateRes.errorDetails.length > 0
        ? validateRes.errorDetails
        : Array.isArray(validateRes?.errors)
          ? validateRes.errors
          : []

    const rawWarnings =
      Array.isArray(validateRes?.warningDetails) && validateRes.warningDetails.length > 0
        ? validateRes.warningDetails
        : Array.isArray(validateRes?.warnings)
          ? validateRes.warnings
          : []

    const errorMessages = rawErrors.map(item =>
      typeof item === 'string' ? item : item?.message || item?.msg || JSON.stringify(item)
    )
    const warningMessages = rawWarnings.map(item =>
      typeof item === 'string' ? item : item?.message || item?.msg || JSON.stringify(item)
    )

    if (rawErrors.length > 0) {
      await highlightByValidationError(rawErrors[0])
      await ElMessageBox.confirm(
        `配置验证发现 ${rawErrors.length} 个错误：\n\n${errorMessages.slice(0, 5).join('\n')}${rawErrors.length > 5 ? '\n...' : ''}\n\n是否仍要保存？`,
        '配置验证失败',
        { confirmButtonText: '仍要保存', cancelButtonText: '取消', type: 'error' }
      )
    } else if (rawWarnings.length > 0) {
      await ElMessageBox.confirm(
        `配置验证发现 ${rawWarnings.length} 个提示：\n\n${warningMessages.slice(0, 3).join('\n')}${rawWarnings.length > 3 ? '\n...' : ''}\n\n是否继续保存？`,
        '配置验证提示',
        { confirmButtonText: '继续保存', cancelButtonText: '取消', type: 'warning' }
      )
    }

    loadingStore.update({ token, msg: '保存中...', percent: 70 })
    const res = await fileAPI.save(configStore.currentFile, configStore.config || {})

    if (res.success) {
      visualDirty.value = false
      rawDraft.value = await dumpYAMLAsync(configStore.config || {}, {
        indent: 2,
        lineWidth: -1,
        noRefs: true
      }).catch(() => '')
      configStore.setOriginalContent(rawDraft.value)
      loadingStore.update({ token, msg: '保存完成', percent: 100 })
      ElMessage.success('保存成功')
      await triggerMihomoReload(true)
    } else {
      ElMessage.error('保存失败: ' + (res.error || '未知错误'))
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      const msg = error?.response?.data?.error || error?.message || String(error)
      ElMessage.error('保存失败: ' + msg)
    }
  } finally {
    loadingStore.finish(token)
    saving.value = false
  }
}

const saveCurrent = () => {
  if (!isMihomo.value || editorMode.value === 'raw') {
    return saveRawMode()
  }
  return saveVisualMode()
}

const previewYAML = async () => {
  const token = loadingStore.start('生成YAML中...')
  loadingStore.update({ token, percent: 10 })
  previewing.value = true

  try {
    await nextTick()
    try {
      yamlPreview.value = await dumpYAMLAsync(configStore.config || {}, {
        indent: 2,
        lineWidth: -1,
        noRefs: true
      })
    } catch {
      yamlPreview.value = yaml.dump(configStore.config || {}, {
        indent: 2,
        lineWidth: -1,
        noRefs: true
      })
    }
    loadingStore.update({ token, percent: 100 })
    previewVisible.value = true
  } catch (error) {
    ElMessage.error('生成YAML失败: ' + (error?.message || String(error)))
  } finally {
    loadingStore.finish(token)
    previewing.value = false
  }
}

const loadMetadata = async () => {
  try {
    const response = await fetch('/config-metadata.json')
    metadata.value = await response.json()
    configStore.setMetadata(metadata.value)
  } catch {
    ElMessage.error('加载配置元数据失败')
  }
}

onMounted(() => {
  if (!configStore.currentFile) {
    router.push('/')
    return
  }
  rawDraft.value = configStore.originalContent || ''
  editorMode.value = isMihomo.value ? 'visual' : 'raw'
  if (isMihomo.value) {
    loadMetadata()
  }
})
</script>

<style scoped>
.config-editor {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.editor-header {
  min-height: 64px;
  background: white;
  border-bottom: 1px solid #e4e7ed;
  display: flex;
  align-items: center;
  padding: 8px 24px;
  gap: 16px;
  flex-wrap: wrap;
}

.current-file {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 600;
  color: #303133;
}

.actions {
  display: flex;
  gap: 10px;
}

.editor-content {
  flex: 1;
  overflow: auto;
  padding: 20px 24px;
  background: #f5f7fa;
}

.editor-content :deep(.el-tabs) {
  background: white;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}

.editor-content :deep(.el-tabs__content) {
  padding: 16px 0;
}

.raw-wrapper {
  background: white;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
}
</style>
