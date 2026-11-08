import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {rankResults,median} from './source-benchmark-core.mjs'
const directory=resolve(process.argv[2]||'artifacts/source-benchmark-20261107/hot-samples')
const data=JSON.parse(await readFile(join(directory,'checkpoint.json'),'utf8'))
const targets=JSON.parse(await readFile(join(directory,'core-targets.json'),'utf8'))
const candidates=JSON.parse(await readFile(join(directory,'candidate-coverage.json'),'utf8'))
const network=JSON.parse(await readFile(join(directory,'network.json'),'utf8'))
const rows=rankResults(data.results)
const all=rows.flatMap(row=>row.works),pending=all.filter(work=>work.status==='discovered').length
const completed=work=>work.windows?.length===2&&work.windows.every(window=>window.complete&&window.decoded)
const quality={ '1080-class':'已见1080级','mixed':'样本混合画质','low':'本轮已解码样本低于1080级','unverified':'尚未获得可解码媒体' }
const status={missing:'搜索未确认同名同年资源','missing-episode':'未确认指定集数或版本','ambiguous':'存在多个待核对条目','ambiguous-episode':'剧集或版本对应不唯一','connection-error':'接口请求失败','media-error':'媒体请求失败','discovered':'等待媒体实测'}
const escape=value=>String(value??'').replaceAll('|','\\|').replaceAll('\r',' ').replaceAll('\n',' ')
const number=value=>Number.isFinite(value)?value.toFixed(2):'—'
const time=value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'（北京时间）'
const name=row=>`${row.source.name} / ${new URL(row.source.api).hostname}`
const successes=rows.filter(row=>row.successfulWorks>=2&&row.quality==='1080-class')
const attempted=rows.filter(row=>row.works.some(work=>work.windows!==undefined)).length
const decoded=rows.filter(row=>row.works.some(work=>work.windows?.some(window=>window.decoded))).length
const stats={sources:rows.length,mediaAttemptedSources:attempted,decodedSources:decoded,allDecodedSamples1080AndAtLeastTwoWorks:successes.length,mixedQualitySources:rows.filter(row=>row.quality==='mixed').length,lowQualitySources:rows.filter(row=>row.quality==='low').length,unverifiedSources:rows.filter(row=>row.quality==='unverified').length,pendingWorks:pending}
const observations=`\n本轮分组：${successes.length}个1080级候选；混合画质${stats.mixedQualitySources}个（${rows.filter(row=>row.quality==='mixed').map(row=>row.source.name).join('、')}）；本轮样本低清${stats.lowQualitySources}个（${rows.filter(row=>row.quality==='low').map(row=>row.source.name).join('、')}）；直连接口失败、无法验证画质${stats.unverifiedSources}个（${rows.filter(row=>row.quality==='unverified').map(row=>row.source.name).join('、')}）。这不是自动保留或剔除名单。\n`
const heading=`# 新热门片单全来源实测报告\n\n生成时间：${new Date().toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}（北京时间）\n\n${pending?`**测试进行中，仍有 ${pending} 个媒体样本待测；当前结果不用于决定保留清单。**`:'本轮全部直连测试已完成；不采用任何代理补测结果。本报告保留原始测速排序，应用另按综合规则保留18个来源，见[清单与排名说明](../../../docs/source-selection-20261107.md)。'}\n\n共检查 ${rows.length} 个现有 MacCMS 来源，${attempted} 个已进入媒体取样，${decoded} 个实际解出了视频画面。至少两部作品完整通过、且已解码样本均达到1080级的来源为 ${successes.length} 个。无法获得媒体的来源也逐项记录了真实失败原因，没有直接判为低清或自动淘汰。\n`
const sampleTable=targets.map(target=>`| ${target.title} | ${target.year} | ${target.episode?.ordinal?'第'+target.episode.ordinal+'集':'正片'} | [豆瓣条目](${target.evidence}) |`).join('\n')
const table=rows.map(row=>{
  const finished=row.works.filter(completed),raw=median(finished.map(work=>median(work.windows.map(window=>window.mbps))))
  const dimensions=[...new Set(row.works.flatMap(work=>work.windows?.flatMap(window=>window.dimensions)||[]))].join(' / ')||'未读取到分辨率'
  const original=candidates.results.find(item=>item.source.id===row.source.id)
  const coverage=original?.works.filter(work=>work.vodId&&work.url).length??0
  const waiting=row.works.some(work=>work.status==='discovered')
  return `| ${escape(name(row))} | ${coverage}/8 | ${finished.length}/${targets.length}（1080级 ${row.successfulWorks}） | ${number(raw)} | ${escape(dimensions)} | ${quality[row.quality]}${waiting?'；仍在测试':''} |`
}).join('\n')
const ranked=successes.map((row,index)=>{const margins=row.works.flatMap(work=>work.windows||[]).filter(window=>window.complete&&window.decoded&&window.hd).map(window=>window.headroom);return `| ${index+1} | ${escape(name(row))} | ${number(row.speedMbps)} | ${row.successfulWorks}/${targets.length} | ${number(Math.min(...margins))}–${number(Math.max(...margins))}× |`}).join('\n')
const detail=rows.map(row=>{
  const lines=row.works.map(work=>{
    const windows=work.windows||[],dimensions=windows.map(window=>window.dimensions?.join('/')||'未读到').join('；')||'—'
    const speed=windows.map(window=>number(window.mbps)).join(' / ')||'—'
    const margin=windows.map(window=>number(window.headroom)+'×').join(' / ')||'—'
    const bitrate=windows.map(window=>number(window.mediaMbps)).join(' / ')||'—'
    const notes=work.status==='sampled'?(completed(work)?'两个窗口实际解码通过':windows.map((window,index)=>!window.decoded?`窗口${index+1}未完整通过解码`:'').filter(Boolean).join('；')):`${status[work.status]||work.status}${work.error?'：'+work.error:''}`
    return `| ${work.title} | ${escape(work.episode&&typeof work.episode==='string'?work.episode:'—')} | ${escape(dimensions)} | ${speed} | ${bitrate} | ${margin} | ${escape(notes)} |`
  }).join('\n')
  return `### ${name(row)}\n\n接口：${row.source.api}\n\n| 作品 | 实际版本/集数 | 两窗口实际分辨率 | 两窗口速度 Mbps | 两窗口播放码率 Mbps | 两窗口播放余量 | 实测结果或失败原因 |\n|---|---|---|---:|---:|---:|---|\n${lines}\n`
}).join('\n')
const body=heading+observations+`\n## 本轮片单与方法\n\n先读取当前[豆瓣热门电影](https://movie.douban.com/explore)及[热门国产剧](https://movie.douban.com/tv/#!type=tv&tag=国产剧)候选，再检查八部2026年作品的跨源收录，选取覆盖较广的四部作为统一样本。八部候选的完整收录记录保存在 candidate-coverage.json；本报告不混入之前旧片单的速度。\n\n| 作品 | 年份 | 固定版本 | 选片依据 |\n|---|---|---|---|\n${sampleTable}\n\n网络环境：Windows开发机，有线网卡 ${escape(network.interface)}，链路速率 ${escape(network.linkSpeed)}；运营商和公网带宽未测定。Node直接请求，不读取Windows系统代理，后续补测也显式禁用代理。媒体采样开始时间 ${time(network.firstMediaAt)}；结束时间 ${time(network.lastMediaAt)}。测试原始记录保存在 network.json，另有少量接口的 -NoProxy 复核记录。\n\n每源使用第一条可直播放线路，HLS多档清单取最高标注带宽。所有媒体串行取样：约20%和80%两个位置，每个窗口至少20秒，关闭本地缓存。速度为完整窗口下载速度先按作品取中位数、再跨作品取中位数；分辨率由FFprobe读取，并用FFmpeg实际解码。1080级按长边至少1920、短边至少800计算，接受电影及剧集宽银幕裁边；不依赖“高清”文字标签。带图片前缀的TS经连续五包同步校验后供本地解码器识别，速度仍按原始网络传输字节计算。播放码率为媒体传输字节除以对应时长，包含封装开销；播放余量为媒体时长除以窗口下载用时，低于1×表示本窗口下载赶不上播放。\n\nFFmpeg使用丢弃输出时间戳的空输出验证实际视频解码，避免将空输出复用器的重复DTS告警当成视频解码错误。早期样本的本地复核保留原诊断和新结果，不改变下载速度。短片抽测只反映本轮作品、窗口和当前网络。不能取得媒体的来源没有清晰度结论；部分片源解析、网络或解码失败不等于“该源没有1080视频”。\n\n## 全部来源结果\n\n“完整实测”要求两个窗口都下载完整并通过解码；“参考速度”包含完整解码的低清样本，供横向查看，不能据此绕过1080门槛。\n\n| 来源 / 接口主机 | 八部新片候选确认数 | 完整实测作品 | 参考速度 Mbps | 实际读到的分辨率 | 本轮画质观察 |\n|---|---:|---:|---:|---|---|\n${table}\n\n## 1080级候选速度参考\n\n这里只列至少两部作品完整通过、且本轮已解码样本均达1080级的来源；其余来源仍保留在完整结果中，不在测试时自动删除。来源快慢仍可能因影片和时段而变。表中的“默认”是上游接口名称，不代表应用默认片库。巨量仅两部作品成功，且逐片速度差异很大，应结合后面的明细判断。\n\n| 参考顺序 | 来源 | 中位下载速度 Mbps | 完整1080级作品 | 实测播放余量范围 |\n|---:|---|---:|---:|---:|\n${ranked}\n\n## 各来源逐片结果\n\n${detail}\n## 文件\n\n- report.json：完整原始窗口指标及错误信息。\n- checkpoint.json：可恢复的本轮记录。\n- candidate-coverage.json：八部新热门候选的收录检查记录。\n- popular-candidates.json：本轮抓取的热门榜证据。\n- decoder-recheck.json：只用本地样本进行的解码复核。\n- 本目录的来源/影片/窗口子目录：实际采样媒体。\n`
await writeFile(join(directory,'result-report.md'),body)
await writeFile(join(directory,'result-summary.json'),JSON.stringify({at:new Date().toISOString(),stats,ranked1080:successes.map(row=>({id:row.source.id,name:row.source.name,speedMbps:row.speedMbps,successfulWorks:row.successfulWorks}))},null,2))
console.log(JSON.stringify(stats))
