import type {CatalogItem,SourceDefinition,SourceAdapter} from '@/domain/catalog'
import {itemKey} from '@/domain/catalog'
import {adapter} from './catalog'
export interface SourceSearchGroup {source:SourceDefinition;items:CatalogItem[];next:number|null;status:'waiting'|'loading'|'done'|'error';error:string}
export function searchGroups(sources:SourceDefinition[]):SourceSearchGroup[]{return sources.map(source=>({source:{...source},items:[],next:null,status:'waiting',error:''}))}
export function visibleSearchGroups(groups:SourceSearchGroup[]){return groups.filter(group=>group.items.length>0)}
export async function searchGroup(group:SourceSearchGroup,keyword:string,signal:AbortSignal,page=1,read:(source:SourceDefinition)=>SourceAdapter=adapter){
  if(signal.aborted)return
  group.status='loading';group.error=''
  try{const result=await read(group.source).search(keyword,{page,signal});if(signal.aborted)return;group.items=page===1?result.items:[...group.items,...result.items.filter(item=>!group.items.some(old=>itemKey(old)===itemKey(item)))];group.next=group.source.id==='bf'?null:result.next;group.status='done'}catch(error){if(!signal.aborted){group.status='error';group.error=(error as Error).message}}
}
export async function searchSources(groups:SourceSearchGroup[],keyword:string,signal:AbortSignal,update:()=>void,read:(source:SourceDefinition)=>SourceAdapter=adapter){
  let cursor=0
  await Promise.all(Array.from({length:Math.min(3,groups.length)},async()=>{while(cursor<groups.length&&!signal.aborted){const group=groups[cursor++];const task=searchGroup(group,keyword,signal,1,read);update();await task;if(!signal.aborted)update()}}))
}
