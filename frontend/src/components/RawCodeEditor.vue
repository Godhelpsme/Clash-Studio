<template>
  <div class="raw-code-editor">
    <div class="code-toolbar">
      <div class="toolbar-left">
        <el-tag type="primary" effect="dark">{{ coreBadge }}</el-tag>
        <span class="stats-text">{{ lineCount }} 行 ｜ {{ modelValue.length }} 字符</span>
      </div>
      <div class="toolbar-right">
        <el-button v-if="coreType === 'singbox'" size="small" @click="formatJson">
          格式化 JSON
        </el-button>
        <el-button size="small" :loading="validating" @click="runValidate">
          校验语法与结构
        </el-button>
        <el-button size="small" @click="copyContent">复制全文</el-button>
      </div>
    </div>

    <el-alert
      v-if="validationBanner"
      :type="validationBanner.type"
      :title="validationBanner.title"
      :description="validationBanner.detail"
      show-icon
      closable
      style="margin-bottom: 12px"
      @close="validationBanner = null"
    />

    <el-input
      :model-value="modelValue"
      @update:model-value="$emit('update:modelValue', $event)"
      type="textarea"
      :rows="26"
      spellcheck="false"
      class="code-textarea"
      placeholder="在此编辑配置源码（保存源码将完整保留原始注释与锚点）..."
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { configAPI } from '@/api'
import type { ClashCoreType } from '@/types/clash-config'

const props = defineProps<{
  modelValue: string
  coreType: ClashCoreType
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', val: string): void
}>()

const validating = ref(false)
const validationBanner = ref<{
  type: 'success' | 'warning' | 'error'
  title: string
  detail?: string
} | null>(null)

const coreBadge = computed(() => {
  if (props.coreType === 'singbox') return 'sing-box JSON'
  if (props.coreType === 'honk') return 'honk eBPF DSL'
  if (props.coreType === 'dae') return 'dae eBPF DSL'
  return 'Mihomo / Clash YAML'
})

const lineCount = computed(() => (props.modelValue ? props.modelValue.split(/\r?\n/).length : 0))

const formatJson = () => {
  try {
    const parsed = JSON.parse(props.modelValue)
    emit('update:modelValue', JSON.stringify(parsed, null, 2))
    ElMessage.success('JSON 已格式化')
  } catch (err: unknown) {
    ElMessage.error('JSON 语法有误，无法格式化: ' + (err instanceof Error ? err.message : String(err)))
  }
}

const runValidate = async () => {
  if (!props.modelValue.trim()) {
    ElMessage.warning('配置内容为空')
    return
  }
  validating.value = true
  try {
    const res = await configAPI.validateRaw(props.modelValue, props.coreType)
    const errList = (res.errors || []).map(e => (typeof e === 'string' ? e : e.message || e.msg || ''))
    const warnList = (res.warnings || []).map(w => (typeof w === 'string' ? w : w.message || w.msg || ''))

    if (res.valid) {
      validationBanner.value = {
        type: warnList.length > 0 ? 'warning' : 'success',
        title:
          warnList.length > 0
            ? `语法校验通过，但有 ${warnList.length} 条提示`
            : '语法与核心结构校验通过！',
        detail: warnList.slice(0, 4).join('；')
      }
    } else {
      validationBanner.value = {
        type: 'error',
        title: `发现 ${errList.length} 处错误`,
        detail: errList.slice(0, 5).join('；')
      }
    }
  } catch (err: unknown) {
    ElMessage.error('校验请求失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    validating.value = false
  }
}

const copyContent = async () => {
  try {
    await navigator.clipboard.writeText(props.modelValue)
    ElMessage.success('已复制到剪贴板')
  } catch {
    ElMessage.warning('复制失败，请手动全选复制')
  }
}
</script>

<style scoped>
.raw-code-editor {
  display: flex;
  flex-direction: column;
}
.code-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  padding: 8px 12px;
  background: #f8fafc;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
}
.toolbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.toolbar-right {
  display: flex;
  gap: 8px;
}
.stats-text {
  font-size: 12px;
  color: #606266;
}
.code-textarea :deep(textarea) {
  font-family: 'JetBrains Mono', Consolas, Monaco, 'Courier New', monospace;
  font-size: 13px;
  line-height: 1.55;
  background: #1e1e2e;
  color: #cdd6f4;
  border-radius: 8px;
  padding: 14px;
}
</style>
