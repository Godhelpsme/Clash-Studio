<template>
  <div
    id="app"
    v-loading.fullscreen.lock="loadingStore.isLoading"
    :element-loading-text="loadingText"
    element-loading-background="rgba(255, 255, 255, 0.75)"
  >
    <el-container style="height: 100vh">
      <el-header style="padding: 0" v-if="$route.path !== '/login'">
        <div class="header">
          <div class="brand-nav">
            <h1 class="title" @click="router.push('/')">
              <el-icon style="margin-right: 8px"><Connection /></el-icon>
              Clash Studio
            </h1>

            <nav class="nav-links">
              <router-link to="/" class="nav-item" :class="{ active: $route.path === '/' || $route.path === '/editor' }">
                配置工作台
              </router-link>
              <router-link to="/templates" class="nav-item" :class="{ active: $route.path === '/templates' }">
                多内核模板中心
              </router-link>
              <router-link to="/rulesets" class="nav-item" :class="{ active: $route.path === '/rulesets' }">
                规则集管理
              </router-link>
              <router-link to="/backup" class="nav-item" :class="{ active: $route.path === '/backup' }">
                备份与存储
              </router-link>
            </nav>
          </div>

          <div class="header-right">
            <el-button size="small" class="nav-btn" :icon="Cpu" @click="openMihomoDialog">
              Mihomo 联动
            </el-button>
            <el-button size="small" class="nav-btn" :icon="Key" @click="openSubTokenDialog">
              订阅分发令牌
            </el-button>
            <el-button
              v-if="showLogout"
              size="small"
              :icon="SwitchButton"
              @click="handleLogout"
              class="nav-btn"
            >
              退出登录
            </el-button>
          </div>
        </div>
      </el-header>
      <el-main style="padding: 0">
        <router-view />
      </el-main>
    </el-container>

    <!-- 订阅分发 Token 管理弹窗 -->
    <el-dialog v-model="subDialog.visible" title="客户端订阅与规则集托管令牌 (Sub Token)" width="560px">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="独立于后台登录密码的只读订阅令牌，客户端可直接拉取配置与规则集"
        style="margin-bottom: 16px"
      />
      <el-descriptions :column="1" border>
        <el-descriptions-item label="当前 Sub Token">
          <code class="token-code">{{ subDialog.token }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="配置订阅地址格式">
          <code class="token-code">{{ origin }}/api/sub/{{ subDialog.token }}/config/&lt;文件名&gt;</code>
        </el-descriptions-item>
        <el-descriptions-item label="规则集托管格式">
          <code class="token-code">{{ origin }}/api/sub/{{ subDialog.token }}/rules/&lt;规则名&gt;</code>
        </el-descriptions-item>
      </el-descriptions>

      <template #footer>
        <el-button @click="copyToken">复制 Token</el-button>
        <el-button
          type="warning"
          :disabled="subDialog.lockedByEnv"
          :loading="subDialog.rotating"
          @click="handleRotateToken"
        >
          {{ subDialog.lockedByEnv ? '由环境变量固定' : '重置轮换令牌' }}
        </el-button>
        <el-button type="primary" @click="subDialog.visible = false">完成</el-button>
      </template>
    </el-dialog>

    <!-- Mihomo Docker / External Controller 热重载联动配置弹窗 -->
    <el-dialog v-model="mihomoDialog.visible" title="Mihomo 容器 / 内核热重载联动设置" width="600px">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="连接 Mihomo 的 external-controller 接口（默认 9090），实现保存配置后一键无缝热重载"
        style="margin-bottom: 16px"
      />

      <el-form :model="mihomoForm" label-width="145px">
        <el-form-item label="Controller 地址">
          <el-input
            v-model="mihomoForm.controllerUrl"
            placeholder="同组 Docker 填 http://mihomo:9090，本机填 http://127.0.0.1:9090"
            clearable
          />
        </el-form-item>

        <el-form-item label="API Secret 密钥">
          <div style="display: flex; gap: 8px; width: 100%">
            <el-input
              v-model="mihomoForm.secret"
              type="password"
              show-password
              :placeholder="mihomoForm.hasSecret ? '已保存密钥（留空保持不变，输入新值覆盖）' : '若 Mihomo 配置了 secret 请填写，未配置留空'"
            />
            <el-button v-if="mihomoForm.hasSecret" type="danger" plain @click="clearMihomoSecret">
              清空密钥
            </el-button>
          </div>
        </el-form-item>

        <el-form-item label="热重载方式">
          <el-radio-group v-model="mihomoForm.reloadMode">
            <el-radio-button value="path">共享目录路径重载 (推荐 Docker 共享卷)</el-radio-button>
            <el-radio-button value="payload">HTTP 内容推送 (跨机无共享卷)</el-radio-button>
          </el-radio-group>
        </el-form-item>

        <el-form-item v-if="mihomoForm.reloadMode === 'path'" label="Mihomo 容器配置目录">
          <el-input
            v-model="mihomoForm.mihomoConfigDir"
            placeholder="/root/.config/mihomo"
          />
        </el-form-item>

        <el-form-item label="保存后自动热重载">
          <el-switch v-model="mihomoForm.autoReload" />
          <span style="margin-left: 10px; font-size: 12px; color: #909399">
            开启后每次保存 Mihomo YAML 配置将自动通知内核热重载生效
          </span>
        </el-form-item>
      </el-form>

      <el-alert
        v-if="mihomoDialog.testResult"
        :type="mihomoDialog.testResult.ok ? 'success' : 'error'"
        :title="mihomoDialog.testResult.text"
        :closable="false"
        show-icon
        style="margin-top: 8px"
      />

      <template #footer>
        <el-button :loading="mihomoDialog.testing" @click="handleTestMihomo">
          测试连接
        </el-button>
        <el-button @click="mihomoDialog.visible = false">取消</el-button>
        <el-button type="primary" :loading="mihomoDialog.saving" @click="handleSaveMihomo">
          保存联动配置
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { SwitchButton, Key, Cpu } from '@element-plus/icons-vue'
import axios from 'axios'
import { studioAPI } from '@/api'
import { useLoadingStore } from '@/stores/loading'
import { EventBus } from '@/utils/event-bus'

const router = useRouter()
const authEnabled = ref(false)
const origin = computed(() => window.location.origin)

const subDialog = reactive({
  visible: false,
  token: '',
  lockedByEnv: false,
  rotating: false
})

const mihomoDialog = reactive({
  visible: false,
  testing: false,
  saving: false,
  testResult: null
})

const mihomoForm = reactive({
  controllerUrl: '',
  secret: '',
  clearSecret: false,
  hasSecret: false,
  mihomoConfigDir: '/root/.config/mihomo',
  reloadMode: 'path',
  autoReload: false
})

const loadingStore = useLoadingStore()
const loadingText = computed(() => {
  const base = loadingStore.message || '处理中...'
  if (typeof loadingStore.progress === 'number') return `${base}（${loadingStore.progress}%）`
  return base
})

const showLogout = computed(() => authEnabled.value)

const checkAuthStatus = async () => {
  try {
    const response = await axios.get('/api/auth/status')
    authEnabled.value = response.data.authEnabled
  } catch {
    authEnabled.value = false
  }
}

const openSubTokenDialog = async () => {
  try {
    const res = await studioAPI.getSubToken()
    subDialog.token = res.token
    subDialog.lockedByEnv = res.lockedByEnv
    subDialog.visible = true
  } catch (err) {
    ElMessage.error('读取订阅令牌失败: ' + (err?.message || String(err)))
  }
}

const openMihomoDialog = async () => {
  mihomoDialog.testResult = null
  try {
    const res = await studioAPI.getMihomoSettings()
    const s = res.settings
    mihomoForm.controllerUrl = s.controllerUrl || ''
    mihomoForm.secret = ''
    mihomoForm.clearSecret = false
    mihomoForm.hasSecret = Boolean(s.hasSecret)
    mihomoForm.mihomoConfigDir = s.mihomoConfigDir || '/root/.config/mihomo'
    mihomoForm.reloadMode = s.reloadMode || 'path'
    mihomoForm.autoReload = Boolean(s.autoReload)
    mihomoDialog.visible = true
  } catch (err) {
    ElMessage.error('读取 Mihomo 联动配置失败: ' + (err?.message || String(err)))
  }
}

const clearMihomoSecret = () => {
  mihomoForm.secret = ''
  mihomoForm.clearSecret = true
  mihomoForm.hasSecret = false
  ElMessage.info('保存后将清空已存储的密钥')
}

const handleTestMihomo = async () => {
  mihomoDialog.testing = true
  mihomoDialog.testResult = null
  try {
    const res = await studioAPI.testMihomoConnection({
      controllerUrl: mihomoForm.controllerUrl,
      secret: mihomoForm.secret || undefined,
      clearSecret: mihomoForm.clearSecret || undefined
    })
    mihomoDialog.testResult = {
      ok: true,
      text: `连接成功！Mihomo 内核版本：${res.version}`
    }
  } catch (err) {
    const msg = err?.response?.data?.error || err?.message || String(err)
    mihomoDialog.testResult = {
      ok: false,
      text: msg
    }
  } finally {
    mihomoDialog.testing = false
  }
}

const handleSaveMihomo = async () => {
  mihomoDialog.saving = true
  try {
    const res = await studioAPI.saveMihomoSettings({
      controllerUrl: mihomoForm.controllerUrl,
      secret: mihomoForm.secret || undefined,
      clearSecret: mihomoForm.clearSecret || undefined,
      mihomoConfigDir: mihomoForm.mihomoConfigDir,
      reloadMode: mihomoForm.reloadMode,
      autoReload: mihomoForm.autoReload
    })
    mihomoForm.hasSecret = res.settings.hasSecret
    mihomoForm.secret = ''
    mihomoForm.clearSecret = false
    EventBus.emit('mihomo-settings-updated', res.settings)
    ElMessage.success('Mihomo 联动设置已保存')
    mihomoDialog.visible = false
  } catch (err) {
    const msg = err?.response?.data?.error || err?.message || String(err)
    ElMessage.error('保存失败: ' + msg)
  } finally {
    mihomoDialog.saving = false
  }
}

const copyToken = async () => {
  await navigator.clipboard.writeText(subDialog.token)
  ElMessage.success('Token 已复制')
}

const handleRotateToken = async () => {
  try {
    await ElMessageBox.confirm(
      '轮换后旧的客户端订阅链接与规则托管链接将立即失效，确定要生成新令牌吗？',
      '确认轮换令牌',
      { type: 'warning' }
    )
    subDialog.rotating = true
    const res = await studioAPI.rotateSubToken()
    subDialog.token = res.token
    ElMessage.success('订阅令牌已更新')
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('轮换失败')
    }
  } finally {
    subDialog.rotating = false
  }
}

const handleLogout = async () => {
  try {
    await axios.post('/api/auth/logout')
    ElMessage.success('已退出登录')
    router.push('/login')
  } catch {
    router.push('/login')
  }
}

onMounted(() => {
  checkAuthStatus()
  EventBus.on('open-mihomo-settings', openMihomoDialog)
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

#app {
  height: 100vh;
  overflow: hidden;
}

.header {
  height: 60px;
  background: linear-gradient(135deg, #3b5bdb 0%, #5f3dc4 100%);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
}

.brand-nav {
  display: flex;
  align-items: center;
  gap: 32px;
}

.title {
  color: white;
  font-size: 21px;
  font-weight: 700;
  display: flex;
  align-items: center;
  margin: 0;
  cursor: pointer;
}

.nav-links {
  display: flex;
  gap: 8px;
}

.nav-item {
  color: rgba(255, 255, 255, 0.82);
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;
  padding: 6px 14px;
  border-radius: 6px;
  transition: all 0.2s;
}

.nav-item:hover {
  color: white;
  background: rgba(255, 255, 255, 0.14);
}

.nav-item.active {
  color: white;
  background: rgba(255, 255, 255, 0.24);
  font-weight: 600;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.el-header {
  padding: 0 !important;
}

.el-main {
  background: #f5f7fa;
}

.nav-btn {
  background: rgba(255, 255, 255, 0.15) !important;
  color: white !important;
  border: 1px solid rgba(255, 255, 255, 0.3) !important;
}

.nav-btn:hover {
  background: rgba(255, 255, 255, 0.25) !important;
  border-color: rgba(255, 255, 255, 0.5) !important;
}

.token-code {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
  word-break: break-all;
}
</style>
