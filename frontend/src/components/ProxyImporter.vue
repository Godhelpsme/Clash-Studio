<template>
  <el-dialog v-model="visible" title="导入代理节点（分享链接 / Base64 / 远程订阅）" width="660px" @open="resetForm">
    <el-tabs v-model="mode">
      <el-tab-pane label="粘贴分享链接 / Base64 / YAML" name="paste">
        <el-input
          v-model="inputText"
          type="textarea"
          :rows="10"
          placeholder="支持三种粘贴格式：&#10;1. 节点分享链接（每行一个：vless:// vmess:// ss:// ssr:// trojan:// hy2:// hysteria:// tuic://）&#10;2. Base64 编码的订阅文本&#10;3. Clash / Mihomo YAML 订阅片段（含 proxies:）"
        />
      </el-tab-pane>

      <el-tab-pane label="远程订阅 URL 拉取解析" name="remote">
        <el-form label-width="105px" style="margin-top: 8px">
          <el-form-item label="机场订阅 URL" required>
            <el-input
              v-model="remoteUrl"
              placeholder="https://example.com/api/v1/client/subscribe?token=..."
              clearable
            />
          </el-form-item>
          <el-form-item label="User-Agent">
            <el-input
              v-model="userAgent"
              placeholder="clash.meta/v1.19.10 ClashStudio/1.0"
            />
          </el-form-item>
        </el-form>

        <el-alert
          v-if="remoteUserInfo"
          type="info"
          :closable="false"
          show-icon
          style="margin-top: 8px"
        >
          <template #title>
            订阅流量信息：已用 {{ formatTraffic((remoteUserInfo.upload || 0) + (remoteUserInfo.download || 0)) }}
            / 总计 {{ formatTraffic(remoteUserInfo.total || 0) }}
            <span v-if="remoteUserInfo.expire">
              ｜ 到期：{{ new Date(Number(remoteUserInfo.expire) * 1000).toLocaleDateString('zh-CN') }}
            </span>
          </template>
        </el-alert>
      </el-tab-pane>
    </el-tabs>

    <div v-if="lastResult" class="result-info">
      <el-alert
        v-if="lastResult.proxies.length > 0"
        type="success"
        :closable="false"
        show-icon
      >
        成功解析并导入 {{ lastResult.proxies.length }} 个代理节点
        <span v-if="lastResult.format">（识别格式：{{ lastResult.format }}）</span>
      </el-alert>
      <el-alert
        v-if="lastResult.errors.length > 0"
        type="warning"
        :closable="false"
        show-icon
        class="mt-2"
      >
        <template #default>
          <div>{{ lastResult.errors.length }} 条记录解析出现提示：</div>
          <div class="error-list">
            <div v-for="(err, idx) in lastResult.errors.slice(0, 3)" :key="idx">
              {{ typeof err === 'string' ? err : `第 ${err.line || idx + 1} 行: ${err.error}` }}
            </div>
          </div>
        </template>
      </el-alert>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button type="primary" @click="handleImport" :loading="loading">
        {{ mode === 'remote' ? '拉取并导入节点' : '解析并导入节点' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { parseBatchProxyLinks } from '@/vendor/proxy-converter-core/index.js'
import { studioAPI } from '@/api'
import { useConfigStore } from '@/stores/config'
import type { ClashProxy } from '@/types/clash-config'
import type { SubscriptionUserInfo } from '@/types/api'

const props = defineProps<{
  visible: boolean
}>()
const emit = defineEmits<{
  (e: 'update:visible', val: boolean): void
}>()

const visible = computed({
  get: () => props.visible,
  set: (value: boolean) => emit('update:visible', value)
})

const mode = ref<'paste' | 'remote'>('paste')
const inputText = ref('')
const remoteUrl = ref('')
const userAgent = ref('clash.meta/v1.19.10 ClashStudio/1.0')
const loading = ref(false)
const remoteUserInfo = ref<SubscriptionUserInfo | null>(null)
const lastResult = ref<{
  format?: string
  proxies: ClashProxy[]
  errors: Array<string | { line?: number; error?: string }>
} | null>(null)

const configStore = useConfigStore()

const resetForm = () => {
  inputText.value = ''
  lastResult.value = null
  remoteUserInfo.value = null
  loading.value = false
}

const formatTraffic = (bytes: number) => {
  if (!bytes || bytes <= 0) return '0 B'
  const gb = bytes / (1024 * 1024 * 1024)
  if (gb >= 1) return `${gb.toFixed(2)} GB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

const handleImport = async () => {
  if (mode.value === 'remote') {
    const url = remoteUrl.value.trim()
    if (!url) {
      ElMessage.warning('请输入远程订阅 URL')
      return
    }
    loading.value = true
    try {
      const res = await studioAPI.fetchRemoteSub(url, {
        userAgent: userAgent.value.trim() || undefined
      })
      remoteUserInfo.value = res.userInfo || null
      lastResult.value = {
        format: res.format,
        proxies: res.proxies || [],
        errors: res.errors || []
      }
      if (res.proxies && res.proxies.length > 0) {
        configStore.addProxies(res.proxies)
        ElMessage.success(`成功从远程订阅拉取并导入 ${res.proxies.length} 个节点`)
      } else {
        ElMessage.warning('远程订阅未解析出可用节点')
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
        || (err instanceof Error ? err.message : String(err))
      ElMessage.error('远程订阅拉取失败: ' + msg)
    } finally {
      loading.value = false
    }
    return
  }

  const raw = inputText.value.trim()
  if (!raw) {
    ElMessage.warning('请粘贴节点分享链接、Base64 订阅或 YAML 片段')
    return
  }

  loading.value = true
  try {
    // 若每行直接是 :// 链接，走纯前端零延迟解析；否则（Base64 / YAML）调用后端统一解析器
    const directLines = raw.split(/\r?\n/).filter(l => l.trim().includes('://'))
    if (directLines.length > 0 && !raw.includes('proxies:')) {
      const result = parseBatchProxyLinks(directLines)
      lastResult.value = {
        format: 'share-links',
        proxies: result.proxies,
        errors: result.errors
      }
    } else {
      const res = await studioAPI.parsePayload(raw, 'mihomo')
      lastResult.value = {
        format: res.format,
        proxies: res.proxies || [],
        errors: (res.errors as Array<string | { line?: number; error?: string }>) || []
      }
    }

    if (lastResult.value.proxies.length > 0) {
      configStore.addProxies(lastResult.value.proxies)
      ElMessage.success(`成功导入 ${lastResult.value.proxies.length} 个代理节点`)
      if (lastResult.value.errors.length === 0) {
        visible.value = false
      }
    } else {
      ElMessage.warning('未能识别出有效的代理节点，请检查输入格式')
    }
  } catch (err: unknown) {
    ElMessage.error('导入失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.result-info {
  margin-top: 16px;
}
.mt-2 {
  margin-top: 8px;
}
.error-list {
  margin-top: 6px;
  font-size: 12px;
}
</style>
