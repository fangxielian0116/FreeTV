import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import {parseDetail} from '../src/domain/maccms'
import {directRoutes} from '../src/domain/catalog'
import {resumePosition} from '../src/domain/playback'
import {AbortController} from '../src/platform/cancellation'
const detail=parseDetail('fixture',{vod_id:'1',vod_name:'测试剧',vod_year:'2026',type_name:'国产剧',vod_content:'简介',vod_play_from:'m3u8',vod_play_url:'第01集$https://example.com/1.m3u8#第02集$https://example.com/2.m3u8'})
function page(hasProgress:boolean){
  let load=(query:any)=>{},show=()=>{},hide=()=>{}
  const noop=()=>{},modules:Record<string,unknown>={
    '@/platform/target':{TV_BUILD:true},'@/platform/tv-page':{useTVPage:()=>({value:true})},'@/platform/cancellation':{AbortController},
    vue:{ref:(value:unknown)=>({value}),computed:(fn:()=>unknown)=>({get value(){return fn()}}),nextTick:(callback:()=>unknown)=>Promise.resolve().then(callback)},
    '@dcloudio/uni-app':{onLoad:(fn:typeof load)=>{load=fn},onShow:(fn:typeof show)=>{show=fn},onHide:(fn:typeof hide)=>{hide=fn},onUnload:noop,onBackPress:noop},
    '@/domain/catalog':{directRoutes},'@/domain/playback':{resumePosition},'@/services/catalog':{loadDetail:async()=>detail},
    '@/services/library':{catalogCache:{detail:()=>detail},library:{progress:()=>hasProgress?[{sourceId:'fixture',vodId:'1',item:detail,routeId:'m3u8',episodeKey:detail.routes[0].episodes[1].key,episodeLabel:'第02集',position:33,duration:100,ended:false}]:[],isFavorite:()=>false}},
    '@/services/source-store':{sourceState:{defaultSourceId:'fixture'},sourceById:()=>({id:'fixture'})},'@/services/device':{formatTime:noop,notify:noop},'@/services/play-queue':{playQueue:{set:noop}},
    '@/services/work-selections':{workSelections:{get:()=>undefined,key:(item:any)=>item.sourceId+':'+item.id}},
  }
  const source=readFileSync(new URL('../src/pages/detail/detail.vue',import.meta.url),'utf8').match(/<script setup[^>]*>([\s\S]*?)<\/script>/)![1]
  const compiled=ts.transpileModule(source+'\nexport const inspect=()=>focusRequest.value;export {refresh};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const exports:any={};vm.runInNewContext(compiled,{exports,require:(id:string)=>id.endsWith('.vue')?{}:modules[id],uni:{},console})
  load({id:'1',source:'fixture'});show()
  return {focus:()=>exports.inspect(),refresh:exports.refresh as ()=>Promise<void>,hide}
}
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('TV details initially select continue watching, and a refresh never steals focus again',async()=>{
  const screen=page(true);await settle();assert.equal(screen.focus().id,'tv-resume');const token=screen.focus().token
  await screen.refresh();await settle();assert.equal(screen.focus().token,token)
})
test('TV details without history initially select the first episode',async()=>{
  const screen=page(false);await settle();assert.equal(screen.focus().id,'episode-'+detail.routes[0].episodes[0].key)
})
