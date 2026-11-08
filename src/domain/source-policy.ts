import type {SourceDefinition} from './catalog'
// Fixed policy selected from the 2026-11-07 direct benchmark. See docs/source-selection-20261107.md.
// Upstream configuration updates information; only this reviewed list admits selectable sources.
export const RETAINED_SOURCE_IDS = ["xigua","feed-a5adde963d87","qiyi","wusun","baidu","feed-28230a2a8525","zuidai","modu","niuniu","feed-fdf332700c5c","ok","feed-844b8cc8dff7","feed-fcdbfc51189f","tianya","feed-8215bfe38427","feed-868019f826cf","360","bf"] as const
export const SOURCE_ORDER: readonly string[] = [...RETAINED_SOURCE_IDS]
export const SOURCE_ORDER_REVIEW = '2026-11-07直连实测；按播放余量、成功率、速度和覆盖率保留18个来源'
export const POLICY_SOURCE_DEFAULTS: SourceDefinition[] = [
  {
    "id": "xigua",
    "name": "西瓜",
    "api": "https://caiji.xgzyapi.com/api.php/provide/vod/",
    "prior": 0.95,
    "aliases": [
      "西瓜"
    ],
    "enabled": true
  },
  {
    "id": "feed-a5adde963d87",
    "name": "光速(GS)",
    "api": "https://api.guangsuapi.com/api.php/provide/vod/json",
    "aliases": [
      "光速(GS)"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "qiyi",
    "name": "期颐",
    "api": "https://iqiyizyapi.com/api.php/provide/vod/from/iqym3u8",
    "prior": 0.8,
    "aliases": [
      "期颐"
    ],
    "enabled": true
  },
  {
    "id": "wusun",
    "name": "无损云",
    "api": "https://api.wsyzy.net/api.php/provide/vod/",
    "prior": 0.8,
    "aliases": [
      "无损云"
    ],
    "enabled": true
  },
  {
    "id": "baidu",
    "name": "百度",
    "api": "https://api.apibdzy.com/api.php/provide/vod/",
    "prior": 0.8,
    "aliases": [
      "百度"
    ],
    "enabled": true
  },
  {
    "id": "feed-28230a2a8525",
    "name": "巨量",
    "api": "https://api.juliang.live/api/provide/vod",
    "aliases": [
      "巨量"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "zuidai",
    "name": "最大",
    "api": "https://api.zuidapi.com/api.php/provide/vod/",
    "prior": 0.65,
    "aliases": [
      "最大"
    ],
    "enabled": true
  },
  {
    "id": "modu",
    "name": "魔都",
    "api": "https://caiji.moduapi.cc/api.php/provide/vod/",
    "aliases": [
      "魔都",
      "魔都2"
    ],
    "prior": 0.8,
    "enabled": true
  },
  {
    "id": "niuniu",
    "name": "牛牛",
    "api": "https://api.niuniuzy.me/api.php/provide/vod/",
    "prior": 0.8,
    "aliases": [
      "牛牛"
    ],
    "enabled": true
  },
  {
    "id": "feed-fdf332700c5c",
    "name": "速播",
    "api": "https://subocj.com/api.php/provide/vod/",
    "aliases": [
      "速播"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "ok",
    "name": "OK",
    "api": "http://api.okzyw.net/api.php/provide/vod/",
    "prior": 0.65,
    "aliases": [
      "OK"
    ],
    "enabled": true
  },
  {
    "id": "feed-844b8cc8dff7",
    "name": "金鹰",
    "api": "https://jinyingzy.com/api.php/provide/vod",
    "aliases": [
      "默认",
      "金鹰"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "feed-fcdbfc51189f",
    "name": "虎牙",
    "api": "https://www.huyaapi.com/api.php/provide/vod/",
    "aliases": [
      "虎牙"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "tianya",
    "name": "天涯",
    "api": "https://tyyszyapi.com/api.php/provide/vod/",
    "prior": 0.8,
    "aliases": [
      "天涯"
    ],
    "enabled": true
  },
  {
    "id": "feed-8215bfe38427",
    "name": "金鹰2(JY)",
    "api": "https://jyzyapi.com/api.php/provide/vod",
    "aliases": [
      "金鹰2(JY)"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "feed-868019f826cf",
    "name": "红牛(HN)",
    "api": "https://www.hongniuzy2.com/api.php/provide/vod/at/json",
    "aliases": [
      "红牛(HN)"
    ],
    "prior": 0.65,
    "enabled": true
  },
  {
    "id": "360",
    "name": "360",
    "api": "https://360zy.com/api.php/provide/vod/at/json",
    "prior": 0.8,
    "aliases": [
      "360",
      "HD(LY)"
    ],
    "enabled": true
  },
  {
    "id": "bf",
    "name": "BF",
    "api": "https://bfzyapi.com/api.php/provide/vod/",
    "prior": 0.65,
    "aliases": [
      "BF",
      "HD(BF)"
    ],
    "enabled": true
  }
]
export function withPolicySources(sources: SourceDefinition[]) {
  const merged=sources.map(source=>({...source,aliases:[...source.aliases],name:source.id==='feed-844b8cc8dff7'&&source.name==='默认'?'金鹰':source.name}))
  for(const source of POLICY_SOURCE_DEFAULTS)if(!merged.some(item=>item.id===source.id))merged.push({...source,aliases:[...source.aliases]})
  return merged
}
export function orderedSources(sources: SourceDefinition[]) {
  const allowed = new Set<string>(RETAINED_SOURCE_IDS)
  return sources.filter(source=>source.enabled&&allowed.has(source.id)).sort((a,b)=>SOURCE_ORDER.indexOf(a.id)-SOURCE_ORDER.indexOf(b.id))
}
