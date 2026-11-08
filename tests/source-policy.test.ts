import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import * as policy from '../src/domain/source-policy'
import * as definitions from '../src/domain/sources'
import * as feed from '../src/domain/config-feed'
// @ts-ignore Development-only report selection, never bundled in the app.
import {sourceSelection} from '../scripts/source-selection-core.mjs'

function store(defaultId='bf'){
  const memory=new Map<string,unknown>(),sources=definitions.BUILTIN_SOURCES.map(source=>({...source}))
  memory.set('freetv:v3:preferences',{currentId:defaultId})
  memory.set('freetv:v3:config:A',{sources,checksum:feed.sha256(JSON.stringify(sources)),hash:'old',etag:'',version:'old',at:1})
  const updated=[...policy.POLICY_SOURCE_DEFAULTS].reverse().map(source=>({name:source.aliases[0],api:source.id==='modu'?'https://updated.example.com/api.php/provide/vod/':source.api,fmt:'maccms10'}))
  updated.push({name:'未经测试',api:'https://unreviewed.example.com',fmt:'maccms10'})
  const modules:Record<string,unknown>={vue:{reactive:(value:unknown)=>value},'@/domain/sources':definitions,'@/domain/source-policy':policy,'@/domain/config-feed':feed,'./storage':{readLocal:(key:string)=>memory.get(key),writeLocal:(key:string,value:unknown)=>memory.set(key,value)},'./http':{requestText:async()=>({status:200,text:'const COLLECT_GROUPS='+JSON.stringify([{sec:'采集源',items:updated}]),headers:{}})}}
  const code=ts.transpileModule(readFileSync(new URL('../src/services/source-store.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const exports:any={};vm.runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in modules,id);return modules[id]}})
  return exports as typeof import('../src/services/source-store')
}

test('An existing configuration gains all 18 tested sources without an upstream request and keeps its valid default',()=>{
  const value=store();assert.equal(value.sourceState.defaultSourceId,'bf')
  assert.equal(policy.RETAINED_SOURCE_IDS.length,18)
  assert.equal(policy.SOURCE_ORDER.at(-1),'bf')
  assert.deepEqual(value.selectableSources().map(source=>source.id),[...policy.SOURCE_ORDER])
  assert.equal(value.sourceById('wuyou')?.name,'无忧')
  for(const id of ['wuyou','tiantang','feifan'])assert.ok(!value.selectableSources().some(source=>source.id===id))
  assert.equal(value.sourceById('feed-844b8cc8dff7')?.name,'金鹰')
  assert.equal(store('wuyou').sourceState.defaultSourceId,'xigua')
})

test('Configuration refresh can update source information but cannot add an untested option or reorder tested sources',async()=>{
  const value=store();await value.syncSources()
  assert.equal(value.sourceState.syncMessage,'配置更新成功')
  assert.equal(value.sourceState.defaultSourceId,'bf')
  assert.match(value.sourceById('modu')!.api,/updated\.example\.com/)
  assert.deepEqual(value.selectableSources().map(source=>source.id),[...policy.SOURCE_ORDER])
  const unreviewed=value.sourceState.sources.find(source=>source.name==='未经测试')!
  assert.ok(unreviewed);assert.throws(()=>value.selectSource(unreviewed.id))
})

test('Development selection caps extreme speed, rewards verified coverage, and excludes low or failed media',()=>{
  const work=(hd=true)=>({windows:[1,2].map(()=>({complete:true,decoded:true,hd,mbps:6,headroom:2}))})
  const source=(id:string,works:any[],speed=6)=>({source:{id},works:works.map(w=>({...w,windows:w.windows?.map((window:any)=>({...window,mbps:speed}))}))})
  const robust=source('robust',[work(),work(),work(),work()]),sparse=source('sparse',[work(),work(),{status:'missing'},{status:'missing'}],500)
  const mixed=source('mixed',[work(),work(),work(),work(false)]),low=source('low',[work(false),work(false)]),failed=source('failed',[{status:'connection-error'}])
  const coverage=[robust,sparse,mixed,low,failed].map(row=>({source:row.source,works:Array.from({length:8},(_,index)=>index<(row===sparse?2:8)?{vodId:'1',url:'https://example.com/video'}:{})}))
  const rows=[sparse,mixed,robust,low,failed],selection=sourceSelection(rows,coverage)
  assert.deepEqual(selection.retained.map((row:any)=>row.source.id),['robust','sparse'])
  assert.equal(selection.retained[1].components.speed,20)
  assert.deepEqual(sourceSelection([...rows].reverse(),coverage).retained,selection.retained)
  assert.deepEqual(new Set(selection.excluded.map((row:any)=>row.source.id)),new Set(['mixed','low','failed']))
  assert.equal(sourceSelection(rows,coverage,1).retained.length,1)
})
