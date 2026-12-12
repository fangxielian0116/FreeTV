import { reactive } from 'vue'
import { indexTitle, mergeTitles, parseTitleCatalog, suggestTitles, type IndexedTitle, type TitleSuggestion, type TitleCatalogPage } from '@/domain/title-index'
import bundledTitles from '@/data/tv-title-seed.json'
import { sha256 } from '@/domain/config-feed'
import { BUILTIN_SOURCES, DEFAULT_SOURCE, normalizeApi } from '@/domain/sources'
import { withQuery } from '@/domain/http-url'
import { currentSource } from './source-store'
import { readLocal, writeLocal } from './storage'
import { requestText } from './http'
import { AbortController } from '@/platform/cancellation'

interface NewScan { since: number; high: number; page: number }
interface Snapshot {
  version: 2; generation: number; rows: TitleSuggestion[]
  startedAt: number; completedAt: number; attemptedAt: number
  newestAt: number; oldestAt: number; archivePage: number; archiveAnchor?: string; historyDone: boolean; newScan?: NewScan
}
interface Envelope { body: string; hash: string }
const KEY = 'freetv:v3:hot-titles'
const API = BUILTIN_SOURCES.find(source => source.id === DEFAULT_SOURCE)!.api
const HOUR = 3600000, RETRY_INTERVAL = 6*HOUR, REQUEST_LIMIT = 24
const stopped = new Error('paused'), budget = new Error('budget')
export const titleSyncState = reactive({ busy: false, count: 0, updatedAt: 0, completed: 0, message: '' })
const empty = ():Snapshot=>({version:2,generation:0,rows:[],startedAt:0,completedAt:0,attemptedAt:0,newestAt:0,oldestAt:0,archivePage:1,historyDone:false})

// Both time boundaries refer to the provider's update time, not the film's release date.
// Full-catalog pages can move when shows update: locate the saved oldest timestamp
// again before backfilling. Never infer an old-time boundary from a page number alone.
export function createTitleIndex(deps: {
  read: (key: string) => unknown; write: (key: string, value: unknown) => void
  request: typeof requestText; now?: () => number; wait?: (ms: number) => Promise<void>; seed?: TitleSuggestion[]; api?: () => string
}) {
  const now = deps.now || Date.now, wait = deps.wait || (ms => new Promise(resolve => setTimeout(resolve, ms)))
  let snapshot=empty(), indexed:IndexedTitle[]=[], searchable:IndexedTitle[]=[], hydrated=false, paused=true, started=false, pending=false
  let running:Promise<void>|undefined, controller:AbortController|undefined, requestAt:number|undefined
  let requests=0, newRequests=0, phase:'new'|'old'='new'
  const seed=(deps.seed || []).map(indexTitle)
  function publish() {
    const seen=new Set<string>()
    searchable=[...indexed,...seed].filter(row=>{if(seen.has(row.normalized))return false;seen.add(row.normalized);return true})
    titleSyncState.count=searchable.length;titleSyncState.updatedAt=snapshot.completedAt;titleSyncState.completed=requests
  }
  function restore() {
    if(hydrated)return
    hydrated=true
    const valid:Snapshot[]=[]
    for(const slot of [0,1])try {
      const envelope=deps.read(`${KEY}:${slot}`) as Envelope
      if(!envelope || sha256(envelope.body)!==envelope.hash)continue
      const value=JSON.parse(envelope.body)
      if(![1,2].includes(value.version)||!Number.isSafeInteger(value.generation)||value.generation<0||!Array.isArray(value.rows))continue
      if(value.rows.some((row:TitleSuggestion)=>!row||!/^(?:xigua:)?\d+$/.test(row.id)||typeof row.title!=='string'||!row.title||row.title.length>160||/[<>\u0000-\u001f]/.test(row.title)||!['movie','tv'].includes(row.type)||!Number.isFinite(row.seenAt)||!Number.isFinite(row.rank)))continue
      if(value.version===1) {valid.push({...empty(),generation:value.generation,rows:value.rows,completedAt:Number.isFinite(value.completedAt)?value.completedAt:0});continue}
      if(['startedAt','completedAt','attemptedAt','newestAt','oldestAt'].some(key=>!Number.isFinite(value[key])||value[key]<0)||!Number.isSafeInteger(value.archivePage)||value.archivePage<1||typeof value.historyDone!=='boolean')continue
      if(value.newScan&&(!Number.isFinite(value.newScan.since)||value.newScan.since<0||!Number.isFinite(value.newScan.high)||value.newScan.high<0||!Number.isSafeInteger(value.newScan.page)||value.newScan.page<1))continue
      if(value.archiveAnchor!==undefined&&(typeof value.archiveAnchor!=='string'||value.archiveAnchor.length>6000))continue
      valid.push(value)
    } catch { /* independently validate both slots */ }
    if(valid.length)snapshot=valid.sort((a,b)=>b.generation-a.generation)[0]
    indexed=snapshot.rows.map(indexTitle);publish()
  }
  function persist(next:Snapshot,nextIndex=indexed) {
    const value={...next,generation:snapshot.generation+1},body=JSON.stringify(value)
    deps.write(`${KEY}:${value.generation%2}`,{body,hash:sha256(body)})
    snapshot=value;indexed=nextIndex;publish()
  }
  async function commit(incoming:TitleSuggestion[],patch:Partial<Snapshot>) {
    const rows=mergeTitles(snapshot.rows,incoming,now()),previous=new Map(indexed.map(row=>[row.id,row])),nextIndex:IndexedTitle[]=[]
    for(let start=0;start<rows.length;start+=100) {
      for(const row of rows.slice(start,start+100)){const old=previous.get(row.id);nextIndex.push(old?.title===row.title?{...old,...row}:indexTitle(row))}
      await wait(0)
      if(paused||controller?.signal.aborted)throw stopped
    }
    persist({...snapshot,...patch,rows},nextIndex)
  }
  async function page(number:number,since?:number):Promise<TitleCatalogPage> {
    if(requests>=REQUEST_LIMIT)throw budget
    if(requestAt!==undefined){const remaining=2000-(now()-requestAt);if(remaining>0)await wait(remaining)}
    if(paused)throw stopped
    controller=new AbortController();const signal=controller.signal
    // h is coarse. Exact timestamps are checked locally, with an hour of overlap.
    const hours=since===undefined?'':`&h=${Math.max(1,Math.ceil((now()-since)/HOUR))}`
    requestAt=now();requests++;titleSyncState.completed=requests
    const base = deps.api ? deps.api() : API
    const url = deps.api ? withQuery(normalizeApi(base), { ac: 'list', pg: number, ...(since === undefined ? {} : { h: Math.max(1, Math.ceil((now() - since) / HOUR)) }) }) : `${base}?ac=list&pg=${number}${hours}`
    const response=await deps.request(url,{signal,timeout:10000,headers:{'Cache-Control':'no-cache'},maxBytes:512*1024})
    if(paused||signal.aborted)throw stopped
    if(response.status!==200)throw Error('片名暂时无法更新')
    const result=parseTitleCatalog(response.text,now())
    if(result.page!==number)throw Error('片名分页不正确')
    return result
  }
  async function work() {
    restore();if(paused||!pending)return
    titleSyncState.busy=true
    try {
      if(!requests)persist({...snapshot,startedAt:now(),attemptedAt:now()})
      const cache=new Map<number,TitleCatalogPage>()
      if(phase==='new') {
        if(!snapshot.newestAt) {
          const first=await page(1);newRequests++;cache.set(1,first)
          if(!first.rows.length&&!first.pages)throw Error('片名列表为空')
          await commit(first.rows,{newestAt:first.newest,oldestAt:first.oldest,archivePage:1})
        } else {
          // A long catch-up must never prevent the next launch from seeing fresh
          // titles. Recheck page one, then continue the durable older checkpoint.
          const saved=snapshot.newScan||{since:Math.max(0,snapshot.newestAt-HOUR),high:snapshot.newestAt,page:1}
          const head=await page(1,saved.since);newRequests++
          const high=Math.max(saved.high,head.newest)
          const complete=!head.pages||head.pages===1||head.oldest<saved.since
          const nextPage=saved.page>head.pages?2:Math.max(2,saved.page)
          await commit(head.rows.filter(row=>row.seenAt>=saved.since),complete?{newestAt:high,newScan:undefined}:{newScan:{...saved,high,page:nextPage}})
          while(snapshot.newScan&&newRequests<8) {
            const scan=snapshot.newScan,result=await page(scan.page,scan.since);newRequests++
            const finished=!result.pages||result.page>=result.pages||result.oldest<scan.since
            const high=Math.max(scan.high,result.newest)
            await commit(result.rows.filter(row=>row.seenAt>=scan.since),finished?{newestAt:high,newScan:undefined}:{newScan:{...scan,high,page:scan.page+1}})
          }
        }
        phase='old'
      }
      if(!snapshot.historyDone&&snapshot.oldestAt) {
        const load=async(number:number)=>{let value=cache.get(number);if(!value){value=await page(number);cache.set(number,value)}return value}
        const first=await load(1),boundary=snapshot.oldestAt
        if(!first.pages)throw Error('片名列表为空')
        let lo=1,hi=first.pages
        const hint=Math.min(hi,Math.max(1,snapshot.archivePage-1)),atHint=await load(hint)
        if(snapshot.archiveAnchor===atHint.fingerprint)lo=hi=hint+1
        else {
          if(atHint.oldest<=boundary)hi=hint;else lo=hint+1
          while(lo<hi){const mid=Math.floor((lo+hi)/2),result=await load(mid);if(result.oldest<=boundary)hi=mid;else lo=mid+1}
        }
        // Include equal-time neighbours. Deduplication makes overlap harmless.
        for(let count=0,number=lo;count<6&&number<=first.pages;count++,number++) {
          const result=await load(number)
          const oldestAt=Math.min(snapshot.oldestAt,result.oldest)
          await commit(result.rows.filter(row=>row.seenAt<=boundary),{oldestAt,archivePage:number+1,archiveAnchor:result.fingerprint,historyDone:number===first.pages})
        }
      }
      persist({...snapshot,completedAt:now(),attemptedAt:now()});pending=false;titleSyncState.message='片名已更新'
    } catch(error) {
      if(paused||controller?.signal.aborted||error===stopped)return
      pending=false
      titleSyncState.message=error===budget?'已有片名可用':'更新未完成，已有片名可用'
    } finally {titleSyncState.busy=false;controller=undefined}
  }
  function startCycle(){pending=true;phase='new';requests=0;newRequests=0}
  function drain():Promise<void> {
    if(running)return running.then(()=>drain())
    if(paused||!pending)return Promise.resolve()
    running=work().finally(()=>{running=undefined});return running
  }
  return {
    restore,
    suggestions(input:string){restore();return suggestTitles(searchable,input)},
    refresh(force=false){restore();if(force&&!(running&&!paused)&&!pending)startCycle();return drain()},
    pause(){paused=true;controller?.abort()},
    resume(){restore();paused=false;if(!started||!pending&&now()-snapshot.attemptedAt>=RETRY_INTERVAL){started=true;startCycle()}return drain()},
  }
}
const seed=bundledTitles.map(([title,type],rank):TitleSuggestion=>({id:`seed-${rank}`,title,type:type==='movie'?'movie':'tv',rank:10000+rank,seenAt:0}))
export const hotTitles=createTitleIndex({read:readLocal,write:writeLocal,request:requestText,seed,api:()=>currentSource().api})
let foreground=false,playing=false
export function setTitleForeground(value:boolean){foreground=value;if(value&&!playing)void hotTitles.resume();else hotTitles.pause()}
export function setTitlePlayback(value:boolean){playing=value;if(value)hotTitles.pause();else if(foreground)void hotTitles.resume()}
export function titleSearchHistory(){const value=readLocal<unknown>(`${KEY}:history`);return Array.isArray(value)?value.filter((row):row is string=>typeof row==='string'&&!!row.trim()&&row.length<=160).slice(0,10):[]}
export function rememberTitleSearch(input:string){const title=input.trim();if(!title)return;writeLocal(`${KEY}:history`,[title,...titleSearchHistory().filter(row=>row!==title)].slice(0,10))}
