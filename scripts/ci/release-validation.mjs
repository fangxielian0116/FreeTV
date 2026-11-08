import {createHash} from 'node:crypto'
// Public fingerprint of the certificate used by the tested phone and TV APKs.
export const RELEASE_CERTIFICATE='5f38bce6ad6d0c3d2b647464d05d225e7336d06f8f582a9a8e10051fec7b5c34'
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
export function validateBuild(run,artifacts,repository){
  if(run.path!=='.github/workflows/android-apk.yml'||run.head_repository?.full_name!==repository||run.event!=='workflow_dispatch'||run.status!=='completed'||run.conclusion!=='success'||!/^[a-f0-9]{40}$/.test(run.head_sha))throw Error('Select a successful Android APK build from this repository')
  const expected=`FreeTV-both-${run.run_number}`,matches=artifacts.filter(row=>row.name===expected&&!row.expired)
  if(matches.length!==1)throw Error('Select a build containing both phone and TV APKs')
  return matches[0]
}
export function validateReceipt(receipt,expected,bytes){
  if(receipt.target!==expected.target||receipt.version!==expected.version||receipt.versionCode!==expected.versionCode||receipt.sourceHash!==expected.sourceHash||receipt.sha256!==digest(bytes)||receipt.certificateSha256!==RELEASE_CERTIFICATE)throw Error('APK source, version, digest or signing certificate does not match')
}
