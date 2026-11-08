import type {CatalogItem} from '@/domain/catalog'
import {itemKey} from '@/domain/catalog'
import {readLocal,writeLocal} from './storage'
export interface WorkSelection {workId:string;refs:string[];preferred:CatalogItem;routeId:string;at:number}
const KEY='freetv:v3:work-selections'
function load():WorkSelection[]{const rows=readLocal<WorkSelection[]>(KEY);return Array.isArray(rows)?rows.filter(row=>typeof row.workId==='string'&&Array.isArray(row.refs)&&row.refs.every(ref=>typeof ref==='string')&&!!row.preferred?.sourceId&&!!row.preferred?.id&&Number.isFinite(row.at)):[]}
export const workSelections={
  get(item:Pick<CatalogItem,'sourceId'|'id'>){return load().find(row=>row.refs.includes(itemKey(item)))},
  key(item:Pick<CatalogItem,'sourceId'|'id'>){return this.get(item)?.workId||itemKey(item)},
  // Only called after an explicit user selection has rendered its first frame.
  remember(original:CatalogItem,candidate:CatalogItem,routeId:string){
    const rows=load(),a=rows.find(row=>row.refs.includes(itemKey(original))),b=rows.find(row=>row.refs.includes(itemKey(candidate))),merged=new Set([itemKey(original),itemKey(candidate),...(a?.refs||[]),...(b?.refs||[])])
    const {routes:_routes,...item}=candidate as CatalogItem&{routes?:unknown}
    const next:WorkSelection={workId:a?.workId||b?.workId||itemKey(original),refs:[...merged],preferred:item,routeId,at:Date.now()}
    writeLocal(KEY,[next,...rows.filter(row=>row!==a&&row!==b)].sort((x,y)=>y.at-x.at).slice(0,500))
    return next
  },
  clear(){writeLocal(KEY,[])},
}
