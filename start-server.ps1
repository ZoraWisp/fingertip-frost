# 挥手吹雪 · PowerShell 备用静态服务器（无 Node.js 时使用）
# 用法: powershell -ExecutionPolicy Bypass -File start-server.ps1 [-Port 5173]
param([int]$Port = 5173)

$root = (Get-Item -LiteralPath $PSScriptRoot).FullName
$types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'; '.png' = 'image/png'
  '.jpg'  = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'
  '.gif'  = 'image/gif'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'
  '.txt'  = 'text/plain; charset=utf-8'; '.md' = 'text/plain; charset=utf-8'
  '.wasm' = 'application/wasm'; '.task' = 'application/octet-stream'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
  $listener.Start()
} catch {
  Write-Host "无法监听 http://localhost:$Port/ ：$($_.Exception.Message)" -ForegroundColor Yellow
  Write-Host "提示：PowerShell 监听可能需要 URLACL 权限；推荐安装 Node.js 后运行  node server.mjs"
  exit 1
}

Write-Host "❄  挥手吹雪已启动 → http://localhost:$Port  （Ctrl+C 停止）"
try { Start-Process "http://localhost:$Port" } catch {}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    if ($path -eq '/') { $path = '/index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root ($path.TrimStart('/') -replace '/', '\')))
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) {
      $ctx.Response.StatusCode = 404
      $bytes = [Text.Encoding]::UTF8.GetBytes('404 Not Found')
    } else {
      $bytes = [IO.File]::ReadAllBytes($full)
      $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
      if ($types.ContainsKey($ext)) { $ctx.Response.ContentType = $types[$ext] }
    }
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.OutputStream.Close()
  } catch {
    try { $ctx.Response.Close() } catch {}
  }
}
