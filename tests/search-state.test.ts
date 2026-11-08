import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import {AbortController} from '../src/platform/cancellation'
import {itemKey,type CatalogPage,type SourceAdapter} from '../src/domain/catalog'
import {searchGroups,searchGroup,searchSources,visibleSearchGroups} from '../src/services/source-search'
import {BUILTIN_SOURCES} from '../src/domain/sources'
import {readSearchQuery} from '../src/domain/search-query'

function page(request:()=>Promise<CatalogPage>,otherRequest:()=>Promise<CatalogPage>=async()=>empty) {
  const noop=()=>{};let hide=()=>{}
  const modules:Record<string,unknown>={
    '@/platform/target':{TV_BUILD:false},'@/platform/tv-page':{useTVPage:noop},
    '@/services/title-index':{rememberTitleSearch:noop},'@/domain/search-query':{readSearchQuery},
    '@/platform/cancellation':{AbortController},vue:{ref:(value:unknown)=>({value}),computed:(get:()=>unknown)=>({get value(){return get()}}),nextTick:async()=>{}},
    '@dcloudio/uni-app':{onLoad:noop,onShow:noop,onHide:(callback:()=>void)=>{hide=callback},onUnload:noop},
    '@/domain/catalog':{itemKey},'@/services/catalog':{searchCatalog:async()=>({source:{id:'fixture'},page:await request()})},
    '@/services/source-store':{sourceState:{defaultSourceId:'fixture'},currentSource:()=>({id:'fixture',name:'Fixture'}),selectableSources:()=>[{...BUILTIN_SOURCES[0],id:'fixture'},{...BUILTIN_SOURCES[1],id:'other'}]},
    '@/services/source-search':{searchGroups,visibleSearchGroups,searchSources:(groups:any,keyword:string,signal:any,update:()=>void)=>searchSources(groups,keyword,signal,update,()=>({search:otherRequest}) as unknown as SourceAdapter),searchGroup:(group:any,keyword:string,signal:any,page:number)=>searchGroup(group,keyword,signal,page,()=>({search:otherRequest}) as unknown as SourceAdapter)},
  }
  const code=readFileSync(new URL('../src/pages/search/search.vue',import.meta.url),'utf8').match(/<script setup[^>]*>([\s\S]*?)<\/script>/)![1]
  const compiled=ts.transpileModule(code+`\nexport const enter=(value:string)=>{input.value=value;search()};export const expand=continueSearch;export const groups=()=>otherGroups.value;export const retryOther=()=>loadOther(otherGroups.value[0]);export const inspect=()=>({empty:showNoResults.value,busy:busy.value,error:error.value});`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const exports:Record<string,unknown>={}
  vm.runInNewContext(compiled,{exports,require:(id:string)=>{if(id.endsWith('.vue'))return {};if(!(id in modules))throw Error('Missing search test dependency '+id);return modules[id]},uni:{},Date,console})
  return {enter:exports.enter as (value:string)=>void,inspect:exports.inspect as ()=>{empty:boolean;busy:boolean;error:string},hide:()=>hide(),expand:exports.expand as ()=>void,groups:exports.groups as ()=>any[],retryOther:exports.retryOther as ()=>Promise<void>}
}
const empty:CatalogPage={items:[],page:1,next:null,total:0}
const settled=()=>new Promise(resolve=>setImmediate(resolve))
test('Phone search shows no empty message before submitting, then shows it for a successful empty response',async()=>{
  const screen=page(async()=>empty);assert.equal(screen.inspect().empty,false)
  screen.enter('');assert.equal(screen.inspect().empty,false)
  screen.enter('不存在的片名');assert.equal(screen.inspect().busy,true);assert.equal(screen.inspect().empty,false)
  await settled();assert.equal(screen.inspect().empty,true);assert.equal(screen.inspect().error,'')
})
test('Phone search reports a request error without also claiming there were no matching films',async()=>{
  const screen=page(async()=>{throw Error('请求超时')});screen.enter('狂飙');await settled()
  assert.equal(screen.inspect().error,'请求超时');assert.equal(screen.inspect().empty,false)
})
test('Leaving during a search cannot turn an incomplete request into an empty result',async()=>{
  let release:(value:CatalogPage)=>void=()=>{}
  const screen=page(()=>new Promise(resolve=>{release=resolve}));screen.enter('狂飙');screen.hide()
  release(empty);await settled();assert.equal(screen.inspect().busy,false);assert.equal(screen.inspect().empty,false)
})

test('Returning to expanded search can retry a request cancelled while opening a film',async()=>{
  let release!:(page:CatalogPage)=>void,calls=0
  const screen=page(async()=>empty,()=>++calls===1?new Promise(resolve=>{release=resolve}):Promise.resolve({...empty,items:[{sourceId:'other',id:'one'} as any]}))
  screen.enter('甲');await settled();screen.expand();assert.equal(screen.groups()[0].status,'loading');screen.hide();release(empty);await settled();assert.equal(screen.groups()[0].status,'error');await screen.retryOther();assert.equal(screen.groups()[0].status,'done');assert.equal(screen.groups()[0].items.length,1)
})
