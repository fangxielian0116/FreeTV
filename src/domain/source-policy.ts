import type { SourceDefinition } from './catalog'
import { normalizeApi } from './sources'
// Fixed priority policy selected from the 2026-12-12 direct benchmark (upstream video_freevip v3.7.6).
// See docs/source-selection-20261212.md. Retained sources stay first in verified order;
// new upstream maccms10 sources not in EXCLUDED_SOURCE_APIS are admitted after them.
export const RETAINED_SOURCE_IDS = [
  'feed-c9e831dbeb91',
  '360',
  'feed-3debdafb0ae6',
  'feed-dea93f3276c5',
  'feed-4402f3153dc9',
  'modu',
  'feed-a5adde963d87',
  'wusun',
  'tianya',
  'baidu',
  'feed-868019f826cf',
  'feed-fdf332700c5c',
  'feed-b5bc651ac983',
  'feed-fcdbfc51189f',
  'niuniu',
  'feed-844b8cc8dff7',
  'feed-8215bfe38427',
  'ok',
] as const
export const SOURCE_ORDER: readonly string[] = [...RETAINED_SOURCE_IDS]
export const SOURCE_ORDER_REVIEW = '2026-12-12直连实测（同步video_freevip v3.7.6）；精选18个来源优先，支持上游新源自动接纳与失效替换'

// APIs explicitly evaluated and disqualified in the 2026-12-12 direct benchmark (broken, low-res, slow, or mirror).
// If upstream moves one of these names to a fresh API URL, the new URL will be admitted automatically.
export const EXCLUDED_SOURCE_APIS = new Set<string>([
  'https://www.360zy.com/api.php/provide/vod/from/360zy',
  'https://www.qlys.cc/api.php/provide/vod/',
  'https://caiji.diyizy.net/api.php/provide/vod/',
  'https://www.hongniuzy3.com/api.php/provide/vod/',
  'https://api.juliang.live/api/provide/vod',
  'http://api.ffzyapi.com/api.php/provide/vod/',
  'https://bfzyapi.com/api.php/provide/vod/',
  'https://iqiyizy.com/api.php/provide/vod/',
  'https://subocaiji.com/api.php/provide/vod',
  'https://cj.lziapi.com/api.php/provide/vod/',
  'http://154.219.117.232:9981/jacloudapi.php/provide/vod/',
  'http://ffzy5.tv/api.php/provide/vod/',
  'https://ikunzyapi.com/api.php/provide/vod/at/json',
  'https://caiji.maotaizy.cc/api.php/provide/vod/',
  'https://api.yzzy-api.com/inc/apijson.php',
  'http://ffzy.tv/api.php/provide/vod/',
  'https://taopianapi.com/cjapi/mc/vod/json.html',
  'https://api.wujinapi.com/api.php/provide/vod/',
  'https://bfzy2.tv/api.php/provide/vod/',
  'https://okzyw.cc/api.php/provide/vod/',
  'https://api.ukuapi.com/api.php/provide/vod/',
  'https://cj.rycjapi.com/api.php/provide/vod/',
  'https://api.ukuapi88.com/api.php/provide/vod',
  'https://ys.cxkjg.cn/api/provide/vod/',
  'http://www.ikunzy.com/api.php/provide/vod/',
  'https://ww96.taiee.xyz/api.php/provide/vod/',
  'https://iqiyizyapi.com/api.php/provide/vod/from/iqym3u8',
  'http://caiji.dyttzyapi.com/api.php/provide/vod/',
  'https://www.wyvod.com/api.php/provide/vod/',
  'https://caiji.xgzyapi.com/api.php/provide/vod/',
  'https://api.zuidapi.com/api.php/provide/vod/',
])

export const POLICY_SOURCE_DEFAULTS: SourceDefinition[] = [
  {
    id: 'feed-c9e831dbeb91',
    name: '西瓜2',
    api: 'https://xgzy.tv/api.php/provide/vod/',
    prior: 0.95,
    aliases: ['西瓜2'],
    enabled: true,
  },
  {
    id: '360',
    name: '360',
    api: 'https://360zy.com/api.php/provide/vod/at/json',
    prior: 0.8,
    aliases: ['360', 'HD(LY)'],
    enabled: true,
  },
  {
    id: 'feed-3debdafb0ae6',
    name: '优质',
    api: 'https://api.yyzy-tv.vip/inc/apijson.php',
    prior: 0.65,
    aliases: ['优质'],
    enabled: true,
  },
  {
    id: 'feed-dea93f3276c5',
    name: '丫丫',
    api: 'https://cj.yayazy.net/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['丫丫'],
    enabled: true,
  },
  {
    id: 'feed-4402f3153dc9',
    name: '魔都3',
    api: 'https://www.mdzyapi.com/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['魔都3'],
    enabled: true,
  },
  {
    id: 'modu',
    name: '魔都',
    api: 'https://caiji.moduapi.cc/api.php/provide/vod/',
    prior: 0.8,
    aliases: ['魔都', '魔都2'],
    enabled: true,
  },
  {
    id: 'feed-a5adde963d87',
    name: '光速(GS)',
    api: 'https://api.guangsuapi.com/api.php/provide/vod/json',
    prior: 0.65,
    aliases: ['光速(GS)'],
    enabled: true,
  },
  {
    id: 'wusun',
    name: '无损云',
    api: 'https://api.wsyzy.net/api.php/provide/vod/',
    prior: 0.8,
    aliases: ['无损云'],
    enabled: true,
  },
  {
    id: 'tianya',
    name: '天涯',
    api: 'https://tyyszyapi.com/api.php/provide/vod/',
    prior: 0.8,
    aliases: ['天涯'],
    enabled: true,
  },
  {
    id: 'baidu',
    name: '百度',
    api: 'https://api.apibdzy.com/api.php/provide/vod/',
    prior: 0.8,
    aliases: ['百度'],
    enabled: true,
  },
  {
    id: 'feed-868019f826cf',
    name: '红牛(HN)',
    api: 'https://www.hongniuzy2.com/api.php/provide/vod/at/json',
    prior: 0.65,
    aliases: ['红牛(HN)'],
    enabled: true,
  },
  {
    id: 'feed-fdf332700c5c',
    name: '速播',
    api: 'https://subocj.com/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['速播'],
    enabled: true,
  },
  {
    id: 'feed-b5bc651ac983',
    name: '豪华',
    api: 'https://hhzyapi.com/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['豪华'],
    enabled: true,
  },
  {
    id: 'feed-fcdbfc51189f',
    name: '虎牙',
    api: 'https://www.huyaapi.com/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['虎牙'],
    enabled: true,
  },
  {
    id: 'niuniu',
    name: '牛牛',
    api: 'https://api.niuniuzy.me/api.php/provide/vod/',
    prior: 0.8,
    aliases: ['牛牛'],
    enabled: true,
  },
  {
    id: 'feed-844b8cc8dff7',
    name: '金鹰',
    api: 'https://jinyingzy.com/api.php/provide/vod',
    prior: 0.65,
    aliases: ['默认', '金鹰'],
    enabled: true,
  },
  {
    id: 'feed-8215bfe38427',
    name: '金鹰2(JY)',
    api: 'https://jyzyapi.com/api.php/provide/vod',
    prior: 0.65,
    aliases: ['金鹰2(JY)'],
    enabled: true,
  },
  {
    id: 'ok',
    name: 'OK',
    api: 'http://api.okzyw.net/api.php/provide/vod/',
    prior: 0.65,
    aliases: ['OK'],
    enabled: true,
  },
]

function isExcludedApi(api: string): boolean {
  try { return EXCLUDED_SOURCE_APIS.has(normalizeApi(api)) } catch { return true }
}

export function withPolicySources(sources: SourceDefinition[]) {
  const merged = sources.map(source => ({
    ...source,
    aliases: [...source.aliases],
    name: source.id === 'feed-844b8cc8dff7' && source.name === '默认' ? '金鹰' : source.name,
  }))
  for (const source of POLICY_SOURCE_DEFAULTS) {
    if (!merged.some(item => item.id === source.id)) merged.push({ ...source, aliases: [...source.aliases] })
  }
  return merged
}

export function orderedSources(sources: SourceDefinition[]) {
  const retained = new Set<string>(RETAINED_SOURCE_IDS)
  const primary = sources
    .filter(source => source.enabled && retained.has(source.id))
    .sort((a, b) => SOURCE_ORDER.indexOf(a.id) - SOURCE_ORDER.indexOf(b.id))
  const extra = sources.filter(source => source.enabled && !retained.has(source.id) && !isExcludedApi(source.api))
  return [...primary, ...extra]
}

export function pickReplacementSource(sources: SourceDefinition[], removedName = ''): SourceDefinition | undefined {
  const stem = removedName.replace(/[0-9()\s]+$/g, '').trim()
  if (stem.length >= 2) {
    const family = sources.find(source => source.name.startsWith(stem))
    if (family) return family
  }
  return sources[0]
}
