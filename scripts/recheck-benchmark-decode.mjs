// Local-only verification for samples created before a decoder harness correction.
// Run after benchmark-sources has finished; downloads and speed measurements are untouched.
import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
const directory=resolve(process.argv[2]||'artifacts/source-benchmark-20261107/hot-samples')
const path=join(directory,'checkpoint.json'),checkpoint=JSON.parse(await readFile(path,'utf8')),checks=[]
if(checkpoint.results.some(row=>row.works.some(work=>work.status==='discovered')))throw Error('请先完成媒体测试，再复核本地解码')
for(const row of checkpoint.results)for(const work of row.works)for(const window of work.windows||[]){
  if(window.decoded)continue
  const sample=join(directory,row.source.id,work.key,String(window.fraction),'sample.m3u8')
  const decode=spawnSync('ffmpeg',['-v','error','-i',sample,'-map','0:v:0','-an','-fps_mode','drop','-f','null','-'],{encoding:'utf8',windowsHide:true,timeout:30000})
  const decoded=decode.status===0&&!/corrupt|error|invalid/i.test(decode.stderr||'')
  const check={at:new Date().toISOString(),source:row.source.id,work:work.key,fraction:window.fraction,decoded,exitCode:decode.status,error:decode.error?.message,stderr:decode.stderr,previousDiagnostic:window.decodeError}
  checks.push(check)
  if(decoded){window.decoderRecheck=check;window.decoded=true;delete window.decodeError}
  console.log(`${row.source.name} · ${work.title} · ${window.fraction}: ${decoded?'decoded':'failed'}`)
}
await writeFile(path,JSON.stringify(checkpoint,null,2))
await writeFile(join(directory,'decoder-recheck.json'),JSON.stringify({networkRequests:0,checks},null,2))
