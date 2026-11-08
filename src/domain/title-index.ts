import { pinyin } from 'pinyin-pro'
import { normalizeTitle } from './matching'

export interface TitleSuggestion {
  id: string; title: string; type: 'movie' | 'tv'; rank: number; seenAt: number
}
export interface IndexedTitle extends TitleSuggestion { normalized: string; spelling: string; initials: string }

export function indexTitle(row: TitleSuggestion): IndexedTitle {
  const normalized = normalizeTitle(row.title)
  const syllables = pinyin(normalized, { toneType: 'none', type: 'array' })
  return { ...row, normalized, spelling: syllables.join('').replace(/\s/g, ''), initials: syllables.map(value => value[0] || '').join('') }
}
export function mergeTitles(old: TitleSuggestion[], incoming: TitleSuggestion[], _now: number): TitleSuggestion[] {
  const rows = new Map(old.map(row => [row.id, row]))
  for (const row of incoming) {
    const previous = rows.get(row.id)
    rows.set(row.id, { ...row, rank: previous?.seenAt === row.seenAt ? Math.min(previous.rank, row.rank) : row.rank })
  }
  const seen = new Set<string>()
  return [...rows.values()].sort((a,b) => b.seenAt-a.seenAt || a.rank-b.rank || a.id.localeCompare(b.id))
    .filter(row => {const key=normalizeTitle(row.title);if(seen.has(key))return false;seen.add(key);return true})
}

export interface TitleCatalogPage { rows: TitleSuggestion[]; newest: number; oldest: number; page: number; pages: number; fingerprint: string }
/** MacCMS dates are Beijing local time. Bounds include every item, even excluded categories. */
export function parseTitleCatalog(text: string, seenAt: number): TitleCatalogPage {
  const data = JSON.parse(text), page = Number(data.page), pages = Number(data.pagecount)
  if (data.code !== 1 || !Array.isArray(data.list) || !Number.isInteger(page) || page < 1 || !Number.isInteger(pages) || pages < 0 || data.list.length > 100) throw Error('片名返回格式无效')
  if (!data.list.length) {if(pages!==0)throw Error('片名分页不完整');return {rows:[],newest:0,oldest:0,page,pages,fingerprint:''}}
  if(page>pages)throw Error('片名分页无效')
  let previous = Infinity
  const rows: TitleSuggestion[] = [], times: number[] = []
  for (const row of data.list) {
    const stamp = String(row.vod_time || '')
    const time = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stamp) ? Date.parse(stamp.replace(' ','T')+'+08:00') : NaN
    if (!Number.isFinite(time) || time <= 0 || time > seenAt+86400000 || time > previous) throw Error('片名更新时间无效或排序不稳定')
    previous=time;times.push(time)
    const title = typeof row.vod_name==='string' ? row.vod_name.trim() : '', category = String(row.type_name || '')
    if (!/^\d+$/.test(String(row.vod_id)) || !title || title.length>160 || /[<>\u0000-\u001f]/.test(title) || /伦理|情色|成人|福利|写真|里番|体育|足球|篮球/.test(category)) continue
    rows.push({id:`xigua:${row.vod_id}`,title,type:/片|电影/.test(category)&&!/综艺|动漫/.test(category)?'movie':'tv',rank:Math.max(0,Math.floor((seenAt-time)/3600000)),seenAt:time})
  }
  return {rows,newest:times[0],oldest:times[times.length-1],page,pages,fingerprint:data.list.map((row:any,index:number)=>`${row.vod_id}:${times[index]}`).join(',')}
}
export function suggestTitles(rows: IndexedTitle[], input: string, limit = 8): TitleSuggestion[] {
  const query = normalizeTitle(input), matches: {row: IndexedTitle; score: number}[] = []
  for (const row of rows) {
    let score = 0
    if (!query) score = 1
    else if (row.normalized === query) score = 6
    else if (row.normalized.startsWith(query)) score = 5
    else if (row.initials === query || row.spelling === query) score = 4
    else if (row.initials.startsWith(query) || row.spelling.startsWith(query)) score = 3
    else if (row.normalized.includes(query)) score = 2
    if (score) matches.push({row,score})
  }
  const seen = new Set<string>()
  return matches.sort((a,b) => b.score-a.score || a.row.rank-b.row.rank || b.row.seenAt-a.row.seenAt)
    .filter(({row}) => { if (seen.has(row.normalized)) return false; seen.add(row.normalized); return true })
    .slice(0, limit).map(({row}) => row)
}
