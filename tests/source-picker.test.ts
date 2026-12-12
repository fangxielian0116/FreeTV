import test from 'node:test'
import assert from 'node:assert/strict'
import {SourcePicker,type PickerModel,type PickerSelection} from '../src/services/source-picker'
import {sourceState} from '../src/services/source-store'
import {BUILTIN_SOURCES} from '../src/domain/sources'
import {parseDetail} from '../src/domain/maccms'
import {workSelections} from '../src/services/work-selections'
import {POLICY_SOURCE_DEFAULTS} from '../src/domain/source-policy'
const row=(title='测试剧',year='2026')=>({vod_id:'1',vod_name:title,vod_year:year,type_name:'国产剧',vod_play_from:'m3u8',vod_play_url:'第1集$https://example.com/one.m3u8#第2集$https://example.com/two.m3u8'})
const tick=()=>new Promise(resolve=>setImmediate(resolve))
async function scenario(candidate:ReturnType<typeof row>,run:(screen:{picker:SourcePicker;model:()=>PickerModel;selected:PickerSelection[];closed:()=>number})=>Promise<void>){
  const old=(globalThis as any).uni,oldSources=sourceState.sources;workSelections.clear();sourceState.sources=[{...POLICY_SOURCE_DEFAULTS[0]}]
  const memory=new Map<string,unknown>();(globalThis as any).uni={getStorageSync:(key:string)=>memory.get(key),setStorageSync:(key:string,value:unknown)=>memory.set(key,value),request(options:any){let cancelled=false;queueMicrotask(()=>{if(!cancelled)options.success({statusCode:200,data:JSON.stringify({code:1,page:1,pagecount:1,list:[candidate]}),header:{}})});return{abort(){cancelled=true;options.fail({errMsg:'abort'})}}}}
  const original=parseDetail('modu',row()),selected:PickerSelection[]=[];let model:PickerModel,closed=0
  const picker=new SourcePicker(original,original.routes[0].episodes[1],42,value=>{model=value},value=>selected.push(value),()=>{closed++})
  try{picker.open();await tick();await run({picker,model:()=>model,selected,closed:()=>closed})}finally{picker.dispose();sourceState.sources=oldSources;(globalThis as any).uni=old}
}
test('Selecting a confirmed same-work resource offers same-episode progress and never changes default source',async()=>{
  const current=sourceState.defaultSourceId
  await scenario(row(),async screen=>{
    const item=screen.model().rows.find(row=>row.id.startsWith('item:'))!;screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:item.id});await tick()
    assert.equal(screen.model().stage,'episodes');assert.ok(screen.model().rows.some(row=>row.id==='resume'))
    screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:'resume'});assert.equal(screen.selected.length,1);assert.equal(screen.selected[0].episode.label,'第2集');assert.equal(screen.selected[0].position,42);assert.equal(sourceState.defaultSourceId,current);assert.equal(workSelections.get(screen.selected[0].detail),undefined)
  })
})
test('Conflicting years require explicit association and a manual episode, never automatic progress transfer',async()=>{
  await scenario(row('测试剧','2020'),async screen=>{
    const item=screen.model().rows.find(row=>row.id.startsWith('item:'))!;screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:item.id});await tick();assert.ok(screen.model().rows.some(row=>row.id==='confirm'))
    screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:'confirm'});assert.ok(!screen.model().rows.some(row=>row.id==='resume'))
    screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:screen.model().rows.find(row=>row.id.startsWith('episode:'))!.id});assert.equal(screen.selected[0].position,0)
  })
})
test('Wrong picker events and selection after cancellation cannot change resources',async()=>{
  await scenario(row(),async screen=>{
    const before=screen.model();screen.picker.handle({id:'stale-picker',kind:'search',query:'other'});assert.equal(screen.model(),before)
    screen.picker.handle({id:screen.picker.id,kind:'cancel'});screen.picker.handle({id:screen.picker.id,kind:'pick',rowId:'resume'});await tick();assert.equal(screen.closed(),1);assert.equal(screen.selected.length,0)
  })
})

test('Only live search hits become source choices; empty, failed and remembered-only resources stay hidden',async()=>{
  const previous=(globalThis as any).uni,previousSources=sourceState.sources,memory=new Map<string,unknown>()
  const sources=POLICY_SOURCE_DEFAULTS.slice(0,4),original=parseDetail('modu',row()),remembered=parseDetail(sources[2].id,{...row(),vod_id:'remembered-only'})
  sourceState.sources=[...sources].reverse();let retry=false,closed=false;const pending:Array<()=>void>=[],selected:PickerSelection[]=[];let model:PickerModel
  ;(globalThis as any).uni={getStorageSync:(key:string)=>memory.get(key),setStorageSync:(key:string,value:unknown)=>memory.set(key,value),request(options:any){
    const source=sources.find(source=>new URL(options.url).hostname===new URL(source.api).hostname)!
    let aborted=false;pending.push(()=>{if(aborted)return;if(source.id===sources[1].id&&!retry){options.fail({errMsg:'offline'});return}options.success({statusCode:200,data:JSON.stringify({page:1,pagecount:1,list:source.id===sources[2].id?[]:[row()]}),header:{}})})
    return{abort(){aborted=true;options.fail({errMsg:'abort'})}}
  }}
  workSelections.remember(original,remembered,'m3u8')
  const picker=new SourcePicker(original,original.routes[0].episodes[0],12,value=>{model=value},value=>selected.push(value),()=>{closed=true})
  try{
    picker.open();assert.equal(model!.rows.some(row=>row.heading||row.id.startsWith('item:')||row.id==='remembered'),false)
    assert.equal(model!.rows.some(row=>row.id.startsWith('alias:')),false)
    while(pending.length){pending.pop()!();await tick()}
    assert.deepEqual(model!.rows.filter(row=>row.heading).map(row=>row.id),['heading:'+sources[0].id,'heading:'+sources[3].id])
    assert.ok(!model!.rows.some(row=>row.id.includes('remembered-only')||row.id==='remembered'))
    assert.ok(model!.rows.some(row=>row.id==='retry-failed'))
    retry=true;picker.handle({id:picker.id,kind:'pick',rowId:'retry-failed'})
    while(pending.length){pending.pop()!();await tick()}
    assert.deepEqual(model!.rows.filter(row=>row.heading).map(row=>row.id),['heading:'+sources[0].id,'heading:'+sources[1].id,'heading:'+sources[3].id])
    assert.equal(model!.rows.some(row=>row.id==='retry-failed'),false)
    const oldItem=model!.rows.find(row=>row.id.startsWith('item:'))!.id
    picker.handle({id:picker.id,kind:'search',query:'另一个关键词'})
    picker.handle({id:picker.id,kind:'pick',rowId:oldItem});assert.equal(selected.length,0)
    assert.equal(model!.rows.some(row=>row.heading||row.id.startsWith('item:')),false)
    picker.cancel();assert.equal(closed,true)
  }finally{picker.dispose();sourceState.sources=previousSources;(globalThis as any).uni=previous}
})
