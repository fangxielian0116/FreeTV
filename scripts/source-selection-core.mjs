import {median,summarizeSource} from './source-benchmark-core.mjs'

// Development only. The application receives a fixed list, never these measurements.
export function sourceSelection(rows,coverageRows,limit=18) {
  const candidates=rows.map(input=>{
    const row=summarizeSource(input),coverage=coverageRows.find(item=>item.source.id===row.source.id)
    const found=coverage?.works.filter(work=>work.vodId&&work.url).length||0,total=coverage?.works.length||0
    const windows=row.works.flatMap(work=>work.windows||[]).filter(window=>window.complete&&window.decoded&&window.hd&&Number.isFinite(window.headroom))
    const enough=windows.filter(window=>window.headroom>=1).length,headroom=median(windows.map(window=>window.headroom))||0
    const components={
      playback:windows.length?40*(.6*enough/windows.length+.4*Math.min(headroom/2,1)):0,
      success:25*row.successfulWorks/Math.max(1,row.works.length),
      speed:20*Math.min(Math.log2(1+Math.max(0,row.speedMbps||0))/Math.log2(11),1),
      coverage:total?15*found/total:0,
    }
    const eligible=row.quality==='1080-class'&&row.successfulWorks>=2&&Number.isFinite(row.speedMbps)&&row.speedMbps>0
    const reason=row.quality==='mixed'?'混合画质':row.quality==='low'?'本轮样本低于1080级':row.quality==='unverified'?'直连失败或媒体无法验证':row.successfulWorks<2?'完整1080级作品不足两部':!eligible?'没有有效测速结果':''
    return {...row,eligible,reason,components,score:Object.values(components).reduce((sum,value)=>sum+value,0),coverage:{found,total},playback:{enough,total:windows.length,median:headroom}}
  })
  const ordered=candidates.filter(row=>row.eligible).sort((a,b)=>b.score-a.score||a.failureRate-b.failureRate||b.speedMbps-a.speedMbps||a.source.id.localeCompare(b.source.id))
  // UX review 2026-11-08: keep BF's raw, single-page search, but defer it because
  // its response includes broad recommendations. Measurements remain unchanged.
  const retained=ordered.slice(0,limit).sort((a,b)=>Number(a.source.id==='bf')-Number(b.source.id==='bf')),ids=new Set(retained.map(row=>row.source.id))
  return {retained,excluded:candidates.filter(row=>!ids.has(row.source.id)).map(row=>({...row,reason:row.reason||'综合表现未进入前'+limit+'；速度、余量或覆盖不足'}))}
}
