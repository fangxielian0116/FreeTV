import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {sourceSelection} from './source-selection-core.mjs'
const root=resolve(import.meta.dirname,'..'),directory=resolve(root,'artifacts/source-benchmark-20261107/hot-samples')
const input=JSON.parse(await readFile(join(directory,'report.json'),'utf8')),coverage=JSON.parse(await readFile(join(directory,'candidate-coverage.json'),'utf8'))
const network=JSON.parse(await readFile(join(directory,'network.json'),'utf8'))
if(network.mode!=='direct'||network.usesSystemProxy!==false)throw Error('只能使用明确记录为直连的本轮数据')
if(input.results.some(row=>row.works.some(work=>work.status==='discovered')))throw Error('媒体测试尚未完成')
const selection=sourceSelection(input.results,coverage.results)
if(selection.retained.length<10)throw Error('达标证据不足，无法形成10–20源清单')
const display=row=>row.source.name==='默认'?'金鹰':row.source.name
const number=value=>value.toFixed(2)
const policy=`import type {SourceDefinition} from './catalog'
// Fixed policy selected from the 2026-11-07 direct benchmark. See docs/source-selection-20261107.md.
// Upstream configuration updates information; only this reviewed list admits selectable sources.
export const RETAINED_SOURCE_IDS = ${JSON.stringify(selection.retained.map(row=>row.source.id))} as const
export const SOURCE_ORDER: readonly string[] = [...RETAINED_SOURCE_IDS]
export const SOURCE_ORDER_REVIEW = '2026-11-07直连实测；按播放余量、成功率、速度和覆盖率保留18个来源'
export const POLICY_SOURCE_DEFAULTS: SourceDefinition[] = ${JSON.stringify(selection.retained.map(row=>({...row.source,name:display(row),aliases:[...new Set([...row.source.aliases,display(row)])]})),null,2)}
export function withPolicySources(sources: SourceDefinition[]) {
  const merged=sources.map(source=>({...source,aliases:[...source.aliases],name:source.id==='feed-844b8cc8dff7'&&source.name==='默认'?'金鹰':source.name}))
  for(const source of POLICY_SOURCE_DEFAULTS)if(!merged.some(item=>item.id===source.id))merged.push({...source,aliases:[...source.aliases]})
  return merged
}
export function orderedSources(sources: SourceDefinition[]) {
  const allowed = new Set<string>(RETAINED_SOURCE_IDS)
  return sources.filter(source=>source.enabled&&allowed.has(source.id)).sort((a,b)=>SOURCE_ORDER.indexOf(a.id)-SOURCE_ORDER.indexOf(b.id))
}
`
const table=selection.retained.map((row,index)=>`| ${index+1} | ${display(row)} | ${number(row.score)} | ${number(row.speedMbps)} | ${row.successfulWorks}/${row.works.length} | ${row.coverage.found}/${row.coverage.total} | ${row.playback.enough}/${row.playback.total} |`).join('\n')
const excluded=selection.excluded.map(row=>`| ${display(row)} | ${row.reason}${row.eligible?`；综合分${number(row.score)}，完整作品${row.successfulWorks}/${row.works.length}，余量≥1×窗口${row.playback.enough}/${row.playback.total}，新片覆盖${row.coverage.found}/${row.coverage.total}`:''} |`).join('\n')
const report=`# 2026-11-07固定来源清单\n\n基于本轮全部直连报告，由用户授权开发阶段筛选，保留${selection.retained.length}个来源。只更新候选清单和固定顺序；新安装默认片库仍为西瓜，升级保留仍在清单内的有效默认片库，单片记忆和正在播放的来源不因排名改变。\n\n## 规则\n\n门槛：本轮至少两部作品的两个窗口完整下载并解码通过，且已解码样本没有低于1080级。低清、混合画质、直连失败和证据不足本轮不纳入。\n\n综合分满分100：\n\n- 播放余量40分：24分按达到1×的有效1080级窗口占比；16分按窗口余量中位数计，达到2×满分。\n- 验证成功率25分：四部统一作品中完整通过的1080级作品占比。缺片、超时或未通过会降低此项。\n- 下载速度20分：使用原报告的作品/来源中位速度，按 log2(1+Mbps)/log2(11) 计分，10Mbps封顶，避免极端速度掩盖缺片。\n- 新片覆盖15分：八部热门候选中确认作品及对应版本的比例。此为抽样覆盖，不宣称是整个片库大小。\n\n按综合分降序，同分依次按失败率低、实测速度高和来源ID排序，选取18个。2026-11-08体验复审后，BF因接口搜索过宽，保留原始一页结果且不显示“更多”，在已保留清单中固定放到末位；这项展示优先级不改写原始测速分数。脚本是开发工具，应用只使用生成的固定清单，不进行运行时测速或动态评分。\n\n## 固定顺序\n\n| 排名 | 来源 | 综合分 | 中位速度Mbps | 完整1080作品 | 新片覆盖 | 余量≥1×窗口 |\n|---:|---|---:|---:|---:|---:|---:|\n${table}\n\n金鹰对应上游名称“默认”，接口为jinyingzy.com。巨量虽快，仅有两部作品成功，因此不会按单纯速度排到第二。BF和360有部分窗口不足1×，凭覆盖广保留在后段。\n\n## 本轮不纳入\n\n| 来源 | 原因 |\n|---|---|\n${excluded}\n\n旧来源信息和影片观看记录保留供历史续播，不再出现在新增候选中。上游新增来源不自动加入。换源面板按上述顺序，只展示本次查询实际返回的资源；空结果、失败或仅有旧记忆不会生成可切换的资源项。\n\n## 复现与证据\n\n原始报告：artifacts/source-benchmark-20261107/hot-samples/report.json；八部候选检查：candidate-coverage.json；完整逐片报告：result-report.md。原报告保留原始速度口径，本文件记录应用使用的综合规则。\n\n执行 node scripts/apply-source-selection.mjs 只重建选择报告；加 --write-policy 才更新应用清单。固定输入的排序保持稳定。抽样不能保证该源所有影片都达到同样画质和速度。\n`
await writeFile(join(directory,'selection.json'),JSON.stringify({benchmarkAt:input.testedAt,limit:18,...selection},null,2))
await writeFile(join(root,'docs/source-selection-20261107.md'),report)
if(process.argv.includes('--write-policy'))await writeFile(join(root,'src/domain/source-policy.ts'),policy)
console.log(selection.retained.map((row,index)=>`${index+1}. ${display(row)} ${number(row.score)}`).join('\n'))
