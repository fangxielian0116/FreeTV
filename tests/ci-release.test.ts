import test from 'node:test'
import assert from 'node:assert/strict'
import {validateBuild,validateReceipt,digest,RELEASE_CERTIFICATE} from '../scripts/ci/release-validation.mjs'
const repository='owner/FreeTV',sha='a'.repeat(40)
const run={path:'.github/workflows/android-apk.yml',head_repository:{full_name:repository},event:'workflow_dispatch',status:'completed',conclusion:'success',head_sha:sha,run_number:7}
const artifact={name:'FreeTV-both-7',expired:false,id:1}
test('Release publication accepts only a successful dual-target APK build in this repository',()=>{
  assert.equal(validateBuild(run,[artifact],repository).id,1)
  for(const candidate of [{...run,conclusion:'failure'},{...run,status:'in_progress'},{...run,event:'pull_request'},{...run,path:'.github/workflows/ci.yml'},{...run,head_repository:{full_name:'other/repo'}}])assert.throws(()=>validateBuild(candidate,[artifact],repository))
  assert.throws(()=>validateBuild(run,[{...artifact,name:'FreeTV-phone-7'}],repository));assert.throws(()=>validateBuild(run,[{...artifact,expired:true}],repository))
})
test('Release publication binds the APK bytes to its version, target, committed sources and original signer',()=>{
  const bytes=Buffer.from('signed apk fixture'),expected={target:'tv',version:'0.3.5',versionCode:305,sourceHash:sha}
  const receipt={...expected,sha256:digest(bytes),certificateSha256:RELEASE_CERTIFICATE}
  validateReceipt(receipt,expected,bytes)
  for(const patch of [{target:'phone'},{version:'0.3.4'},{versionCode:304},{sourceHash:'b'.repeat(40)},{certificateSha256:'b'.repeat(64)},{sha256:'b'.repeat(64)}])assert.throws(()=>validateReceipt({...receipt,...patch},expected,bytes))
  assert.throws(()=>validateReceipt(receipt,expected,Buffer.from('changed bytes')))
})
