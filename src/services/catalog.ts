import type { CatalogPage, DramaDetail, SourceDefinition } from '@/domain/catalog'
import { MacCMSSource } from './catalog-source'
import { currentSource } from './source-store'
import { catalogCache } from './library'
import { BUILTIN_SOURCES, normalizeApi } from '@/domain/sources'
import { POLICY_SOURCE_DEFAULTS } from '@/domain/source-policy'
import { readLocal, writeLocal } from './storage'
import { homeCacheKey, type HomeKind } from '@/domain/home'
const verified = new Set<string>([
  ...BUILTIN_SOURCES.map(source => normalizeApi(source.api)),
  ...POLICY_SOURCE_DEFAULTS.map(source => normalizeApi(source.api)),
  ...(readLocal<string[]>('freetv:v3:directory-verified') || []),
])
class DirectorySource extends MacCMSSource {
  private async qualify(signal?: AbortSignal) {
    const api = normalizeApi(this.source.api)
    if (verified.has(api)) return
    const directory = await super.list({ signal })
    if (!directory.items.length) throw new Error('这个来源尚未确认有可用目录')
    verified.add(api); writeLocal('freetv:v3:directory-verified', [...verified].slice(-128))
  }
  override search(keyword: string, options: { page?: number; signal?: AbortSignal } = {}) {
    return verified.has(normalizeApi(this.source.api)) ? super.search(keyword, options) : this.qualify(options.signal).then(() => super.search(keyword, options))
  }
  override detail(id: string, signal?: AbortSignal) {
    return verified.has(normalizeApi(this.source.api)) ? super.detail(id, signal) : this.qualify(signal).then(() => super.detail(id, signal))
  }
}
const adapters = new Map<string, DirectorySource>()
export function adapter(source: SourceDefinition) {
  const key = `${source.id}:${normalizeApi(source.api)}`
  let value = adapters.get(key)
  if (!value) { value = new DirectorySource({...source}); adapters.set(key,value) }
  else { adapters.delete(key); adapters.set(key,value) }
  while (adapters.size > 24) adapters.delete(adapters.keys().next().value!)
  return value
}
export async function loadCatalog(options: { page?: number; category?: string; kind?: HomeKind; signal?: AbortSignal; canCommit?: () => boolean } = {}): Promise<{ source: SourceDefinition; page: CatalogPage; changed: boolean }> {
  const source = {...currentSource()}
  const page = options.kind ? await adapter(source).home(options.kind,options) : await adapter(source).list(options)
  if(options.signal?.aborted || options.canCommit?.()===false)throw new Error('请求已取消')
  catalogCache.put(options.kind ? homeCacheKey(source.id,options.kind,options.page) : `list:${source.id}:${options.category||''}:${options.page||1}`,page)
  return {source,page,changed:false}
}
export async function searchCatalog(keyword: string, options: { page?: number; signal?: AbortSignal; canCommit?: () => boolean } = {}) {
  const source={...currentSource()},page=await adapter(source).search(keyword,options)
  if(options.signal?.aborted || options.canCommit?.()===false)throw new Error('请求已取消')
  return {source,page,changed:false}
}
export async function loadDetail(source: SourceDefinition, id: string, signal?: AbortSignal): Promise<DramaDetail> { const detail = await adapter(source).detail(id, signal); catalogCache.saveDetail(detail); return detail }
