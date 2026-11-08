import test from 'node:test'
import assert from 'node:assert/strict'
import {workSelections} from '../src/services/work-selections'
import {library} from '../src/services/library'
import {resumePosition} from '../src/domain/playback'
import {parseDetail} from '../src/domain/maccms'
import {searchGroups,searchSources,searchGroup,visibleSearchGroups} from '../src/services/source-search'
import {BUILTIN_SOURCES} from '../src/domain/sources'
import type {CatalogPage,SourceAdapter} from '../src/domain/catalog'
import {sourceSwitchPrevious,type PlayQueue} from '../src/services/play-queue'
// @ts-ignore Shared JavaScript development report functions.
import {median,rankResults,tsSyncOffset} from '../scripts/source-benchmark-core.mjs'
const work=(source:string,id:string)=>parseDetail(source,{vod_id:id,vod_name:'同一部剧',vod_year:'2026',type_name:'国产剧'})
test('Cross-source search exposes only actual result groups and BF is a single page',async()=>{
  const groups=searchGroups(BUILTIN_SOURCES.slice(0,3)),signal=new AbortController().signal
  groups[0].status='done';groups[1].status='error';groups[2].items=[work(groups[2].source.id,'1')]
  assert.deepEqual(visibleSearchGroups(groups).map(group=>group.source.id),[groups[2].source.id])
  const bf=searchGroups(BUILTIN_SOURCES.filter(source=>source.id==='bf'))[0]
  await searchGroup(bf,'甲',signal,1,()=>({search:async()=>({items:[work('bf','1')],page:1,next:2,total:1740})}) as unknown as SourceAdapter)
  assert.equal(bf.items.length,1);assert.equal(bf.next,null)
})
test('Repeated failed manual choices preserve the return source and its original progress',()=>{
  const queue=(id:string,rememberSource=false):PlayQueue=>({source:BUILTIN_SOURCES[0],detail:work('xigua',id),episode:{key:'one',label:'第1集',routeId:'main',url:'https://example.com/one.m3u8',index:0},rememberSource})
  const original=sourceSwitchPrevious(queue('original'),undefined,42)
  const afterFailedB=sourceSwitchPrevious(queue('b',true),original,0)
  const afterFailedC=sourceSwitchPrevious(queue('c',true),afterFailedB,3)
  assert.equal(afterFailedC.detail.id,'original');assert.equal(afterFailedC.position,42)
  const afterSuccessfulB=sourceSwitchPrevious(queue('b'),original,18)
  assert.equal(afterSuccessfulB.detail.id,'b');assert.equal(afterSuccessfulB.position,18)
})
test('User-linked resources share a stable work, preferred source, favorites and newest history',()=>{
  library.clear();const a=work('xigua','1'),b=work('modu','2'),c=work('modu','3')
  library.toggleFavorite(a)
  const progress=(item:typeof a,updatedAt:number)=>({sourceId:item.sourceId,vodId:item.id,routeId:'main',episodeKey:'one',item,episodeLabel:'第1集',position:12,duration:100,updatedAt,ended:false})
  library.saveProgress(progress(a,10));workSelections.remember(a,b,'main');library.saveProgress(progress(b,20))
  assert.equal(library.progress().length,1);assert.equal(library.progress()[0].sourceId,'modu');assert.equal(library.favorites().length,1);assert.equal(library.favorites()[0].sourceId,'modu');assert.equal(library.isFavorite(b),true)
  workSelections.remember(b,c,'alternate');assert.equal(workSelections.key(a),workSelections.key(c));assert.equal(workSelections.get(a)?.preferred.id,'3')
  workSelections.remember(c,a,'main');assert.equal(workSelections.get(b)?.preferred.sourceId,'xigua')
  library.saveProgress(progress(b,5));assert.equal(library.progress()[0].updatedAt,20)
  library.toggleFavorite(c);assert.equal(library.favorites().length,0)
  library.clear();assert.equal(workSelections.get(a),undefined)
})
test('Old automatic mappings do not create user selections, and equal titles alone never merge works',()=>{
  library.clear();assert.notEqual(workSelections.key(work('xigua','1')),workSelections.key(work('modu','2')))
  assert.equal(resumePosition(90,100),90);assert.equal(resumePosition(101,100),0);assert.equal(resumePosition(20,100,true),0)
})
test('Parallel source results keep their input order, retain independent pages and ignore cancellation',async()=>{
  const groups=searchGroups(BUILTIN_SOURCES.slice(0,3)),page=(source:string,page=1):CatalogPage=>({items:[work(source,String(page))],next:page===1?2:null,page,total:2})
  let active=0,max=0
  const read=(source:typeof BUILTIN_SOURCES[number])=>({search:async(_keyword:string,options:any)=>{max=Math.max(max,++active);await new Promise(resolve=>setTimeout(resolve,source.id==='xigua'?20:1));active--;if(source.id==='modu')throw Error('unavailable');return page(source.id,options.page)}} as SourceAdapter)
  const controller=new AbortController();await searchSources(groups,'同片',controller.signal,()=>{},read)
  assert.ok(max<=3);assert.deepEqual(groups.map(group=>group.source.id),BUILTIN_SOURCES.slice(0,3).map(source=>source.id));assert.equal(groups[2].status,'error');assert.equal(groups[0].next,2)
  await searchGroup(groups[0],'同片',controller.signal,2,read);assert.equal(groups[0].items.length,2);assert.equal(groups[1].items.length,1)
  const cancelled=searchGroups(BUILTIN_SOURCES.slice(0,1)),abort=new AbortController();const task=searchSources(cancelled,'x',abort.signal,()=>{},read);abort.abort();await task;assert.equal(cancelled[0].items.length,0)
})
test('Development speed rankings are stable; low quality or failed decoding cannot qualify',()=>{
  const window=(mbps:number,extra={})=>({mbps,complete:true,decoded:true,hd:true,...extra})
  const row=(id:string,works:any[])=>({source:{id},works})
  const work=(a:number,b:number,extra={})=>({windows:[window(a,extra),window(b,extra)]})
  const rows=[row('b',[work(10,30),work(20,40)]),row('a',[work(40,60),work(50,70)]),row('low',[work(100,100,{hd:false}),work(100,100,{hd:false})]),row('unknown',[work(200,200),work(200,200,{decoded:false})])]
  const result=rankResults(rows);assert.equal(result[0].source.id,'a');assert.equal(result[0].speedMbps,55);assert.equal(result.find((r:any)=>r.source.id==='low').speedMbps,null);assert.equal(result.find((r:any)=>r.source.id==='unknown').speedMbps,null);assert.deepEqual(rankResults(rows),rankResults([...rows].reverse()));assert.equal(median([]),null)
  const partial=rankResults([row('partial',[work(1,1,{hd:false}),{windows:[window(3)]}])])[0]
  assert.equal(partial.quality,'mixed');assert.equal(partial.speedMbps,null)
})

test('Development decoder identifies TS packet alignment without mistaking a PNG header for video quality',()=>{
  const packets=Buffer.alloc(188*5);for(let i=0;i<5;i++)packets[i*188]=0x47
  assert.equal(tsSyncOffset(packets),0)
  const prefix=Buffer.alloc(181);prefix.write('89504e470d0a1a0a','hex')
  assert.equal(tsSyncOffset(Buffer.concat([prefix,packets])),181)
  assert.equal(tsSyncOffset(Buffer.from('89504e470d0a1a0a0000000047','hex')),undefined)
  assert.equal(tsSyncOffset(Buffer.concat([Buffer.alloc(188),packets])),undefined)
})
