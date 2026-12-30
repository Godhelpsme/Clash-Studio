<template>
  <div class="file-selector">
    <el-card class="selector-card">
      <template #header>
        <div class="card-header">
          <div class="header-left">
            <el-icon style="margin-right: 8px"><Folder /></el-icon>
            <span>多内核配置工作台 (Mihomo / sing-box / dae / honk)</span>
          </div>
          <div class="header-actions">
            <el-button type="success" plain @click="router.push('/templates')">
              从多内核模板一键生成
            </el-button>
            <el-button type="primary" :icon="Plus" @click="newDialogVisible = true">
              新建空白配置
            </el-button>
          </div>
        </div>
      </template>

      <el-tabs v-model="activeTab">
        <el-tab-pane label="服务器配置文件 (configs/)" name="server">
          <div class="server-files">
            <div class="toolbar">
              <el-button
                :icon="Refresh"
                @click="loadFiles"
                :loading="loading"
              >
                刷新列表
              </el-button>
              <span class="sub-tip">
                点击“订阅直链”即可复制带独立 Token 的 URL 到 Clash Verge / Mihomo / sing-box / dae 客户端订阅
              </span>
            </div>

            <el-table
              :data="files"
              v-loading="loading"
              @row-click="selectFile"
              highlight-current-row
              style="width: 100%"
              empty-text="暂无配置文件，可点击右上角从模板一键生成或上传配置"
            >
              <el-table-column prop="name" label="文件名" min-width="220">
                <template #default="{ row }">
                  <strong>{{ row.name }}</strong>
                </template>
              </el-table-column>
              <el-table-column label="内核类型" width="130">
                <template #default="{ row }">
                  <el-tag size="small" :type="coreBadgeType(row.coreType)">
                    {{ (row.coreType || 'mihomo').toUpperCase() }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="size" label="大小" width="110">
                <template #default="{ row }">
                  {{ formatSize(row.size) }}
                </template>
              </el-table-column>
              <el-table-column prop="modified" label="修改时间" width="185">
                <template #default="{ row }">
                  {{ formatDate(row.modified) }}
                </template>
              </el-table-column>
              <el-table-column label="操作" width="350" fixed="right">
                <template #default="{ row }">
                  <el-button
                    type="primary"
                    size="small"
                    @click.stop="selectFile(row)"
                  >
                    编辑
                  </el-button>
                  <el-button
                    v-if="(row.coreType || 'mihomo') === 'mihomo'"
                    type="warning"
                    plain
                    size="small"
                    @click.stop="applyToMihomo(row)"
                  >
                    热重载
                  </el-button>
                  <el-button
                    type="success"
                    plain
                    size="small"
                    @click.stop="copySubLink(row)"
                  >
                    订阅直链
                  </el-button>
                  <el-button
                    size="small"
                    @click.stop="downloadFile(row)"
                  >
                    下载
                  </el-button>
                  <el-button
                    type="danger"
                    size="small"
                    @click.stop="deleteFile(row)"
                  >
                    删除
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-tab-pane>

        <el-tab-pane label="上传本地配置文件" name="upload">
          <div class="upload-section">
            <el-upload
              drag
              :auto-upload="false"
              :on-change="handleFileChange"
              :limit="1"
              accept=".yaml,.yml,.json,.dae"
            >
              <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
              <div class="el-upload__text">
                拖拽配置文件到此处或<em>点击上传</em>
              </div>
              <template #tip>
                <div class="el-upload__tip">
                  支持 Mihomo (.yaml / .yml)、sing-box (.json) 及 dae / honk (.dae) 配置文件
                </div>
              </template>
            </el-upload>

            <el-button
              type="primary"
              @click="uploadFile"
              :disabled="!selectedUploadFile"
              :loading="uploading"
              style="margin-top: 16px"
            >
              上传并进入编辑器
            </el-button>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <!-- 新建空白配置对话框 -->
    <el-dialog v-model="newDialogVisible" title="新建配置文件" width="460px">
      <el-form :model="newFileForm" label-width="95px">
        <el-form-item label="目标内核">
          <el-select v-model="newFileForm.coreType" style="width: 100%" @change="onNewCoreChange">
            <el-option label="Mihomo / Clash (.yaml)" value="mihomo" />
            <el-option label="sing-box (.json)" value="singbox" />
            <el-option label="dae (.dae)" value="dae" />
          </el-select>
        </el-form-item>
        <el-form-item label="文件名" required>
          <el-input v-model="newFileForm.filename" placeholder="例如：my-config.yaml" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="newDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="createNewConfig">创建并编辑</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Folder, Refresh, UploadFilled, Plus } from '@element-plus/icons-vue'
import { fileAPI, studioAPI } from '@/api'
import { useConfigStore } from '@/stores/config'
import { useLoadingStore } from '@/stores/loading'
import { EventBus } from '@/utils/event-bus'

const router = useRouter()
const configStore = useConfigStore()
const loadingStore = useLoadingStore()

const activeTab = ref('server')
const files = ref([])
const loading = ref(false)
const uploading = ref(false)
const selectedUploadFile = ref(null)
const subToken = ref('')

const newDialogVisible = ref(false)
const newFileForm = reactive({
  coreType: 'mihomo',
  filename: 'new-mihomo.yaml'
})

const coreBadgeType = (core) => {
  if (core === 'singbox') return 'warning'
  if (core === 'dae' || core === 'honk') return 'success'
  return 'primary'
}

const onNewCoreChange = (core) => {
  if (core === 'singbox') newFileForm.filename = 'new-singbox.json'
  else if (core === 'dae') newFileForm.filename = 'new-config.dae'
  else newFileForm.filename = 'new-mihomo.yaml'
}

const loadFiles = async () => {
  loading.value = true
  const token = loadingStore.start('加载配置列表中...')
  loadingStore.update({ token, percent: null })

  try {
    const [res, tokenRes] = await Promise.all([
      fileAPI.list(),
      studioAPI.getSubToken().catch(() => ({ token: '' }))
    ])
    if (res.success) {
      files.value = res.files
    } else {
      ElMessage.error('加载文件列表失败: ' + (res.error || '未知错误'))
    }
    if (tokenRes?.token) subToken.value = tokenRes.token
  } catch (error) {
    ElMessage.error('加载文件列表失败: ' + error.message)
  } finally {
    loading.value = false
    loadingStore.finish(token)
  }
}

const selectFile = async (file, options = {}) => {
  const token = options.loadingToken || loadingStore.start('读取并解析中...')
  if (!options.loadingToken) loadingStore.update({ token, percent: 20 })

  try {
    const res = await fileAPI.read(file.name)
    loadingStore.update({ token, percent: 80 })

    if (res.success) {
      configStore.setCurrentFile(file.name, res.coreType)
      configStore.setConfig(res.config)
      configStore.setOriginalContent(res.content)
      loadingStore.update({ token, percent: 100 })
      router.push('/editor')
    } else {
      ElMessage.error('读取文件失败: ' + (res.error || '未知错误'))
    }
  } catch (error) {
    ElMessage.error('读取文件失败: ' + error.message)
  } finally {
    if (!options.loadingToken) loadingStore.finish(token)
  }
}

const copySubLink = async (file) => {
  try {
    if (!subToken.value) {
      const t = await studioAPI.getSubToken()
      subToken.value = t.token
    }
    const url = `${window.location.origin}/api/sub/${subToken.value}/config/${encodeURIComponent(file.name)}`
    await navigator.clipboard.writeText(url)
    ElMessage.success(`已复制 "${file.name}" 的客户端订阅直链！`)
  } catch (err) {
    ElMessage.error('复制订阅直链失败: ' + (err?.message || String(err)))
  }
}

const applyToMihomo = async (file) => {
  try {
    const sRes = await studioAPI.getMihomoSettings()
    if (!sRes.settings.controllerUrl) {
      ElMessage.warning('请先配置 Mihomo Controller 连接地址')
      EventBus.emit('open-mihomo-settings')
      return
    }
    const res = await studioAPI.reloadMihomo({ filename: file.name })
    ElMessage.success(`已将 "${file.name}" 热重载应用至 Mihomo！(${res.targetPath || '远程推送'})`)
  } catch (err) {
    const msg = err?.response?.data?.error || err?.message || String(err)
    ElMessage.error('热重载失败: ' + msg)
  }
}

const downloadFile = async (file) => {
  try {
    if (!subToken.value) {
      const t = await studioAPI.getSubToken()
      subToken.value = t.token
    }
    window.open(
      `/api/sub/${subToken.value}/config/${encodeURIComponent(file.name)}?download=1`,
      '_blank'
    )
  } catch {
    ElMessage.error('下载失败')
  }
}

const createNewConfig = async () => {
  const name = newFileForm.filename.trim()
  if (!name) {
    ElMessage.warning('请输入文件名')
    return
  }

  let initial = 'mixed-port: 7890\nmode: rule\nlog-level: info\nproxies: []\nproxy-groups: []\nrules:\n  - MATCH,DIRECT\n'
  if (newFileForm.coreType === 'singbox') {
    initial = JSON.stringify(
      {
        log: { level: 'info' },
        dns: { servers: [{ tag: 'local', type: 'local' }] },
        inbounds: [{ type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: 7890 }],
        outbounds: [{ type: 'direct', tag: '直连' }],
        route: { final: '直连' }
      },
      null,
      2
    )
  } else if (newFileForm.coreType === 'dae') {
    initial = 'global {\n  lan_interface: auto\n  wan_interface: auto\n}\nsubscription {\n}\nrouting {\n  fallback: direct\n}\n'
  }

  try {
    await fileAPI.saveRaw(name, initial)
    newDialogVisible.value = false
    await selectFile({ name })
  } catch (err) {
    const msg = err?.response?.data?.error || err?.message || String(err)
    ElMessage.error('创建失败: ' + msg)
  }
}

const deleteFile = async (file) => {
  try {
    await ElMessageBox.confirm(`确定要删除文件 "${file.name}" 吗？（系统将自动备份）`, '确认删除', {
      confirmButtonText: '删除',
      cancelButtonText: '取消',
      type: 'warning'
    })

    const res = await fileAPI.delete(file.name)
    if (res.success) {
      ElMessage.success('删除成功')
      loadFiles()
    } else {
      ElMessage.error('删除失败: ' + (res.error || '未知错误'))
    }
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('删除失败: ' + (error?.message || String(error)))
    }
  }
}

const handleFileChange = (file) => {
  selectedUploadFile.value = file
}

const uploadFile = async () => {
  if (!selectedUploadFile.value) return

  uploading.value = true
  const token = loadingStore.start('上传中...')
  loadingStore.update({ token, percent: 0 })

  try {
    const res = await fileAPI.upload(selectedUploadFile.value.raw, {
      onUploadProgress: (evt) => {
        if (!evt.total) return
        const uploadPercent = Math.round((evt.loaded / evt.total) * 70)
        loadingStore.update({ token, msg: '上传中...', percent: uploadPercent })
      }
    })

    if (res.success) {
      ElMessage.success('上传成功')
      loadingStore.update({ token, msg: '读取并解析中...', percent: 70 })
      await selectFile({ name: res.file.name }, { loadingToken: token })
    } else {
      ElMessage.error('上传失败: ' + (res.error || '未知错误'))
    }
  } catch (error) {
    const msg = error?.response?.data?.error || error?.message || String(error)
    ElMessage.error('上传失败: ' + msg)
  } finally {
    uploading.value = false
    loadingStore.finish(token)
  }
}

const formatSize = (bytes) => {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB'
}

const formatDate = (date) => {
  return new Date(date).toLocaleString('zh-CN')
}

onMounted(() => {
  loadFiles()
})
</script>

<style scoped>
.file-selector {
  display: flex;
  justify-content: center;
  align-items: flex-start;
  min-height: calc(100vh - 60px);
  padding: 28px 24px;
  overflow: auto;
}

.selector-card {
  width: 100%;
  max-width: 1140px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.header-left {
  display: flex;
  align-items: center;
  font-size: 18px;
  font-weight: 600;
}

.header-actions {
  display: flex;
  gap: 10px;
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  gap: 12px;
  flex-wrap: wrap;
}

.sub-tip {
  font-size: 12px;
  color: #6b7280;
}

.server-files {
  padding: 12px 0;
}

.upload-section {
  padding: 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

:deep(.el-upload-dragger) {
  width: 480px;
}
</style>
