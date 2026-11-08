import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCategories, parseDetail, parsePayload } from '../src/domain/maccms'
import { MacCMSSource } from '../src/services/catalog-source'
import { BUILTIN_SOURCES } from '../src/domain/sources'

test('MacCMS routes retain stable episode keys across URL refresh and correctly separate upper/lower', () => {
  const row = { vod_id: 9, vod_name: '测试综艺', type_name: '大陆综艺', vod_play_from: 'web$$$testm3u8', vod_play_url: '第4期上$https://example.com/play.html$$$第4期上$https://example.com/up.m3u8#第4期下$https://example.com/down.m3u8?token=a' }
  const parsed = parseDetail('a', row)
  assert.equal(parsed.routes.length, 1)
  assert.deepEqual(parsed.routes[0].episodes.map(x => x.label), ['第4期上', '第4期下'])
  const refreshed = parseDetail('a', { ...row, vod_play_url: row.vod_play_url.replace('token=a', 'token=b') })
  assert.equal(refreshed.routes[0].episodes[1].key, parsed.routes[0].episodes[1].key)
})
test('XML directory pagination, metadata and route flags are retained', () => {
  const xml = '<?xml version="1.0"?><rss><list page="2" pagecount="4" recordcount="80"><video><id>7</id><name><![CDATA[甲 & 乙]]></name><type>国产剧</type><actor>张三,李四</actor><year>2026</year><dl><dd flag="xmlm3u8"><![CDATA[第01集$https://example.com/1.m3u8]]></dd></dl></video></list><class><ty id="1">国产剧</ty></class></rss>'
  const payload = parsePayload(xml), detail = parseDetail('xml', payload.list[0])
  assert.equal(payload.page, 2); assert.equal(payload.pagecount, 4)
  assert.equal(detail.title, '甲 & 乙'); assert.equal(detail.routes[0].id, 'xmlm3u8')
  assert.deepEqual(detail.cast, ['张三', '李四'])
})
test('Directory requests use detail pagination and require the requested ID in detail responses', async () => {
  const urls: string[] = []
  const source = new MacCMSSource(BUILTIN_SOURCES[0], async url => { urls.push(url); return { status: 200, text: JSON.stringify({ code: 1, page: 1, pagecount: 2, total: 40, list: [{ vod_id: 5, vod_name: '甲', type_name: '国产剧' }] }), headers: {} } })
  const page = await source.list({ page: 1 }); assert.equal(page.next, 2); assert.equal(new URL(urls[0]).searchParams.get('ac'), 'detail')
  await assert.rejects(source.detail('6'), /无法找到/)
})
test('403 is a source error, never a reason to call a suggest endpoint', async () => {
  let calls = 0
  const source = new MacCMSSource(BUILTIN_SOURCES[0], async () => { calls++; return { status: 403, text: 'Forbidden', headers: {} } })
  await assert.rejects(source.search('甲'), /403/); assert.equal(calls, 1)
})

test('Large numeric provider IDs survive search and detail without rounding or changing text',async()=>{
  const id='629186115751903174',urls:string[]=[]
  const raw='{"code":1,"list":[{"vod_id":'+id+',"vod_name":"门牙","vod_year":"2026","type_name":"剧情片","vod_content":"号码629186115751903174，转义\\\"123456789012345678\\\"","vod_play_from":"m3u8","vod_play_url":"正片$https://example.com/movie.m3u8"}],"small":1.2345678901234567,"exponent":1e20}'
  const payload=parsePayload(raw)
  assert.equal(payload.list[0].vod_id,id)
  assert.equal(payload.list[0].vod_content,'号码629186115751903174，转义"123456789012345678"')
  const source=new MacCMSSource(BUILTIN_SOURCES[0],async url=>{urls.push(url);return {status:200,text:raw,headers:{}}})
  const found=await source.search('门牙');assert.equal(found.items[0].id,id)
  const detail=await source.detail(found.items[0].id)
  assert.equal(detail.id,id);assert.equal(new URL(urls[1]).searchParams.get('ids'),id)
})

test('Public suggestion fallback also preserves provider IDs above the safe integer range',async()=>{
  const id='629186115751903174',urls:string[]=[]
  const source=new MacCMSSource(BUILTIN_SOURCES[0],async url=>{
    urls.push(url);const parsed=new URL(url)
    if(parsed.pathname.includes('/ajax/suggest'))return {status:200,text:'{"list":[{"id":'+id+',"name":"门牙"}]}',headers:{}}
    if(parsed.searchParams.has('ids'))return {status:200,text:'{"code":1,"list":[{"vod_id":'+id+',"vod_name":"门牙","type_name":"剧情片"}]}',headers:{}}
    return {status:200,text:'{"code":0,"msg":"不支持搜索","list":[]}',headers:{}}
  })
  const result=await source.search('门牙');assert.equal(result.items[0].id,id)
  assert.equal(new URL(urls[2]).searchParams.get('ids'),id)
})
test('Unrelated categories and executable playback entries are not admitted', () => {
  assert.equal(parseCategories([{ type_id: 1, type_name: '成人' }]).length, 0)
  assert.equal(parseCategories([{ type_id: 2, type_name: '里番动漫' }]).length, 0)
  assert.equal(parseCategories([{type_id:'3',type_pid:'0',type_name:'综艺片'}])[0].parentId,undefined)
  const detail = parseDetail('a', { vod_id: 1, vod_name: '甲', vod_play_url: '假视频$javascript:alert(1)#网页$https://example.com/watch' })
  assert.equal(detail.routes.length, 0)
})

test('Provider description matches and recommendations never become title search results',async()=>{
  const requests:string[]=[]
  const source=new MacCMSSource(BUILTIN_SOURCES[0],async url=>{requests.push(url);return {status:200,text:JSON.stringify({code:1,page:1,pagecount:87,total:1740,list:[
    {vod_id:1,vod_name:'现在就出发 第四季',vod_sub:'现在就出发4,NATURAL HIGH',type_name:'大陆综艺'},
    {vod_id:2,vod_name:'现在就出发第三季',type_name:'大陆综艺'},
    {vod_id:3,vod_name:'秦始皇',vod_content:'现在就出发第四季',type_name:'国产剧'},
    {vod_id:4,vod_name:'另一部电影',type_name:'电影'},
  ]}),headers:{}}})
  const exact=await source.search('現在就出發第四季')
  assert.deepEqual(exact.items.map(item=>item.id),['1']);assert.equal(new URL(requests[0]).searchParams.get('wd'),'現在就出發第四季')
  assert.equal(exact.next,2)
  assert.deepEqual((await source.search('现在就出发')).items.map(item=>item.id),['1','2'])
  assert.deepEqual((await source.search('NATURAL HIGH')).items.map(item=>item.id),['1'])
})

test('BF keeps the API first page intact and offers no recommendation pagination',async()=>{
  const rows=Array.from({length:24},(_,index)=>({vod_id:index+1,vod_name:index?'推荐资源'+index:'现在就出发第四季',type_name:'大陆综艺'}))
  const source=new MacCMSSource(BUILTIN_SOURCES.find(source=>source.id==='bf')!,async()=>({status:200,text:JSON.stringify({code:1,page:1,pagecount:87,total:1740,list:rows}),headers:{}}))
  const result=await source.search('现在就出发第四季');assert.equal(result.items.length,20);assert.equal(result.items[1].title,'推荐资源1');assert.equal(result.next,null)
})
