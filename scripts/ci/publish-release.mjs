import {readFileSync,writeFileSync,mkdirSync,appendFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import AdmZip from 'adm-zip'
import {sourceDigest} from '../tv-build-input.mjs'
import {validateBuild,validateReceipt,digest,RELEASE_CERTIFICATE} from './release-validation.mjs'
async function main(){
  if(process.env.GITHUB_ACTIONS!=='true'||!process.env.GH_TOKEN)throw Error('Run this publisher through GitHub Actions')
  const repository=process.env.GITHUB_REPOSITORY,root=process.cwd(),state=join(root,'.cache/publish-build.json')
  if(!/^[\w.-]+\/[\w.-]+$/.test(repository||''))throw Error('Invalid repository')
  const headers={Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'FreeTV-release'}
  async function api(method,path,body,upload=false,allowMissing=false){
    const response=await fetch(`https://${upload?'uploads':'api'}.github.com/repos/${repository}${path}`,{method,headers:{...headers,...(body?{'Content-Type':upload?'application/octet-stream':'application/json'}:{})},body:body?(upload?body:JSON.stringify(body)):undefined,signal:AbortSignal.timeout(300000)})
    const text=await response.text(),data=text?JSON.parse(text):null
    if(allowMissing&&response.status===404)return null
    if(!response.ok)throw Error(`GitHub API ${response.status}: ${data?.message||'request failed'}`)
    return data
  }
  if(process.argv.includes('--inspect')){
    const id=process.env.BUILD_RUN_ID;if(!/^\d+$/.test(id||''))throw Error('Invalid build run ID')
    const run=await api('GET',`/actions/runs/${id}`),list=await api('GET',`/actions/runs/${id}/artifacts`),artifact=validateBuild(run,list.artifacts,repository)
    mkdirSync(join(root,'.cache'),{recursive:true});writeFileSync(state,JSON.stringify({run,artifact},null,2))
    appendFileSync(process.env.GITHUB_OUTPUT,`sha=${run.head_sha}\nartifact_id=${artifact.id}\n`);console.log(`Verified build ${id} at ${run.head_sha}`);return
  }
  if(!process.argv.includes('--publish'))throw Error('Choose --inspect or --publish')
  const {run}=JSON.parse(readFileSync(state,'utf8')),source=join(root,'.cache/release-source'),manifest=JSON.parse(readFileSync(join(source,'src/manifest.json'),'utf8'))
  const version=manifest.versionName,versionCode=Number(manifest.versionCode),sourceHash=sourceDigest(source),tag='v'+version
  if(!/^\d+\.\d+\.\d+$/.test(version)||!Number.isSafeInteger(versionCode))throw Error('Invalid release version')
  const files=[],out=join(root,'artifacts/online'),tools=join(process.env.ANDROID_HOME,'build-tools/36.0.0')
  function tool(binary,args){const result=spawnSync(binary,args,{encoding:'utf8',maxBuffer:4*1024*1024});if(result.status!==0)throw Error('APK verification failed');return result.stdout}
  for(const target of ['phone','tv']){
    const name=`FreeTV-${version}-${target}.apk`,file=join(out,target,name),bytes=readFileSync(file),receipt=JSON.parse(readFileSync(join(out,target,'offline-build-receipt.json'),'utf8'))
    validateReceipt(receipt,{target,version,versionCode,sourceHash},bytes)
    const signature=tool(join(process.env.JAVA_HOME,'bin/java'),['-jar',join(tools,'lib/apksigner.jar'),'verify','--print-certs',file])
    if(/certificate SHA-256 digest: ([a-f0-9]{64})/i.exec(signature)?.[1]?.toLowerCase()!==RELEASE_CERTIFICATE)throw Error('Unexpected APK signer')
    const badging=tool(join(tools,'aapt2'),['dump','badging',file])
    if(!badging.includes(`package: name='${manifest['app-plus'].distribute.android.packagename}' versionCode='${versionCode}' versionName='${version}'`)||badging.includes('leanback-launchable-activity:')!==(target==='tv'))throw Error('APK identity or launcher mismatch')
    const zip=new AdmZip(bytes),runtime=JSON.parse(zip.getEntry(`assets/apps/${manifest.appid}/www/manifest.json`).getData().toString('utf8'))
    if(runtime.version.name!==version||Number(runtime.version.code)!==versionCode)throw Error('APK runtime version mismatch')
    files.push({name,file,sha256:digest(bytes),size:bytes.length})
  }
  const publication={version,versionCode,commit:run.head_sha,sourceHash,workflowRun:run.html_url,certificateSha256:RELEASE_CERTIFICATE,artifacts:files.map(({name,sha256,size})=>({name,sha256,size}))}
  writeFileSync(join(out,'release-manifest.json'),JSON.stringify(publication,null,2));writeFileSync(join(out,'SHA256SUMS.txt'),files.map(x=>x.sha256+'  '+x.name).join('\n')+'\n')
  for(const name of ['release-manifest.json','SHA256SUMS.txt']){const file=join(out,name),bytes=readFileSync(file);files.push({name,file,sha256:digest(bytes),size:bytes.length})}
  const notes=readFileSync(join(root,'docs/releases',version+'.md'),'utf8')+`\n\n在线构建：[${run.id}](${run.html_url})。源码提交：[${run.head_sha.slice(0,7)}](https://github.com/${repository}/commit/${run.head_sha})。\n`
  let release=await api('GET',`/releases/tags/${tag}`,undefined,false,true)
  if(release&&release.target_commitish!==run.head_sha)throw Error('Existing release targets a different commit')
  if(!release)release=await api('POST','/releases',{tag_name:tag,target_commitish:run.head_sha,name:`FreeTV ${version}`,body:notes,draft:true,prerelease:false})
  if(!release.draft){if(files.every(file=>release.assets.some(asset=>asset.name===file.name&&asset.size===file.size&&asset.digest==='sha256:'+file.sha256))){console.log('Release already verified: '+release.html_url);return}throw Error('Refusing to replace an already published release')}
  for(const file of files){
    const existing=release.assets.find(asset=>asset.name===file.name)
    if(existing&&existing.digest==='sha256:'+file.sha256&&existing.size===file.size)continue
    if(existing)await api('DELETE',`/releases/assets/${existing.id}`)
    const asset=await api('POST',`/releases/${release.id}/assets?name=${encodeURIComponent(file.name)}`,readFileSync(file.file),true)
    if(asset.size!==file.size||asset.digest!=='sha256:'+file.sha256)throw Error('Uploaded asset digest mismatch')
  }
  release=await api('PATCH',`/releases/${release.id}`,{draft:false,make_latest:'true',body:notes})
  if(release.draft||release.tag_name!==tag)throw Error('Release publication did not complete')
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Published FreeTV ${version}\n\n[Download release](${release.html_url})\n`);console.log('Published '+release.html_url)
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))await main()
