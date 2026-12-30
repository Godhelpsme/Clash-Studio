<template>
  <div class="template-center">
    <div class="page-banner">
      <div>
        <h2>多内核配置模板中心 & 节点注入引擎</h2>
        <p>
          覆盖 Mihomo / sing-box / dae / honk 四大代理内核实战配置模板，内置多协议节点转换器与 Smart 模型训练工具箱。
        </p>
      </div>
    </div>

    <el-tabs v-model="selectedTab" class="core-tabs">
      <el-tab-pane label="全部模板" name="all" />
      <el-tab-pane label="Mihomo (Clash Meta)" name="mihomo" />
      <el-tab-pane label="sing-box (1.12 ~ 1.14)" name="singbox" />
      <el-tab-pane label="dae (Linux eBPF)" name="dae" />
      <el-tab-pane label="honk (dae 增强分支)" name="honk" />
      <el-tab-pane label="Mihomo Smart 训练工具箱" name="toolkit" />
    </el-tabs>

    <!-- 模板卡片网格 -->
    <div v-if="selectedTab !== 'toolkit'" v-loading="loading" class="template-grid">
      <el-card
        v-for="tpl in filteredTemplates"
        :key="tpl.id"
        class="tpl-card"
        shadow="hover"
      >
        <div class="tpl-top">
          <el-tag :type="badgeType(tpl.coreType)" effect="dark" size="small">
            {{ tpl.coreType.toUpperCase() }}
          </el-tag>
          <span class="tpl-ext">{{ tpl.relativePath }}</span>
        </div>

        <h3 class="tpl-title">{{ tpl.name }}</h3>
        <p class="tpl-desc">{{ tpl.description }}</p>

        <div class="tpl-tags">
          <el-tag v-for="tag in tpl.tags" :key="tag" size="small" effect="plain">
            {{ tag }}
          </el-tag>
        </div>

        <div class="tpl-actions">
          <el-button size="small" @click="previewTemplate(tpl)">预览模板源码</el-button>
          <el-button type="primary" size="small" @click="openInjectDrawer(tpl)">
            一键注入生成配置
          </el-button>
        </div>
      </el-card>
    </div>

    <!-- Mihomo Smart 训练工具箱 -->
    <div v-else class="toolkit-panel">
      <el-alert
        type="info"
        show-icon
        :closable="false"
        title="Mihomo Smart 策略组 LightGBM 权重模型训练工具箱"
        description="开启 Smart 策略组 collectdata: true 收集连接质量 CSV 后，可使用以下 Python/Go 工具训练生成专属 Model.bin。"
        style="margin-bottom: 16px"
      />
      <div class="toolkit-grid">
        <el-card v-for="item in toolkitFiles" :key="item.name" shadow="hover">
          <div class="tpl-top">
            <el-tag type="warning" size="small">{{ item.language.toUpperCase() }}</el-tag>
            <span class="tpl-ext">{{ item.relativePath }}</span>
          </div>
          <h3 class="tpl-title">{{ item.name }}</h3>
          <p class="tpl-desc">{{ item.description }}</p>
          <div class="tpl-actions">
            <el-button size="small" type="primary" plain @click="viewToolkitFile(item.name)">
              查看 / 下载脚本
            </el-button>
          </div>
        </el-card>
      </div>
    </div>

    <!-- 模板/脚本源码预览对话框 -->
    <el-dialog v-model="previewDialog.visible" :title="previewDialog.title" width="72%">
      <el-input
        v-model="previewDialog.content"
        type="textarea"
        :rows="22"
        readonly
        class="mono-box"
      />
      <template #footer>
        <el-button @click="copyPreview">复制源码</el-button>
        <el-button type="primary" @click="downloadPreview">下载文件</el-button>
      </template>
    </el-dialog>

    <!-- 一键注入生成配置抽屉 -->
    <el-drawer
      v-model="injectDrawer.visible"
      :title="`一键注入生成配置：${injectDrawer.template?.name || ''}`"
      size="540px"
    >
      <el-form label-position="top" v-if="injectDrawer.template">
        <el-alert
          :type="injectDrawer.template.coreType === 'singbox' ? 'warning' : 'success'"
          :closable="false"
          show-icon
          style="margin-bottom: 16px"
        >
          <template #title>
            <span v-if="injectDrawer.template.coreType === 'singbox'">
              sing-box 模式：将自动解析分享链接或远程订阅节点为原生 sing-box outbound，并按港/日/新/美归类填入策略组（无需外部 Sub-Store）。
            </span>
            <span v-else-if="injectDrawer.template.coreType === 'mihomo'">
              Mihomo 模式：完整保留原模板全部中文注释与 YAML 锚点，自动替换订阅地址、注入静态节点并可打开可视化编辑器。
            </span>
            <span v-else>
              dae / honk 模式：自动将订阅链接填入 subscription 模块，并将分享链接写入 node 模块。
            </span>
          </template>
        </el-alert>

        <el-form-item label="生成后的保存文件名 (保存到服务器 configs/)" required>
          <el-input v-model="injectForm.saveAsFilename" placeholder="例如：my-mihomo.yaml" />
        </el-form-item>

        <el-form-item label="机场订阅 URL（可选）">
          <el-input
            v-model="injectForm.subscriptionUrl"
            placeholder="https://example.com/api/v1/client/subscribe?token=..."
            clearable
          />
        </el-form-item>

        <el-form-item v-if="injectDrawer.template.coreType === 'mihomo' && injectForm.subscriptionUrl">
          <el-switch
            v-model="injectForm.fetchRemoteNodes"
            active-text="同时拉取远程订阅节点并展开为静态 proxies"
          />
        </el-form-item>

        <el-form-item label="粘贴代理节点分享链接（可选，支持 vless/vmess/ss/ssr/trojan/hy2/hysteria/tuic）">
          <el-input
            v-model="injectForm.shareLinks"
            type="textarea"
            :rows="7"
            placeholder="每行一条分享链接，例如：&#10;vless://uuid@hk.example.com:443?security=tls&sni=hk.example.com#🇭🇰 香港01&#10;hy2://pass@jp.example.com:8443/?sni=jp.example.com#🇯🇵 日本01"
          />
        </el-form-item>

        <el-form-item v-if="['mihomo', 'singbox'].includes(injectDrawer.template.coreType)">
          <el-switch
            v-model="injectForm.useHostedRules"
            active-text="将 fakeipfilter 规则集自动绑定至本机 Clash Studio 托管直链"
          />
        </el-form-item>

        <div class="drawer-footer">
          <el-button @click="injectDrawer.visible = false">取消</el-button>
          <el-button type="primary" :loading="rendering" @click="submitRenderTemplate">
            生成配置并打开编辑器
          </el-button>
        </div>
      </el-form>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { studioAPI } from '@/api'
import { useConfigStore } from '@/stores/config'
import type { SmartToolkitFile, TemplateItem } from '@/types/api'
import type { ClashCoreType } from '@/types/clash-config'

const router = useRouter()
const configStore = useConfigStore()

const loading = ref(false)
const rendering = ref(false)
const selectedTab = ref('all')
const templates = ref<TemplateItem[]>([])
const toolkitFiles = ref<SmartToolkitFile[]>([])

const previewDialog = reactive({
  visible: false,
  title: '',
  filename: '',
  content: ''
})

const injectDrawer = reactive<{
  visible: boolean
  template: TemplateItem | null
}>({
  visible: false,
  template: null
})

const injectForm = reactive({
  saveAsFilename: '',
  subscriptionUrl: '',
  shareLinks: '',
  fetchRemoteNodes: false,
  useHostedRules: true
})

const filteredTemplates = computed(() => {
  if (selectedTab.value === 'all') return templates.value
  return templates.value.filter(t => t.coreType === selectedTab.value)
})

const badgeType = (core: ClashCoreType) => {
  if (core === 'mihomo') return 'primary'
  if (core === 'singbox') return 'warning'
  if (core === 'honk') return 'danger'
  return 'success'
}

const loadAll = async () => {
  loading.value = true
  try {
    const [tplRes, tkRes] = await Promise.all([
      studioAPI.listTemplates(),
      studioAPI.listSmartToolkit()
    ])
    templates.value = tplRes.templates || []
    toolkitFiles.value = tkRes.files || []
  } catch (err: unknown) {
    ElMessage.error('加载模板列表失败: ' + (err instanceof Error ? err.message : String(err)))
  } finally {
    loading.value = false
  }
}

const previewTemplate = async (tpl: TemplateItem) => {
  try {
    const res = await studioAPI.readTemplate(tpl.id)
    previewDialog.title = `${tpl.name} (${tpl.relativePath})`
    previewDialog.filename = `${tpl.id}${tpl.ext}`
    previewDialog.content = res.content
    previewDialog.visible = true
  } catch (err: unknown) {
    ElMessage.error('读取模板失败: ' + (err instanceof Error ? err.message : String(err)))
  }
}

const viewToolkitFile = async (name: string) => {
  try {
    const res = await studioAPI.readSmartToolkitFile(name)
    previewDialog.title = `Smart 工具箱：${res.name}`
    previewDialog.filename = res.name
    previewDialog.content = res.content || ''
    previewDialog.visible = true
  } catch (err: unknown) {
    ElMessage.error('读取脚本失败: ' + (err instanceof Error ? err.message : String(err)))
  }
}

const copyPreview = async () => {
  await navigator.clipboard.writeText(previewDialog.content)
  ElMessage.success('已复制到剪贴板')
}

const downloadPreview = () => {
  const blob = new Blob([previewDialog.content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = previewDialog.filename || 'template.txt'
  a.click()
  URL.revokeObjectURL(url)
}

const openInjectDrawer = (tpl: TemplateItem) => {
  injectDrawer.template = tpl
  injectForm.saveAsFilename = `${tpl.id}${tpl.ext}`
  injectForm.subscriptionUrl = ''
  injectForm.shareLinks = ''
  injectForm.fetchRemoteNodes = false
  injectForm.useHostedRules = true
  injectDrawer.visible = true
}

const submitRenderTemplate = async () => {
  if (!injectDrawer.template) return
  const filename = injectForm.saveAsFilename.trim()
  if (!filename) {
    ElMessage.warning('请填写生成后的保存文件名')
    return
  }

  rendering.value = true
  try {
    let hostedRulesBaseUrl = ''
    if (injectForm.useHostedRules) {
      const tokenRes = await studioAPI.getSubToken()
      hostedRulesBaseUrl = `${window.location.origin}/api/sub/${tokenRes.token}/rules`
    }

    const res = await studioAPI.renderTemplate({
      templateId: injectDrawer.template.id,
      subscriptionUrl: injectForm.subscriptionUrl.trim(),
      shareLinks: injectForm.shareLinks,
      fetchRemoteNodes: injectForm.fetchRemoteNodes,
      useHostedRules: injectForm.useHostedRules,
      hostedRulesBaseUrl,
      saveAsFilename: filename
    })

    configStore.setCurrentFile(filename, injectDrawer.template.coreType)
    configStore.setConfig(res.config)
    configStore.setOriginalContent(res.content)

    injectDrawer.visible = false
    ElMessage.success(
      `配置 "${filename}" 已生成${res.injectedNodesCount ? `（注入 ${res.injectedNodesCount} 个节点）` : ''}`
    )
    router.push('/editor')
  } catch (err: unknown) {
    const msg =
      (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
      (err instanceof Error ? err.message : String(err))
    ElMessage.error('生成配置失败: ' + msg)
  } finally {
    rendering.value = false
  }
}

onMounted(() => {
  loadAll()
})
</script>

<style scoped>
.template-center {
  max-width: 1240px;
  margin: 0 auto;
  padding: 24px;
  height: calc(100vh - 60px);
  overflow: auto;
}
.page-banner {
  background: white;
  padding: 20px 24px;
  border-radius: 10px;
  margin-bottom: 16px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
}
.page-banner h2 {
  font-size: 20px;
  margin-bottom: 6px;
  color: #1f2937;
}
.page-banner p {
  font-size: 13px;
  color: #6b7280;
}
.core-tabs {
  background: white;
  padding: 6px 20px 0;
  border-radius: 10px;
  margin-bottom: 18px;
}
.template-grid,
.toolkit-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
  padding-bottom: 32px;
}
.tpl-card {
  display: flex;
  flex-direction: column;
}
.tpl-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.tpl-ext {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
  color: #9ca3af;
}
.tpl-title {
  font-size: 16px;
  color: #111827;
  margin-bottom: 8px;
}
.tpl-desc {
  font-size: 13px;
  color: #4b5563;
  line-height: 1.5;
  min-height: 40px;
  margin-bottom: 12px;
}
.tpl-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 16px;
}
.tpl-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.mono-box :deep(textarea) {
  font-family: Consolas, Monaco, monospace;
  font-size: 12px;
  background: #1e1e2e;
  color: #cdd6f4;
}
.drawer-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 24px;
}
</style>
