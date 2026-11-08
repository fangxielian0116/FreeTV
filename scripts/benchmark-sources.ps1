param(
  [string]$Targets='scripts/source-benchmark-targets.json',
  [string]$Output='',
  [string]$Inventory='',
  [string]$Sources='',
  [switch]$Resume,
  [switch]$DiscoverOnly
)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(-not $Output){$Output=Join-Path $root ('artifacts/source-benchmark-'+(Get-Date).ToString('yyyyMMdd')+'/direct')}
$previous=@{}
foreach($name in @('HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NODE_USE_ENV_PROXY')){$previous[$name]=[Environment]::GetEnvironmentVariable($name)}
try {
  $env:NODE_USE_ENV_PROXY='0'
  Remove-Item Env:HTTP_PROXY,Env:HTTPS_PROXY,Env:ALL_PROXY -ErrorAction SilentlyContinue
  $nodeArguments=@('--no-use-env-proxy','--use-system-ca','--import','tsx',(Join-Path $PSScriptRoot 'benchmark-sources.ts'),('--targets='+$Targets),('--output='+$Output))
  if($Inventory){$nodeArguments+=('--inventory='+$Inventory)}
  if($Sources){$nodeArguments+=('--sources='+$Sources)}
  if($Resume){$nodeArguments+='--resume'}
  if($DiscoverOnly){$nodeArguments+='--discover-only'}
  New-Item -ItemType Directory -Path $Output -Force | Out-Null
  $networkPath=Join-Path $Output 'network.json'
  $networkInfo=if(Test-Path -LiteralPath $networkPath){Get-Content -LiteralPath $networkPath -Raw|ConvertFrom-Json -AsHashtable}else{@{}}
  $networkInfo['mode']='direct';$networkInfo['at']=(Get-Date).ToUniversalTime().ToString('o');$networkInfo['usesSystemProxy']=$false
  $networkInfo|ConvertTo-Json -Depth 5|Set-Content -LiteralPath $networkPath -Encoding utf8
  & node @nodeArguments
  if($LASTEXITCODE -ne 0){throw "Benchmark failed with exit code $LASTEXITCODE"}
}finally{foreach($name in $previous.Keys){[Environment]::SetEnvironmentVariable($name,$previous[$name])}}
