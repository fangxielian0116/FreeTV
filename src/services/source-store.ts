import { reactive } from 'vue'
import type { SourceDefinition } from '@/domain/catalog'
import { BUILTIN_SOURCES, DEFAULT_SOURCE, SOURCE_PROXY, SOURCE_UPSTREAM, normalizeApi } from '@/domain/sources'
import { extractSourceFeed, sha256 } from '@/domain/config-feed'
import { orderedSources, withPolicySources, pickReplacementSource, POLICY_SOURCE_DEFAULTS } from '@/domain/source-policy'
import { withQuery } from '@/domain/http-url'
import { parsePayload } from '@/domain/maccms'
import { readLocal, writeLocal } from './storage'
import { requestText } from './http'
interface Snapshot { sources: SourceDefinition[]; hash: string; checksum: string; etag: string; version: string; at: number }
interface Preferences { defaultSourceId?: string; currentId?: string }
const PREFIX = 'freetv:v3:'
function valid(snapshot?: Snapshot): snapshot is Snapshot {
  return !!snapshot && Array.isArray(snapshot.sources) && snapshot.sources.length > 0 && snapshot.sources.length <= 128 && new Set(snapshot.sources.map(x => x.id)).size === snapshot.sources.length && snapshot.sources.every(x => { try { return typeof x.id === 'string' && !!x.id && typeof x.name === 'string' && Array.isArray(x.aliases) && Number.isFinite(x.prior) && x.prior >= 0 && x.prior <= 1 && !!normalizeApi(x.api) } catch { return false } }) && snapshot.checksum === sha256(JSON.stringify(snapshot.sources))
}
function loadSnapshot() {
  const active = readLocal<string>(`${PREFIX}config:active`) === 'B' ? 'B' : 'A'
  for (const slot of [active, active === 'A' ? 'B' : 'A']) { const snapshot = readLocal<Snapshot>(`${PREFIX}config:${slot}`); if (valid(snapshot)) return snapshot }
  return { sources: BUILTIN_SOURCES.map(x => ({ ...x, aliases: [...x.aliases] })), hash: '', checksum: '', etag: '', version: '内置', at: 0 }
}
const snapshot = loadSnapshot(), saved = readLocal<Preferences>(`${PREFIX}preferences`), initialSources = withPolicySources(snapshot.sources)
const savedDefault = saved?.defaultSourceId || saved?.currentId
const initialSelectable = orderedSources(initialSources)
const initialDefault = initialSelectable.some(source => source.id === savedDefault)
  ? savedDefault!
  : (initialSelectable.some(source => source.id === DEFAULT_SOURCE) ? DEFAULT_SOURCE : initialSelectable[0]?.id || DEFAULT_SOURCE)
export const sourceState = reactive({
  sources: initialSources, defaultSourceId: initialDefault,
  syncing: false, syncAt: readLocal<number>(`${PREFIX}sync:at`) || 0, syncMessage: readLocal<string>(`${PREFIX}sync:message`) || '尚未检查', version: snapshot.version,
  online: true,
})
function preferences() { writeLocal(`${PREFIX}preferences`, { defaultSourceId: sourceState.defaultSourceId }) }
export function sourceById(id: string) { return sourceState.sources.find(x => x.id === id) || POLICY_SOURCE_DEFAULTS.find(x => x.id === id) || BUILTIN_SOURCES.find(x => x.id === id) }
export function currentSource() { return sourceById(sourceState.defaultSourceId) || sourceById(DEFAULT_SOURCE)! }
export function selectableSources() { return orderedSources(sourceState.sources) }
export function selectSource(id: string) { const source = selectableSources().find(source => source.id === id); if (!source) throw new Error('片库配置已不可用'); sourceState.defaultSourceId = id; preferences() }
export function initializeSources() {
  preferences()
  if (typeof uni !== 'undefined') {
    uni.getNetworkType({ success: result => { sourceState.online = result.networkType !== 'none' } })
    uni.onNetworkStatusChange(result => { sourceState.online = result.isConnected })
  }
}
async function probeSource(source: SourceDefinition, timeout = 5000): Promise<boolean> {
  try {
    const response = await requestText(withQuery(normalizeApi(source.api), { ac: 'list', pg: 1 }), { timeout })
    if (response.status < 200 || response.status >= 300) return false
    const payload = parsePayload(response.text)
    return Array.isArray(payload.list) && (payload.list.length > 0 || (Array.isArray(payload.class) && payload.class.length > 0))
  } catch { return false }
}
let recovering: Promise<SourceDefinition | undefined> | undefined
export function recoverDefaultSource(failedId = sourceState.defaultSourceId): Promise<SourceDefinition | undefined> {
  if (recovering) return recovering
  recovering = (async () => {
    if (!sourceState.online) return undefined
    const current = sourceById(failedId)
    if (current && selectableSources().some(source => source.id === current.id) && await probeSource(current)) return undefined
    const candidates = selectableSources().filter(source => source.id !== failedId).slice(0, 6)
    for (let start = 0; start < candidates.length; start += 3) {
      const batch = candidates.slice(start, start + 3)
      const ok = await Promise.all(batch.map(candidate => probeSource(candidate)))
      const winner = batch.find((_, index) => ok[index])
      if (winner) {
        sourceState.defaultSourceId = winner.id
        preferences()
        sourceState.syncMessage = `默认片库不可用，已切换为 ${winner.name}`
        writeLocal(`${PREFIX}sync:message`, sourceState.syncMessage)
        return winner
      }
    }
    return undefined
  })().finally(() => { recovering = undefined })
  return recovering
}
let syncing: Promise<void> | undefined
export function syncSources(options?: { verifyCurrent?: boolean }) {
  if (syncing) return syncing
  const verifyCurrent = options?.verifyCurrent === true
  syncing = (async () => {
    sourceState.syncing = true
    try {
      let response: Awaited<ReturnType<typeof requestText>> | undefined, lastError: unknown
      for (const url of [SOURCE_UPSTREAM, SOURCE_PROXY + SOURCE_UPSTREAM]) {
        try { const result = await requestText(url, { timeout: 8000, headers: snapshot.etag ? { 'If-None-Match': snapshot.etag } : {}, maxBytes: 2 * 1024 * 1024 }); if (result.status !== 200 && result.status !== 304) throw new Error(`配置请求失败（${result.status}）`); response = result; break } catch (error) { lastError = error }
      }
      if (!response) throw lastError || new Error('配置请求失败')
      if (response.status === 304 || sha256(response.text) === snapshot.hash) sourceState.syncMessage = '已是最新配置'
      else {
        const sources = extractSourceFeed(response.text, sourceState.sources)
        // Preserve identities referenced by history; removed entries remain addressable by existing records.
        for (const old of sourceState.sources) if (!sources.some(x => x.id === old.id)) sources.push({ ...old, enabled: false })
        const next: Snapshot = { sources, hash: sha256(response.text), checksum: sha256(JSON.stringify(sources)), etag: response.headers.etag || '', version: /@version\s+([^\s]+)/.exec(response.text)?.[1] || '更新配置', at: Date.now() }
        if (!valid(next)) throw new Error('配置校验失败')
        const slot = readLocal(`${PREFIX}config:active`) === 'B' ? 'A' : 'B'; writeLocal(`${PREFIX}config:${slot}`, next)
        if (!valid(readLocal(`${PREFIX}config:${slot}`))) throw new Error('配置保存校验失败')
        writeLocal(`${PREFIX}config:active`, slot); Object.assign(snapshot, next); sourceState.sources = sources; sourceState.version = next.version
        const available = selectableSources()
        if (!available.some(source => source.id === sourceState.defaultSourceId)) {
          const replacement = pickReplacementSource(available, sourceById(sourceState.defaultSourceId)?.name || '')
          if (replacement) {
            sourceState.defaultSourceId = replacement.id
            preferences()
            sourceState.syncMessage = `配置已更新，默认片库已切换为 ${replacement.name}`
          } else sourceState.syncMessage = '配置更新成功'
        } else sourceState.syncMessage = '配置更新成功'
      }
    } catch { sourceState.syncMessage = '更新暂不可用，继续使用已有配置' }
    finally {
      if (verifyCurrent) {
        const switched = await recoverDefaultSource(sourceState.defaultSourceId)
        if (switched) sourceState.syncMessage = `默认片库不可用，已切换为 ${switched.name}`
      }
      sourceState.syncAt = Date.now(); writeLocal(`${PREFIX}sync:at`, sourceState.syncAt); writeLocal(`${PREFIX}sync:message`, sourceState.syncMessage); sourceState.syncing = false
    }
  })().finally(() => { syncing = undefined })
  return syncing
}
