import {writeFileSync} from 'node:fs'
import {createTitleIndex,titleSyncState} from '../src/services/title-index'
import {requestText} from '../src/services/http'
async function main(){
  const disk=new Map<string,unknown>(),cycles=[]
  let index=createTitleIndex({read:key=>disk.get(key),write:(key,value)=>disk.set(key,value),request:requestText})
  for(let cycle=0;cycle<2;cycle++) {
    // Recreate the service to exercise a real restart and persisted watermarks.
    if(cycle)index=createTitleIndex({read:key=>disk.get(key),write:(key,value)=>disk.set(key,value),request:requestText})
    await index.resume()
    const snapshot=[...disk.values()].map((value:any)=>JSON.parse(value.body)).sort((a,b)=>b.generation-a.generation)[0]
    cycles.push({count:titleSyncState.count,startedAt:snapshot.startedAt,completedAt:snapshot.completedAt,newestAt:snapshot.newestAt,oldestAt:snapshot.oldestAt,archivePage:snapshot.archivePage,requests:titleSyncState.completed})
    console.log(JSON.stringify({cycle:cycle+1,...cycles[cycle]}))
  }
  const report={at:new Date().toISOString(),network:'Direct, no proxy',cycles,state:{...titleSyncState},hot:index.suggestions(''),snapshots:[...disk]}
  writeFileSync(process.argv[2]||'artifacts/tv/title-source-check.json',JSON.stringify(report,null,2))
  if(cycles[1].count<=cycles[0].count||cycles[1].oldestAt>=cycles[0].oldestAt||!cycles[1].completedAt)process.exitCode=1
}
void main()
