import type {CatalogItem,DramaDetail,Episode,SourceDefinition} from '@/domain/catalog'
import {directRoutes,itemKey} from '@/domain/catalog'
import {matchEpisode,sameWork,searchTerms} from '@/domain/matching'
import {AbortController} from '@/platform/cancellation'
import {formatTime} from './device'
import {loadDetail} from './catalog'
import {sourceById,selectableSources} from './source-store'
import {searchGroups,searchGroup,searchSources,visibleSearchGroups,type SourceSearchGroup} from './source-search'
import {workSelections} from './work-selections'
export interface PickerRow {id:string;label:string;detail?:string;disabled?:boolean;heading?:boolean}
export interface PickerModel {id:string;title:string;query:string;hint:string;rows:PickerRow[];stage:'search'|'episodes'}
export interface PickerSelection {source:SourceDefinition;detail:DramaDetail;episode:Episode;position:number}
export interface PickerAction {id:string;kind:'search'|'pick'|'back'|'cancel';query?:string;rowId?:string}
let serial=0
export class SourcePicker {
  readonly id=`picker-${Date.now()}-${++serial}`
  private controller=new AbortController()
  private groups:SourceSearchGroup[]=[]
  private actions=new Map<string,()=>void>()
  private stage:'search'|'episodes'='search'
  private disposed=false
  private query=''
  private hint=''
  private rows:PickerRow[]=[]
  private detailGeneration=0
  private retrying=false
  private alternateNames=false
  constructor(private original:DramaDetail,private episode:Episode|undefined,private position:number,private render:(model:PickerModel)=>void,private select:(selection:PickerSelection)=>void,private close:()=>void){}
  open(){void this.search(this.original.title)}
  cancel(){if(this.disposed)return;this.disposed=true;this.controller.abort();this.detailGeneration++;this.close()}
  dispose(){this.disposed=true;this.controller.abort();this.detailGeneration++}
  handle(action:PickerAction){if(this.disposed||action.id!==this.id)return;if(action.kind==='cancel')this.cancel();else if(action.kind==='back'){if(this.stage==='episodes'){this.detailGeneration++;this.stage='search';this.showGroups()}else this.cancel()}else if(action.kind==='search')void this.search(action.query||'');else if(action.rowId)this.actions.get(action.rowId)?.()}
  private publish(){if(!this.disposed)this.render({id:this.id,title:'更换片源',query:this.query,hint:this.hint,rows:this.rows,stage:this.stage})}
  private row(id:string,label:string,detail:string,action:()=>void){this.rows.push({id,label,detail});this.actions.set(id,action)}
  private showGroups(){
    if(this.stage!=='search'||this.disposed)return
    this.rows=[];this.actions.clear();this.hint=`当前：${sourceById(this.original.sourceId)?.name||this.original.sourceId} · ${this.episode?.label||'未播放'} · ${formatTime(this.position)}`
    const remembered=workSelections.get(this.original),pending=this.groups.filter(group=>group.status==='waiting'||group.status==='loading').length
    const found=this.groups.filter(group=>group.items.length).length,failed=this.groups.filter(group=>group.status==='error')
    this.hint+=pending?`\n仅更换本片 · 正在查找（${this.groups.length-pending}/${this.groups.length}）`:`\n找到${found}个来源${failed.length?' · 部分查询失败':''}`
    for(const group of visibleSearchGroups(this.groups)){
      this.rows.push({id:`heading:${group.source.id}`,label:group.source.name,heading:true,disabled:true})
      for(const item of group.items){const current=itemKey(item)===itemKey(this.original),preferred=remembered&&itemKey(item)===itemKey(remembered.preferred);this.row(`item:${itemKey(item)}`,`${item.title}${current?' · 当前使用':preferred?' · 已记住':''}`,[item.year,item.categories[0]?.name,item.remarks,item.cast.slice(0,3).join('、')].filter(Boolean).join(' · '),()=>{void this.choose(item)})}
      if(group.status==='loading'||group.status==='waiting')this.rows.push({id:`status:${group.source.id}`,label:group.status==='loading'?'正在查找…':'等待查找…',disabled:true})
      else if(group.status==='error')this.row(`retry:${group.source.id}`,`重试 · ${group.error}`,'',()=>{void this.loadGroup(group,1)})
      if(group.next)this.row(`more:${group.source.id}`,'加载此来源更多结果','',()=>{void this.loadGroup(group,group.next!)})
    }
    if(!found)this.rows.push({id:'query-status',label:pending?'正在查找可切换资源…':failed.length?'本次查询未取得资源，可修改片名或重试':'没有找到可切换资源，请修改片名',disabled:true})
    const terms=searchTerms(this.original).filter(term=>term!==this.query)
    if(!found&&!pending&&terms.length){
      this.row('alternate-names',this.alternateNames?'收起其他片名':'试试其他片名','部分来源使用译名或简称',()=>{this.alternateNames=!this.alternateNames;this.showGroups()})
      if(this.alternateNames)for(const term of terms)this.row(`alias:${term}`,`搜索“${term}”`,'',()=>{void this.search(term)})
    }
    if(failed.length&&!this.retrying)this.row('retry-failed','重试失败的查询','只重新查询，不切换播放源',()=>{void this.retryFailed()})
    this.publish()
  }
  private async retryFailed(){
    if(this.disposed||this.retrying)return
    const failed=this.groups.filter(group=>group.status==='error'),signal=this.controller.signal
    this.retrying=true;this.showGroups()
    try{await searchSources(failed,this.query,signal,()=>this.showGroups())}finally{if(signal===this.controller.signal){this.retrying=false;this.showGroups()}}
  }
  private async loadGroup(group:SourceSearchGroup,page:number){if(group.status==='loading')return;const signal=this.controller.signal;const task=searchGroup(group,this.query,signal,page);this.showGroups();await task;if(!signal.aborted)this.showGroups()}
  async search(query:string){
    if(this.disposed||!query.trim())return
    this.detailGeneration++;this.controller.abort();this.controller=new AbortController();this.retrying=false;this.alternateNames=false;this.query=query.trim();this.stage='search';this.groups=searchGroups(selectableSources());this.showGroups()
    const signal=this.controller.signal;await searchSources(this.groups,this.query,signal,()=>this.showGroups())
  }
  private async choose(item:CatalogItem){
    const source=sourceById(item.sourceId);if(!source||this.disposed)return
    const generation=++this.detailGeneration,signal=this.controller.signal;this.stage='episodes';this.rows=[];this.actions.clear();this.hint='正在读取线路和集数…';this.publish()
    try{
      const detail=await loadDetail(source,item.id,signal);if(this.disposed||signal.aborted||generation!==this.detailGeneration)return
      const confirmed=sameWork(this.original,detail)||workSelections.key(this.original)===workSelections.key(detail)
      if(!confirmed){this.rows=[];this.actions.clear();this.hint=`请核对是否为同一部影片：${detail.title} · ${detail.year} · ${detail.cast.slice(0,3).join('、')}。确认后仍需手动选集。`;this.row('confirm','确认这是同一部影片','不同集数从头播放',()=>this.showEpisodes(source,detail,false));this.publish()}
      else this.showEpisodes(source,detail,true)
    }catch(error){if(!this.disposed&&!signal.aborted&&generation===this.detailGeneration){this.rows=[];this.actions.clear();this.hint=(error as Error).message;this.row('retry-detail','重试读取资源','',()=>{void this.choose(item)});this.publish()}}
  }
  private showEpisodes(source:SourceDefinition,detail:DramaDetail,confirmed:boolean,limit=60){
    this.rows=[];this.actions.clear();this.stage='episodes';this.hint=`${source.name} · ${detail.title} · 原观看位置：${this.episode?.label||'未播放'} ${formatTime(this.position)}`
    const matched=confirmed&&this.episode?matchEpisode(this.episode,detail,this.original.kind):undefined
    if(matched)this.row('resume',`接着 ${matched.label} · ${formatTime(this.position)} 播放`,'各来源片头、剪辑可能不同，可快进退调整',()=>this.finish({source,detail,episode:matched,position:this.position}))
    let count=0
    for(const route of directRoutes(detail)){
      if(count>=limit)break
      this.rows.push({id:`route:${route.id}`,label:route.name,heading:true,disabled:true})
      for(const episode of route.episodes){if(count++>=limit)break;this.row(`episode:${episode.routeId}:${episode.key}`,episode.label,'从本集开头播放',()=>this.finish({source,detail,episode,position:0}))}
    }
    if(directRoutes(detail).reduce((n,route)=>n+route.episodes.length,0)>limit)this.row('more-episodes','显示更多集数','',()=>this.showEpisodes(source,detail,confirmed,limit+60))
    if(!directRoutes(detail).length)this.rows.push({id:'no-episodes',label:'此资源没有可播放的剧集',disabled:true})
    this.publish()
  }
  private finish(selection:PickerSelection){if(this.disposed)return;this.dispose();this.select(selection)}
}
