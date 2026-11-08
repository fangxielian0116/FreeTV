export const median = values => {
  const sorted = values.filter(Number.isFinite).sort((a,b)=>a-b)
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length/2)
  return sorted.length%2 ? sorted[middle] : (sorted[middle-1]+sorted[middle])/2
}
export function tsSyncOffset(bytes) {
  for(let start=bytes.indexOf(0x47);start>=0&&start<188&&start+4*188<bytes.length;start=bytes.indexOf(0x47,start+1)) {
    if([1,2,3,4].every(n=>bytes[start+n*188]===0x47))return start
  }
  return undefined
}
export function summarizeSource(row) {
  const successes = row.works.filter(work=>work.windows?.length===2 && work.windows.every(window=>window.complete && window.decoded && window.hd))
  const speeds = successes.map(work=>median(work.windows.map(window=>window.mbps)))
  const observed = row.works.flatMap(work=>work.windows||[]).filter(window=>window.decoded)
  const low = observed.some(window=>!window.hd), high = observed.some(window=>window.hd)
  return {...row, successfulWorks:successes.length, quality:low?(high?'mixed':'low'):high?'1080-class':'unverified',
    speedMbps:successes.length>=2?median(speeds):null,
    failureRate:(row.works.length-successes.length)/Math.max(1,row.works.length)}
}
export function rankResults(rows) {
  return rows.map(summarizeSource).sort((a,b)=>(b.speedMbps??-1)-(a.speedMbps??-1)||a.failureRate-b.failureRate||a.source.id.localeCompare(b.source.id))
}
