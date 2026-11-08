import test from 'node:test'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { indexTitle, mergeTitles, parseTitleCatalog, suggestTitles, type TitleSuggestion } from '../src/domain/title-index'
import { sha256 } from '../src/domain/config-feed'
import { createTitleIndex, hotTitles, titleSyncState } from '../src/services/title-index'

const now=Date.UTC(2026,10,8,8),HOUR=3600000
const row=(id:string,title:string,rank=0):TitleSuggestion=>({id,title,type:'tv',rank,seenAt:now})
const stamp=(time:number)=>new Date(time+8*HOUR).toISOString().slice(0,19).replace('T',' ')
const movie=(id:number,time=now-id*HOUR)=>({vod_id:id,vod_name:`片名${id}`,type_name:'国产剧',vod_time:stamp(time)})
const body=(list:ReturnType<typeof movie>[],page=1,pages=1)=>JSON.stringify({code:1,list,page,pagecount:pages})
const latest=(disk:Map<string,unknown>)=>[...disk.values()].map((v:any)=>JSON.parse(v.body)).sort((a,b)=>b.generation-a.generation)[0]
function fixture(options:{count?:number;pageSize?:number;disk?:Map<string,unknown>}={}) {
  const disk=options.disk||new Map<string,unknown>(),calls:string[]=[],delays:number[]=[]
  let clock=now,rows=Array.from({length:options.count??80},(_,i)=>movie(i+1)),fail=false
  const deps={read:(key:string)=>disk.get(key),write:(key:string,value:unknown)=>disk.set(key,value),now:()=>clock,
    wait:async(ms:number)=>{delays.push(ms);clock+=ms},request:async(url:string)=>{
      calls.push(url);if(fail)throw Error('offline')
      const q=new URL(url).searchParams,number=Number(q.get('pg')),h=Number(q.get('h'))
      const selected=rows.filter(row=>!h||Date.parse(row.vod_time.replace(' ','T')+'+08:00')>=clock-h*HOUR)
      const pages=Math.ceil(selected.length/(options.pageSize??2)),start=(number-1)*(options.pageSize??2)
      return {status:200,headers:{},text:body(selected.slice(start,start+(options.pageSize??2)),number,pages)}
    }}
  return {disk,calls,delays,deps,make:()=>createTitleIndex(deps),advance:(ms:number)=>{clock+=ms},setRows:(value:typeof rows)=>{rows=value},rows:()=>rows,setFail:(value:boolean)=>{fail=value}}
}

test('Bundled titles support local Chinese, traditional, initials and pinyin matching',()=>{
  assert.ok(hotTitles.suggestions('LJX').some(item=>item.title==='临江仙'))
  assert.ok(hotTitles.suggestions('linjiangxian').some(item=>item.title==='临江仙'))
  assert.ok(titleSyncState.count>2500)
  const rows=[row('1','狂飙'),row('2','長安十二時辰'),row('3','重庆森林'),row('4','长津湖')].map(indexTitle)
  for(const query of ['kb','KB','kuangb','狂','飙'])assert.equal(suggestTitles(rows,query)[0].id,'1')
  assert.equal(suggestTitles(rows,'长安')[0].id,'2');assert.equal(suggestTitles(rows,'cqsl')[0].id,'3');assert.equal(suggestTitles(rows,'cjh')[0].id,'4')
  assert.equal(suggestTitles(rows,'doesnotexist').length,0)
})

test('Catalog validates timestamps and ordered pages, excludes inappropriate categories and accepts an empty update window',()=>{
  assert.throws(()=>parseTitleCatalog('<html>blocked</html>',now))
  assert.throws(()=>parseTitleCatalog('{"list":[]}',now))
  assert.throws(()=>parseTitleCatalog(body([{...movie(1),vod_time:'not a date'}]),now))
  assert.throws(()=>parseTitleCatalog(body([movie(2),movie(1)]),now))
  assert.throws(()=>parseTitleCatalog(body([],2,5),now))
  const parsed=parseTitleCatalog(body([movie(1),{...movie(2),type_name:'伦理片'},movie(3)]),now)
  assert.deepEqual(parsed.rows.map(row=>row.id),['xigua:1','xigua:3'])
  assert.equal(parsed.oldest,now-3*HOUR)
  assert.equal(parseTitleCatalog(body([],1,0),now).rows.length,0)
})

test('Collected titles do not expire or stop at ten thousand; duplicate names are merged',()=>{
  const merged=mergeTitles([{...row('0','老电影'),seenAt:now-3650*86400000},row('1','狂飙')],[row('2','狂飙')],now)
  assert.equal(merged.length,2);assert.ok(merged.some(row=>row.title==='老电影'))
  const many=Array.from({length:10020},(_,i)=>row(String(i),'热剧'+i))
  const accumulated=mergeTitles(many,[row('10020','本轮新增片名')],now)
  assert.equal(accumulated.length,10021)
  assert.ok(accumulated.some(row=>row.id==='10019'));assert.ok(accumulated.some(row=>row.title==='本轮新增片名'))
})

test('Snapshots above ten thousand are restored, retained on disk, and fully searchable alongside bundled titles',async()=>{
  const titles=Array.from({length:10020},(_,i)=>row(String(i),'累计片名'+i))
  const stored={version:2,generation:1,rows:titles,startedAt:now,completedAt:now,attemptedAt:now,newestAt:now,oldestAt:now,archivePage:1,historyDone:true}
  const text=JSON.stringify(stored),disk=new Map<string,unknown>([['freetv:v3:hot-titles:1',{body:text,hash:sha256(text)}]])
  const f=fixture({disk}),seed=[row('seed-0','内置独有片名')]
  const service=createTitleIndex({...f.deps,seed})
  assert.equal(service.suggestions('累计片名10019')[0]?.id,'10019')
  assert.equal(service.suggestions('内置独有片名')[0]?.title,'内置独有片名')
  assert.equal(titleSyncState.count,10021)
  await service.resume()
  assert.ok(latest(disk).rows.length>=10020)
  const restarted=createTitleIndex({...f.deps,seed})
  assert.equal(restarted.suggestions('累计片名10019')[0]?.id,'10019')
  assert.equal(restarted.suggestions('内置独有片名')[0]?.title,'内置独有片名')
})

test('Every synchronization round observes its request budget and resumes unfinished work next round',async()=>{
  const f=fixture({count:8000});await f.make().resume();f.advance(5*HOUR)
  f.setRows([...Array.from({length:36},(_,i)=>movie(10000+i,now+4*HOUR-i*1000)),...f.rows()])
  let previous=latest(f.disk)
  for(let round=0;round<2;round++){
    const before=f.calls.length;await f.make().resume();const after=latest(f.disk),requests=f.calls.length-before
    assert.ok(requests<=24,`Round used ${requests} requests`)
    if(!round)assert.equal(requests,24,'Exercise exhaustion, not only a short round')
    assert.ok(after.oldestAt<previous.oldestAt)
    assert.ok(after.rows.length>previous.rows.length)
    assert.ok(after.newScan);previous=after
  }
})

test('Each load collects latest titles and advances into older pages, beyond the former four-page loop',async()=>{
  const f=fixture(),first=f.make();await first.resume()
  const before=latest(f.disk);assert.equal(before.version,2);assert.equal(before.rows.length,12)
  assert.ok(before.startedAt<=before.completedAt);assert.equal(before.archivePage,7)
  assert.equal(before.oldestAt,now-12*HOUR)
  const next=f.make();await next.resume();const after=latest(f.disk)
  assert.ok(after.rows.length>before.rows.length);assert.ok(after.oldestAt<before.oldestAt)
  assert.ok(f.calls.some(url=>Number(new URL(url).searchParams.get('pg'))>4))
  assert.ok(f.delays.filter(ms=>ms>0).every(ms=>ms>=2000))
})

test('Newer timestamps are synchronized while old backfill survives insertion and deletion that move page offsets',async()=>{
  const f=fixture(),first=f.make();await first.resume();const before=latest(f.disk)
  f.advance(2*HOUR)
  const additions=Array.from({length:6},(_,i)=>({...movie(100+i,now+HOUR-i*1000),vod_name:`新片${i}`}))
  // Remove a formerly indexed row from the online catalog; local accumulated names survive.
  f.setRows([...additions,...f.rows().filter(row=>row.vod_id!==2)])
  const next=f.make();await next.resume();const after=latest(f.disk)
  assert.ok(next.suggestions('新片0').length);assert.ok(after.newestAt>before.newestAt)
  assert.ok(after.oldestAt<before.oldestAt);assert.ok(after.rows.some((row:TitleSuggestion)=>row.title==='片名2'))
  const expected=f.rows().filter(row=>{const t=Date.parse(row.vod_time.replace(' ','T')+'+08:00');return t>=after.oldestAt&&t<=before.oldestAt})
  for(const item of expected)assert.ok(after.rows.some((row:TitleSuggestion)=>row.id===`xigua:${item.vod_id}`),`Skipped ${item.vod_name}`)
})

test('A timestamp shared across more than six pages does not trap archive progress',async()=>{
  const f=fixture({count:60});f.setRows(f.rows().map(row=>({...row,vod_time:stamp(now-HOUR)})))
  await f.make().resume();const first=latest(f.disk);await f.make().resume();const second=latest(f.disk)
  assert.ok(second.rows.length>first.rows.length);assert.ok(second.archivePage>first.archivePage)
})

test('A large new-title window checkpoints pages and commits its newest boundary only after the window completes',async()=>{
  const f=fixture({count:12});await f.make().resume();const before=latest(f.disk)
  f.advance(5*HOUR)
  const additions=Array.from({length:36},(_,i)=>movie(100+i,now+4*HOUR-i*1000))
  f.setRows([...additions,...f.rows()]);const count=f.calls.length
  await f.make().resume();const partial=latest(f.disk)
  assert.equal(partial.newestAt,before.newestAt);assert.equal(partial.newScan.page,9)
  assert.ok(f.calls.length-count<=24)
  await f.make().resume();assert.equal(latest(f.disk).newScan.page,16)
  // Catalog deletions can shrink the window below the durable next page.
  // Restart the overlapping scan instead of becoming stuck on a missing page.
  f.setRows(f.rows().filter(row=>row.vod_id<100||row.vod_id>=112))
  for(let i=0;i<5&&latest(f.disk).newScan;i++)await f.make().resume()
  const done=latest(f.disk);assert.equal(done.newScan,undefined);assert.equal(done.newestAt,now+4*HOUR)
  for(const item of additions)assert.ok(done.rows.some((row:TitleSuggestion)=>row.id===`xigua:${item.vod_id}`))
})

test('Failures preserve boundaries and names; warm resumes observe six-hour spacing and manual retry remains available',async()=>{
  const f=fixture({count:12}),service=f.make();await service.resume();const before=latest(f.disk),count=f.calls.length
  service.pause();f.advance(HOUR);await service.resume();assert.equal(f.calls.length,count)
  f.setFail(true);f.advance(6*HOUR);await service.resume();const failed=latest(f.disk)
  assert.equal(failed.completedAt,before.completedAt);assert.equal(failed.oldestAt,before.oldestAt)
  assert.equal(failed.newestAt,before.newestAt);assert.equal(failed.rows.length,before.rows.length)
  f.setFail(false);await service.refresh(true);assert.ok(latest(f.disk).completedAt>before.completedAt)
})

test('Every load checks the latest page even while a large older new-title window is still catching up',async()=>{
  const f=fixture({count:12});await f.make().resume();f.advance(5*HOUR)
  f.setRows([...Array.from({length:36},(_,i)=>movie(100+i,now+4*HOUR-i*1000)),...f.rows()])
  await f.make().resume();assert.ok(latest(f.disk).newScan)
  f.setRows([{...movie(200,now+4*HOUR+1000),vod_name:'刚上线的新片'},...f.rows()])
  const next=f.make();await next.resume()
  assert.equal(next.suggestions('刚上线')[0]?.title,'刚上线的新片')
  assert.ok(latest(f.disk).newScan,'The test must still be exercising an incomplete window')
})

test('Version-one migration retains old titles and a corrupt newest slot falls back to the other snapshot',async()=>{
  const old={version:1,generation:4,rows:[{...row('1','旧收录'),seenAt:now-365*86400000}],next:7,cycleAt:0,completedAt:now-1000,archivePage:4}
  const text=JSON.stringify(old),disk=new Map<string,unknown>([['freetv:v3:hot-titles:0',{body:text,hash:sha256(text)}]])
  const f=fixture({disk}),service=f.make();assert.ok(service.suggestions('旧收录').length);await service.resume()
  assert.equal(latest(disk).version,2);assert.ok(service.suggestions('旧收录').length)
  const newest=[...disk.entries()].sort((a,b)=>JSON.parse((b[1] as any).body).generation-JSON.parse((a[1] as any).body).generation)[0]
  disk.set(newest[0],{body:'corrupt',hash:'bad'});assert.ok(f.make().suggestions('旧收录').length)
})

test('A failed snapshot write never publishes uncommitted titles or time boundaries',async()=>{
  const f=fixture();let fail=false
  const service=createTitleIndex({...f.deps,write:(key,value)=>{if(fail)throw Error('disk full');f.disk.set(key,value)},request:async url=>{const result=await f.deps.request(url);fail=true;return result}})
  await service.resume();assert.deepEqual(service.suggestions('片名'),[]);assert.equal(latest(f.disk).newestAt,0)
})

test('Playback pause aborts in-flight work; rapid resume retries the uncommitted page without losing progress',async()=>{
  const f=fixture({count:12});let calls=0,release=()=>{}
  const service=createTitleIndex({...f.deps,request:async url=>{calls++;if(calls===1)await new Promise<void>(resolve=>{release=resolve});return f.deps.request(url)}})
  const first=service.resume();service.pause();const second=service.resume();release();await Promise.all([first,second])
  assert.equal(latest(f.disk).rows.length,12);assert.equal(titleSyncState.busy,false)
  service.pause();const before=calls;await service.refresh(true);assert.equal(calls,before);await service.resume();assert.ok(calls>before)
})

test('Ten thousand titles return at most eight suggestions within the 100ms budget',()=>{
  const rows=Array.from({length:10000},(_,i)=>indexTitle(row(String(i),'热门剧集'+i,i)))
  suggestTitles(rows,'rm');const times:number[]=[]
  for(const query of ['r','rm','rmjj','remen','热','热门剧集99']){const start=performance.now();assert.ok(suggestTitles(rows,query).length<=8);times.push(performance.now()-start)}
  assert.ok(Math.max(...times)<100,`Slowest search took ${Math.max(...times).toFixed(1)}ms`)
  console.log(`TITLE_SEARCH_BENCHMARK 10000 titles: max ${Math.max(...times).toFixed(1)}ms`)
})
