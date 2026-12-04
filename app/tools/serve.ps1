# TwinFit local server: serves the app folder on http://localhost:8765 (this computer only).
# MediaPipe needs http (browsers block WebAssembly modules on file://). Close this window to stop.
param([int]$Port = 8765, [switch]$NoBrowser)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8';
  '.css'='text/css; charset=utf-8'; '.json'='application/json'; '.wasm'='application/wasm'; '.task'='application/octet-stream';
  '.png'='image/png'; '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.svg'='image/svg+xml'; '.ico'='image/x-icon'; '.md'='text/plain; charset=utf-8' }
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch { Write-Host "Port $Port is busy; opening the existing server."; Start-Process "http://localhost:$Port/index.html"; exit }
Write-Host "TwinFit is running at http://localhost:$Port/  (close this window to stop)"
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/index.html" }
while ($listener.IsListening) {
  $ctx = $listener.GetContext(); $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
    if (-not $rel) { $rel = 'index.html' }
    $full = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
      $res.StatusCode = 404; $b = [Text.Encoding]::UTF8.GetBytes('Not found')
    } else {
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $res.ContentType = if ($types[$ext]) { $types[$ext] } else { 'application/octet-stream' }
      # never keep a copy: with only no-cache, a browser could still show an old index.html that points at an old script (DEF-17)
      $res.Headers['Cache-Control'] = 'no-store, max-age=0'
      $b = [System.IO.File]::ReadAllBytes($full)
    }
    $res.ContentLength64 = $b.Length; $res.OutputStream.Write($b, 0, $b.Length)
  } catch { $res.StatusCode = 500 } finally { $res.Close() }
}
