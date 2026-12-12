import test from 'node:test'
import assert from 'node:assert/strict'
import { loadCatalog, searchCatalog } from '../src/services/catalog'
import { sourceState, selectSource, selectableSources } from '../src/services/source-store'
import { BUILTIN_SOURCES } from '../src/domain/sources'
import {orderedSources} from '../src/domain/source-policy'

const payload = (found = true) => ({ code: 1, page: 1, pagecount: 1, list: found ? [{ vod_id: 1, vod_name: '测试剧', vod_year: '2026', type_name: '国产剧' }] : [] })
async function mockRequests(handler: (url: string, index: number) => unknown, run: (urls: string[]) => Promise<void>) {
  const previous = (globalThis as any).uni, urls: string[] = []
  const memory = new Map()
  ;(globalThis as any).uni = { getStorageSync: (key: string) => memory.get(key), setStorageSync: (key: string, value: unknown) => memory.set(key,value), request(options: any) {
    urls.push(options.url); let cancelled = false
    queueMicrotask(() => { if (!cancelled) { const value = handler(options.url, urls.length - 1); value instanceof Error ? options.fail({errMsg:value.message}) : options.success({statusCode:200,data:JSON.stringify(value),header:{}}) } })
    return { abort() { cancelled = true; options.fail({errMsg:'abort'}) } }
  } }
  sourceState.sources = BUILTIN_SOURCES.map(x=>({...x})); sourceState.online = true; selectSource('feed-c9e831dbeb91')
  try { await run(urls) } finally { (globalThis as any).uni = previous }
}
test('Healthy directory access preserves the selected provider despite ranking changes', async () => {
  await mockRequests(() => payload(), async urls => {
    selectSource('ok'); const result = await loadCatalog()
    assert.equal(result.source.id, 'ok'); assert.equal(sourceState.defaultSourceId,'ok'); assert.equal(urls.length,1)
  })
})
test('Empty search never requests another provider or changes the default', async()=>{
  await mockRequests(()=>payload(false),async urls=>{const result=await searchCatalog('不存在');assert.equal(urls.length,1);assert.equal(result.changed,false);assert.equal(sourceState.defaultSourceId,'feed-c9e831dbeb91')})
})
test('Directory errors never fall back or change source-specific category IDs',async()=>{
  await mockRequests(url=>new URL(url).searchParams.get('ac')==='list'?{...payload(false),class:[{type_id:'old-category',type_name:'国产剧'}]}:new Error('unavailable'),async urls=>{await assert.rejects(loadCatalog({category:'old-category'}));assert.equal(urls.length,2);assert.match(urls[1],/t=old-category/);assert.equal(sourceState.defaultSourceId,'feed-c9e831dbeb91')})
})
test('Invalidated successful searches cannot publish a result',async()=>{
  await mockRequests(()=>payload(),async()=>{await assert.rejects(searchCatalog('过期',{canCommit:()=>false}),/取消/);assert.equal(sourceState.defaultSourceId,'feed-c9e831dbeb91')})
})
test('Excluded historical APIs stay hidden while new upstream additions become selectable after retained sources',async()=>{
  await mockRequests(()=>payload(),async()=>{
    sourceState.sources.push({...BUILTIN_SOURCES[0],id:'new-upstream',name:'新源',api:'https://new-upstream.example.com/api.php/provide/vod/'})
    assert.equal(selectableSources().some(source=>source.id==='wuyou'),false)
    assert.equal(selectableSources().at(-1)?.id,'new-upstream')
    selectSource('new-upstream');assert.equal(sourceState.defaultSourceId,'new-upstream')
  })
})

test('Unknown region metadata never penalizes or switches an otherwise responding directory',async()=>{
  await mockRequests(url=>new URL(url).searchParams.get('ac')==='list'?{list:[],class:[{type_id:4,type_name:'动漫片'}]}:{code:1,page:1,pagecount:1,list:[{vod_id:1,vod_name:'地区未标注的动画',type_id:4,type_name:'动漫片',vod_year:new Date().getFullYear()}]},async()=>{
    sourceState.sources.find(source=>source.id==='feed-c9e831dbeb91')!.api+='?fixture=region-unknown'
    const result=await loadCatalog({kind:'anime-overseas'})
    assert.equal(result.page.items.length,0);assert.equal(sourceState.defaultSourceId,'feed-c9e831dbeb91')
  })
})
