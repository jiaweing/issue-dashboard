# Puts the newest passed build of main on issues.jiaweing.com. GitHub builds it, this PC only uploads it.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$repo = 'jiaweing/issue-dashboard'
$sha = git rev-parse HEAD
for ($i = 0; $i -lt 40; $i++) {
  $run = gh run list -R $repo --commit $sha --limit 1 --json databaseId,status,conclusion | ConvertFrom-Json
  if ($run.status -eq 'completed') { break }
  Start-Sleep 3
}
if ($run.conclusion -ne 'success') { throw "No passed build for $sha" }
$tmp = Join-Path $env:TEMP "issue-dashboard-$($run.databaseId)"
gh run download $run.databaseId -R $repo -n site -D $tmp
if (Test-Path dist) { Remove-Item -Recurse -Force dist }
Move-Item "$tmp\dist" dist
Move-Item "$tmp\bun.lock" bun.lock -Force
Remove-Item $tmp -Recurse -Force
$vault = Get-ChildItem "$env:APPDATA\OpenBot\agent-api-keys\.vault\*\CLOUDFLARE_API_TOKEN" | Select-Object -First 1
$env:CLOUDFLARE_API_TOKEN = (Get-Content $vault -Raw).Trim()
$env:CLOUDFLARE_ACCOUNT_ID = (Invoke-RestMethod 'https://api.cloudflare.com/client/v4/zones?name=jiaweing.com' -Headers @{ Authorization = "Bearer $env:CLOUDFLARE_API_TOKEN" }).result[0].account.id
wrangler deploy
if ($LASTEXITCODE) { throw "wrangler failed: $LASTEXITCODE" }