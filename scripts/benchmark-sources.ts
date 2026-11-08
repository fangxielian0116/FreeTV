// Development-only, never imported by the application. No source is removed by this script.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
import {resolve,join,basename} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createDecipheriv} from 'node:crypto'
import {BUILTIN_SOURCES,SOURCE_UPSTREAM,normalizeApi} from '../src/domain/sources'
import {withPolicySources} from '../src/domain/source-policy'
import {extractSourceFeed} from '../src/domain/config-feed'
import {MacCMSSource} from '../src/services/catalog-source'
import {RequestError} from '../src/services/http'
import {normalizeTitle,episodeIdentity,isMainEpisode} from '../src/domain/matching'
import {directRoutes,type SourceDefinition} from '../src/domain/catalog'
// @ts-ignore Development report helper also consumed by node:test.
import {rankResults,tsSyncOffset} from './source-benchmark-core.mjs'

const args=process.argv.slice(2),day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date()).replaceAll('-',''),out=resolve(args.find(arg=>arg.startsWith('--output='))?.slice(9)||`artifacts/source-benchmark-${day}`)
interface BenchmarkTarget {key:string;title:string;names?:string[];query?:string;year:string;kind:string;episode?:{ordinal?:number;date?:string;part?:string};doubanId?:string;evidence?:string}
const targets:BenchmarkTarget[]=JSON.parse(readFileSync(resolve(args.find(arg=>arg.startsWith('--targets='))?.slice(10)||'scripts/source-benchmark-targets.json'),'utf8'))
const errorText=(error:unknown)=>error instanceof Error?error.message+((error as any).cause?.code?' ['+(error as any).cause.code+']':''):String(error)
export async function bytes(url:string,max=16*1024*1024,timeoutMs=8000) {
  const began=performance.now(),response=await fetch(url,{signal:AbortSignal.timeout(timeoutMs),cache:'no-store',headers:{'Cache-Control':'no-cache'}})
  if(!response.ok)throw new RequestError(`HTTP ${response.status}`,'http',response.status)
  const chunks:Uint8Array[]=[];let size=0
  const reader=response.body!.getReader();for(;;){const {value:chunk,done}=await reader.read();if(done)break;size+=chunk.length;if(size>max){await reader.cancel();throw Error('响应超过采样上限')}chunks.push(chunk)}
  return {body:Buffer.concat(chunks),url:response.url,ms:Math.max(1,performance.now()-began)}
}
async function discover(source:SourceDefinition) {
  const works:any[]=[],adapter=new MacCMSSource(source,async(address)=>{const response=await bytes(address,2*1024*1024);return {status:200,text:response.body.toString('utf8'),headers:{}}})
  for(const target of targets){
    const work:any={...target,status:'unverified'};works.push(work)
    try {
      const data=await adapter.search(target.query||target.title)
      const rows=data.items.filter(item=>{return (target.names||[target.title]).map(normalizeTitle).includes(normalizeTitle(item.title))&&item.year===target.year&&item.kind===target.kind})
      if(rows.length!==1){work.status=rows.length?'ambiguous':'missing';continue}
      const detail=await adapter.detail(rows[0].id),episodes=directRoutes(detail)[0]?.episodes.filter(isMainEpisode)||[]
      // Freeze the same concrete episode across providers; no arbitrary fallback.
      const choices=episodes.filter(episode=>{const id=episodeIdentity(episode.label);if(target.episode)return (target.episode.ordinal===undefined||id.ordinal===target.episode.ordinal)&&(target.episode.date===undefined||id.date===target.episode.date)&&(target.episode.part===undefined||id.part===target.episode.part);return target.kind==='movie'?id.ordinal===undefined&&!id.part&&!/预告|TC|抢先/.test(episode.label):target.kind==='variety'?id.date==='20261031'&&id.part==='上':id.ordinal===1})
      if(choices.length!==1){work.status=choices.length?'ambiguous-episode':'missing-episode';continue}
      Object.assign(work,{status:'discovered',vodId:detail.id,episode:choices[0].label,url:choices[0].url})
    }catch(error){work.status='connection-error';work.error=errorText(error)}
  }
  console.log(`${source.name}: metadata ${works.filter(work=>work.status==='discovered').length}/${targets.length}`)
  return {source,works}
}
export async function playlist(address:string):Promise<any> {
  for(let depth=0;depth<4;depth++){
    const data=await bytes(address,2*1024*1024),text=data.body.toString('utf8').replace(/^\uFEFF/,'').trim()
    if(!text.startsWith('#EXTM3U'))throw Error('不是有效HLS清单')
    const lines=text.split(/\r?\n/).map(line=>line.trim())
    const variants=lines.flatMap((line,i)=>line.startsWith('#EXT-X-STREAM-INF:')&&lines[i+1]?[{url:new URL(lines[i+1],data.url).href,bandwidth:Number(/BANDWIDTH=(\d+)/.exec(line)?.[1]||0)}]:[]).sort((a,b)=>b.bandwidth-a.bandwidth)
    if(variants.length){address=variants[0].url;continue}
    if(/#EXT-X-MAP|#EXT-X-BYTERANGE/.test(text))throw Error('采样器尚未验证fMP4/byte-range格式')
    let start=0,duration=0,key:any,discontinuity=false;const segments:any[]=[]
    const sequence=Number(lines.find(line=>line.startsWith('#EXT-X-MEDIA-SEQUENCE:'))?.split(':')[1]||0)
    for(const line of lines){
      if(line.startsWith('#EXT-X-KEY:')){
        if(/METHOD=NONE/.test(line))key=undefined
        else {if(!/METHOD=AES-128(?:,|$)/.test(line)||(/KEYFORMAT=/.test(line)&&!line.includes('KEYFORMAT="identity"')))throw Error('未支持的加密格式');key={url:new URL(/URI="([^"]+)"/.exec(line)?.[1]||'',data.url).href,iv:/IV=0x([a-f\d]+)/i.exec(line)?.[1]}}
      }else if(line==='#EXT-X-DISCONTINUITY')discontinuity=true
      else if(line.startsWith('#EXTINF:'))duration=Number(line.slice(8).split(',')[0])
      else if(line&&!line.startsWith('#')&&duration>0){segments.push({url:new URL(line,data.url).href,start,duration,key,discontinuity,sequence:sequence+segments.length});start+=duration;duration=0;discontinuity=false}
    }
    if(!segments.length)throw Error('无媒体分片')
    return {duration:start,segments}
  }
  throw Error('HLS嵌套过深')
}
export async function windowSample(list:any,directory:string,fraction:number) {
  await mkdir(directory,{recursive:true})
  const start=list.segments.findIndex((segment:any)=>segment.start>=list.duration*fraction),selected:any[]=[];let mediaSeconds=0
  for(const segment of list.segments.slice(Math.max(0,start))){selected.push(segment);mediaSeconds+=segment.duration;if(mediaSeconds>=20)break}
  const keyCache=new Map<string,Buffer>(),began=performance.now(),lines=['#EXTM3U','#EXT-X-VERSION:3',`#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...selected.map(segment=>segment.duration)))}`,'#EXT-X-MEDIA-SEQUENCE:0'];let total=0
  for(const [i,segment]of selected.entries()){
    const data=await bytes(segment.url,20*1024*1024,30000);total+=data.body.length;let body=data.body
    if(segment.key){let key=keyCache.get(segment.key.url);if(!key){key=(await bytes(segment.key.url,64)).body;keyCache.set(segment.key.url,key)};if(key.length!==16)throw Error('无效HLS密钥');const iv=segment.key.iv?Buffer.from(segment.key.iv.padStart(32,'0'),'hex'):Buffer.alloc(16);if(!segment.key.iv)iv.writeBigUInt64BE(BigInt(segment.sequence),8);const decipher=createDecipheriv('aes-128-cbc',key,iv);body=Buffer.concat([decipher.update(body),decipher.final()])}
    const tsOffset=tsSyncOffset(body);if(tsOffset!==undefined&&tsOffset>0)body=body.subarray(tsOffset);
    const filename=`${i}.ts`;await writeFile(join(directory,filename),body);if(segment.discontinuity)lines.push('#EXT-X-DISCONTINUITY');lines.push(`#EXTINF:${segment.duration},`,filename)
  }
  const elapsedMs=performance.now()-began;lines.push('#EXT-X-ENDLIST');const sample=join(directory,'sample.m3u8');await writeFile(sample,lines.join('\n')+'\n')
  const probe=spawnSync('ffprobe',['-v','error','-show_streams','-of','json',sample],{encoding:'utf8',windowsHide:true,timeout:20000})
  const decode=spawnSync('ffmpeg',['-v','error','-i',sample,'-map','0:v:0','-an','-fps_mode','drop','-f','null','-'],{encoding:'utf8',windowsHide:true,timeout:30000})
  const streams=probe.status===0?JSON.parse(probe.stdout).streams.filter((stream:any)=>stream.codec_type==='video'):[]
  const decoded=probe.status===0&&decode.status===0&&!/corrupt|error|invalid/i.test(decode.stderr)
  const hd=streams.length>0&&streams.every((stream:any)=>Math.max(stream.width||0,stream.height||0)>=1920&&Math.min(stream.width||0,stream.height||0)>=800)
  return {fraction,complete:mediaSeconds>=20,decoded,hd,dimensions:streams.map((stream:any)=>`${stream.width}×${stream.height}`),bytes:total,mediaSeconds,elapsedMs,mbps:total*8/elapsedMs/1000,mediaMbps:total*8/mediaSeconds/1e6,headroom:mediaSeconds*1000/elapsedMs,decodeError:decode.stderr||probe.stderr||undefined}
}
async function report(rows:any[],feedError?:string) {
  const ranked=rankResults(rows),payload={testedAt:new Date().toISOString(),environment:'当前Windows开发机直连网络；不使用系统或环境代理；媒体串行、无本地缓存；短片抽样，不代表所有影片或未来表现',feedError,targets,results:ranked}
  await writeFile(join(out,'report.json'),JSON.stringify(payload,null,2))
  const qualityName:Record<string,string>={'1080-class':'1080级','mixed':'混合画质','low':'低清','unverified':'未验证'}
  const table=ranked.map((row:any)=>`| ${row.source.name}（${new URL(row.source.api).hostname}） | ${qualityName[row.quality]} | ${row.speedMbps?.toFixed(2)??'待定'} | ${row.successfulWorks}/${targets.length} | ${row.works.flatMap((work:any)=>work.windows||[]).filter((window:any)=>window.complete&&window.decoded&&window.hd).map((window:any)=>window.headroom.toFixed(2)+'×').join(' / ')||'未验证'} | ${[...new Set(row.works.flatMap((work:any)=>work.windows?.flatMap((w:any)=>w.dimensions)||[]))].join(' / ')||'未验证'} | ${row.works.filter((work:any)=>work.status!=='sampled').map((work:any)=>`${work.title}: ${work.error||work.status}`).join('；')} |`)
  await writeFile(join(out,'report.md'),`# 片源开发测速报告\n\n测试时间：${new Date(payload.testedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}（北京时间）\n\n${payload.environment}\n\n${feedError?'上游配置直连读取失败：'+feedError+'；使用已保留的本轮来源及内置来源。\n\n':''}速度为两窗口中位数、再跨作品取中位数，单位 Mbps。至少两部成功才排名；低清、混合画质、未验证需讨论，不自动删除来源。\n\n| 来源 | 画质 | 下载速度 Mbps | 合格作品 | 播放余量（各窗口） | 实测分辨率 | 异常 |\n|---|---|---:|---:|---|---|---|\n${table.join('\n')}\n`)
}
async function main(){
  const forcedDirect=process.execArgv.includes('--no-use-env-proxy')
  if(!forcedDirect&&(process.execArgv.includes('--use-env-proxy')||process.env.NODE_USE_ENV_PROXY==='1'||/--use-env-proxy(?:\s|$)/.test(process.env.NODE_OPTIONS||'')))throw Error('开发测速仅允许直连，请使用 benchmark-sources.ps1 或 node --no-use-env-proxy 启动')
  await mkdir(out,{recursive:true})
  if(args.includes('--report-only')){const saved=JSON.parse(await readFile(join(out,'checkpoint.json'),'utf8'));await report(saved.results);return}
  const inventoryPath=args.find(arg=>arg.startsWith('--inventory='))?.slice(12)
  const inventory=inventoryPath?JSON.parse(await readFile(resolve(inventoryPath),'utf8')):undefined
  let sources:SourceDefinition[]=inventory?(Array.isArray(inventory)?inventory:inventory.results.map((row:any)=>row.source)):withPolicySources(BUILTIN_SOURCES),feedError:string|undefined
  if(!inventory&&!args.includes('--builtin-only'))try{let feedText:string|undefined;for(const address of [SOURCE_UPSTREAM])try{feedText=(await bytes(address,2*1024*1024)).body.toString('utf8');break}catch{}if(!feedText)throw Error('配置直连不可用');const feed=extractSourceFeed(feedText,sources);for(const source of feed)if(!sources.some(old=>normalizeApi(old.api)===normalizeApi(source.api)))sources.push(source)}catch(error){feedError=errorText(error)}
  const filter=args.find(arg=>arg.startsWith('--sources='))?.slice(10).split(',');if(filter)sources=sources.filter(source=>filter.includes(source.id))
  sources=[...new Map(sources.map(source=>[source.id,source])).values()];const unique=new Set<string>();sources=sources.filter(source=>{const key=normalizeApi(source.api);if(unique.has(key))return false;unique.add(key);return true})
  let rows:any[]=[]
  if(args.includes('--resume'))try{rows=JSON.parse(await readFile(join(out,'checkpoint.json'),'utf8')).results}catch{}
  if(filter)rows=rows.filter(row=>filter.includes(row.source.id))
  if(args.includes('--report-only')){await report(rows,feedError);return}
  let cursor=0
  await Promise.all(Array.from({length:3},async()=>{while(cursor<sources.length){const source=sources[cursor++];const old=rows.find(row=>row.source.id===source.id);if(old&&!args.includes('--retry-missing'))continue;const fresh=await discover(source);if(old){old.works=old.works.map((work:any)=>['missing','connection-error'].includes(work.status)?fresh.works.find((next:any)=>next.key===work.key):work)}else rows.push(fresh);await writeFile(join(out,'discovery.json'),JSON.stringify({results:rows},null,2))}}))
  await writeFile(join(out,'checkpoint.json'),JSON.stringify({results:rows},null,2))
  if(args.includes('--discover-only')){await report(rows,feedError);return}
  for(const row of rows)for(const work of row.works){
    if(work.status!=='discovered')continue;work.windows=[]
    try{const list=await playlist(work.url);for(const fraction of [.2,.8])work.windows.push(await windowSample(list,join(out,row.source.id,work.key,String(fraction)),fraction));work.status='sampled'}catch(error){work.status='media-error';work.error=errorText(error)}
    console.log(`${row.source.name} · ${work.title}: ${work.status} ${work.windows.map((window:any)=>`${window.mbps.toFixed(2)}Mbps ${window.dimensions.join('/')} ${window.decoded?'decoded':'decode-failed'}`).join(' | ')}`)
    await writeFile(join(out,'checkpoint.json'),JSON.stringify({results:rows},null,2));await report(rows,feedError)
  }
  await report(rows,feedError);console.log('报告：'+join(out,'report.md'))
}
if(process.argv[1]&&basename(process.argv[1])==='benchmark-sources.ts')main().catch(error=>{console.error(error);process.exitCode=1})
