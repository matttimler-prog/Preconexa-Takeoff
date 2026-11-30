# Serves the Preconexa Takeoff folder on this computer only (http://localhost:4173) using built-in Windows PowerShell. Nothing to install.
param([int]$Port = 4173)
$root = Join-Path $PSScriptRoot "app"
if (-not (Test-Path (Join-Path $root "index.html"))) { $root = $PSScriptRoot }
$types = @{ ".html"="text/html"; ".js"="text/javascript"; ".mjs"="text/javascript"; ".css"="text/css"; ".json"="application/json"; ".webmanifest"="application/manifest+json"; ".svg"="image/svg+xml"; ".wasm"="application/wasm"; ".gz"="application/gzip"; ".png"="image/png" }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
try { $l.Start() } catch { Write-Host "Could not start on port $Port. Is Takeoff already running? Close that window first."; Read-Host "Press Enter"; exit 1 }
Write-Host "Preconexa Takeoff is running at http://localhost:$Port/   (close this window to stop it)"
Start-Process "http://localhost:$Port/"
while ($l.IsListening) {
  $c = $l.GetContext(); $p = $c.Request.Url.LocalPath.TrimStart("/"); if ($p -eq "") { $p = "index.html" }
  $f = [System.IO.Path]::GetFullPath((Join-Path $root $p))
  if ($f.StartsWith([System.IO.Path]::GetFullPath($root)) -and (Test-Path $f -PathType Leaf)) {
    $ext = [System.IO.Path]::GetExtension($f).ToLower(); $c.Response.ContentType = $(if ($types.ContainsKey($ext)) { $types[$ext] } else { "application/octet-stream" })
    $b = [System.IO.File]::ReadAllBytes($f); $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b, 0, $b.Length)
  } else { $c.Response.StatusCode = 404 }
  $c.Response.Close()
}
