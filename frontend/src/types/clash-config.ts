export type ClashCoreType = 'mihomo' | 'singbox' | 'dae' | 'honk'

export type ClashProxyType =
  | 'ss'
  | 'ssr'
  | 'vmess'
  | 'vless'
  | 'trojan'
  | 'hysteria'
  | 'hysteria2'
  | 'tuic'
  | 'direct'
  | 'reject'

export interface ClashProxy {
  name: string
  type: ClashProxyType | string
  server?: string
  port?: number
  password?: string
  uuid?: string
  cipher?: string
  network?: string
  tls?: boolean
  'skip-cert-verify'?: boolean
  'plugin-opts'?: {
    mode?: string
    host?: string
    path?: string
    [key: string]: unknown
  }
  [key: string]: unknown
}

export interface ClashProxyProvider {
  type: 'http' | 'file' | 'inline'
  url?: string
  path?: string
  interval?: number
  proxy?: string
  filter?: string
  'exclude-filter'?: string
  'health-check'?: {
    enable?: boolean
    url?: string
    interval?: number
    lazy?: boolean
  }
  [key: string]: unknown
}

export interface ClashRuleProvider {
  type: 'http' | 'file' | 'inline'
  behavior: 'domain' | 'ipcidr' | 'classical'
  format?: 'yaml' | 'text' | 'mrs'
  url?: string
  path?: string
  interval?: number
  proxy?: string
  [key: string]: unknown
}

export interface ClashProxyGroup {
  name: string
  type: 'select' | 'url-test' | 'fallback' | 'load-balance' | 'relay' | 'smart'
  proxies?: string[]
  use?: string[]
  'include-all'?: boolean
  'include-all-proxies'?: boolean
  'include-all-providers'?: boolean
  filter?: string
  'exclude-filter'?: string
  url?: string
  interval?: number
  tolerance?: number
  lazy?: boolean
  strategy?: string
  uselightgbm?: boolean
  collectdata?: boolean
  'policy-priority'?: string
  [key: string]: unknown
}

export interface ClashConfig {
  mode?: 'rule' | 'global' | 'direct'
  port?: number
  'socks-port'?: number
  'mixed-port'?: number
  'allow-lan'?: boolean
  'log-level'?: 'info' | 'warning' | 'error' | 'debug' | 'silent'
  'external-controller'?: string
  'proxy-providers'?: Record<string, ClashProxyProvider>
  proxies?: ClashProxy[]
  'proxy-groups'?: ClashProxyGroup[]
  'rule-providers'?: Record<string, ClashRuleProvider>
  rules?: string[]
  dns?: {
    enable?: boolean
    ipv6?: boolean
    nameserver?: string[]
    fallback?: string[]
    'fallback-filter'?: {
      geoip?: boolean
      ipcidr?: string[]
    }
    [key: string]: unknown
  }
  [key: string]: unknown
}
