param(
  [string]$Token = $env:GITHUB_TOKEN,
  [string]$Version = (Get-Content (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version,
  [string]$Installer = (Join-Path $PSScriptRoot 'dist' ("SwiftGet-Setup-{0}.exe" -f (Get-Content (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json).version))
)
$ErrorActionPreference = 'Stop'
$repo = 'dewecorp/swiftget_downloader'
if (-not $Token) { $Token = Read-Host 'GitHub Personal Access Token (scope: repo)' }
if (-not (Test-Path $Installer)) { throw "Installer tidak ditemukan: $Installer" }
$tag = "v$Version"
$headers = @{ Authorization = "token $Token"; Accept = 'application/vnd.github+json'; 'User-Agent' = 'SwiftGet' }

# hapus release/tag lama jika ada (opsional)
try {
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/tags/$tag" -Headers $headers -ErrorAction SilentlyContinue
  if ($rel) {
    Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/$($rel.id)" -Method Delete -Headers $headers | Out-Null
  }
} catch { }

# buat release
$body = @{ tag_name = $tag; name = $tag; body = "SwiftGet $Version"; draft = $false; prerelease = $false } | ConvertTo-Json
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases" -Method Post -Headers $headers -Body $body -ContentType 'application/json'
Write-Host "Release dibuat: $($release.html_url)"

# upload asset
$uploadUrl = $release.upload_url -replace '\{\?name,label\}', ''
$name = Split-Path $Installer -Leaf
$bytes = [System.IO.File]::ReadAllBytes($Installer)
$req = [System.Net.HttpWebRequest]::Create("$uploadUrl`?name=$name")
$req.Method = 'POST'
$req.Headers.Add('Authorization', "token $Token")
$req.ContentType = 'application/octet-stream'
$req.ContentLength = $bytes.Length
$stream = $req.GetRequestStream()
$stream.Write($bytes, 0, $bytes.Length)
$stream.Close()
$resp = $req.GetResponse()
Write-Host "Asset diunggah: $name ($([math]::Round($bytes.Length/1MB,1)) MB)"
$resp.Close()
Write-Host "Selesai. Auto-update sekarang bisa menarik dari GitHub."
