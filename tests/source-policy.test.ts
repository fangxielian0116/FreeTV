import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import * as policy from '../src/domain/source-policy'
import * as definitions from '../src/domain/sources'
import * as feed from '../src/domain/config-feed'
import * as httpUrl from '../src/domain/http-url'
import * as maccms from '../src/domain/maccms'
// @ts-ignore Development-only report selection, never bundled in the app.
import {sourceSelection} from '../scripts/source-selection-core.mjs'

function store(options:{
  defaultId?:string
  feedItems?:Array<{name:string;api:string;fmt:string}>
  probe?:(url:string)=>{status:number;text:string;headers?:Record<string,string>} | Error
}={}){
  const defaultId=options.defaultId??'ok'
  const memory=new Map<string,unknown>(),sources=definitions.BUILTIN_SOURCES.map(source=>({...source}))
  memory.set('freetv:v3:preferences',{currentId:defaultId})
  memory.set('freetv:v3:config:A',{sources,checksum:feed.sha256(JSON.stringify(sources)),hash:'old',etag:'',version:'old',at:1})
  const defaultFeed=[
    ...policy.POLICY_SOURCE_DEFAULTS.slice().reverse().map(source=>({name:source.aliases[0],api:source.id==='modu'?'https://updated.example.com/api.php/provide/vod/':source.api,fmt:'maccms10'})),
    {name:'无忧',api:'https://www.wyvod.com/api.php/provide/vod/',fmt:'maccms10'},
    {name:'自动新增源',api:'https://unreviewed.example.com',fmt:'maccms10'},
  ]
  const feedItems=options.feedItems??defaultFeed
  const modules:Record<string,unknown>={
    vue:{reactive:(value:unknown)=>value},
    '@/domain/sources':definitions,
    '@/domain/source-policy':policy,
    '@/domain/config-feed':feed,
    '@/domain/http-url':httpUrl,
    '@/domain/maccms':maccms,
    './storage':{readLocal:(key:string)=>memory.get(key),writeLocal:(key:string,value:unknown)=>memory.set(key,value)},
    './http':{requestText:async(url:string)=>{
      if(url.includes('raw.githubusercontent.com')||url.includes('gh-proxy.com')){
        return {status:200,text:'const COLLECT_GROUPS='+JSON.stringify([{sec:'采集源',src:'✅ 可用',items:feedItems}]),headers:{}}
      }
      const result=options.probe?.(url)
      if(result instanceof Error)throw result
      return result??{status:200,text:JSON.stringify({code:1,list:[{vod_id:1,vod_name:'片'}],class:[{type_id:1,type_name:'电影'}]}),headers:{}}
    }},
  }
  const code=ts.transpileModule(readFileSync(new URL('../src/services/source-store.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const exports:any={};vm.runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in modules,id);return modules[id]}})
  return exports as typeof import('../src/services/source-store')
}

test('An existing configuration gains all 18 tested sources without an upstream request and keeps its valid default',()=>{
  const value=store();assert.equal(value.sourceState.defaultSourceId,'ok')
  assert.equal(policy.RETAINED_SOURCE_IDS.length,18)
  assert.equal(policy.SOURCE_ORDER.at(-1),'ok')
  assert.deepEqual(value.selectableSources().map(source=>source.id),[...policy.SOURCE_ORDER])
  assert.equal(value.sourceById('wuyou')?.name,'无忧')
  for(const id of ['xigua','qiyi','bf','wuyou','tiantang','feifan'])assert.ok(!value.selectableSources().some(source=>source.id===id))
  assert.equal(value.sourceById('feed-844b8cc8dff7')?.name,'金鹰')
  assert.equal(store({defaultId:'wuyou'}).sourceState.defaultSourceId,'feed-c9e831dbeb91')
  assert.equal(store({defaultId:'xigua'}).sourceState.defaultSourceId,'feed-c9e831dbeb91')
})

test('Configuration refresh updates APIs, keeps retained sources first, keeps rejected APIs out, and admits new upstream sources',async()=>{
  const value=store();await value.syncSources()
  assert.equal(value.sourceState.syncMessage,'配置更新成功')
  assert.equal(value.sourceState.defaultSourceId,'ok')
  assert.match(value.sourceById('modu')!.api,/updated\.example\.com/)
  assert.deepEqual(value.selectableSources().slice(0,18).map(source=>source.id),[...policy.SOURCE_ORDER])
  assert.equal(value.selectableSources().some(source=>source.id==='wuyou'),false)
  const added=value.selectableSources().find(source=>source.name==='自动新增源')!
  assert.ok(added);value.selectSource(added.id);assert.equal(value.sourceState.defaultSourceId,added.id)
})

test('Upstream removal of the active default automatically switches to a matching replacement or first selectable source',async()=>{
  const value=store({
    defaultId:'feed-c9e831dbeb91',
    feedItems:[
      {name:'360',api:'https://360zy.com/api.php/provide/vod/at/json',fmt:'maccms10'},
      {name:'西瓜3',api:'https://xgzy3.example.com/api.php/provide/vod/',fmt:'maccms10'},
    ],
  })
  await value.syncSources()
  assert.equal(value.currentSource().name,'西瓜3')
  assert.match(value.sourceState.syncMessage,/默认片库已切换为 西瓜3/)
})

test('Runtime recovery switches away from an unreachable default source while leaving healthy or offline setups unchanged',async()=>{
  const broken=store({
    defaultId:'feed-c9e831dbeb91',
    probe:url=>url.includes('xgzy.tv')?new Error('timeout'):{status:200,text:JSON.stringify({code:1,list:[{vod_id:1,vod_name:'片'}],class:[{type_id:1,type_name:'电影'}]})},
  })
  const switched=await broken.recoverDefaultSource()
  assert.equal(switched?.id,'360')
  assert.equal(broken.sourceState.defaultSourceId,'360')

  const offline=store({
    defaultId:'feed-c9e831dbeb91',
    probe:()=>new Error('offline'),
  })
  assert.equal(await offline.recoverDefaultSource(),undefined)
  assert.equal(offline.sourceState.defaultSourceId,'feed-c9e831dbeb91')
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
