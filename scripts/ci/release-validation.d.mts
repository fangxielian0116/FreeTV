// Types for the pure release validation shared with the test runner.
export const RELEASE_CERTIFICATE: string
export function digest(bytes: Uint8Array): string
export interface BuildRun {
  path: string; head_repository?: {full_name: string}; event: string
  status: string; conclusion: string | null; head_sha: string; run_number: number
}
export interface BuildArtifact { name: string; expired: boolean; id: number }
export function validateBuild(run: BuildRun, artifacts: BuildArtifact[], repository: string): BuildArtifact
export interface ExpectedAPK { target: string; version: string; versionCode: number; sourceHash: string }
export interface APKReceipt extends ExpectedAPK { sha256: string; certificateSha256: string }
export function validateReceipt(receipt: APKReceipt, expected: ExpectedAPK, bytes: Uint8Array): void
