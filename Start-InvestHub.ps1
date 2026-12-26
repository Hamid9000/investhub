param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$rootPrefix = $root.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
$types = @{
    '.html' = 'text/html; charset=utf-8'
    '.js' = 'text/javascript; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg' = 'image/svg+xml'
    '.png' = 'image/png'
    '.jpg' = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.ico' = 'image/x-icon'
    '.webp' = 'image/webp'
    '.woff2' = 'font/woff2'
}
$listener = $null
foreach ($port in 8765..8784) {
    $candidate = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $port)
    try {
        $candidate.Start()
        $listener = $candidate
        break
    } catch {
        $candidate.Stop()
    }
}
if (-not $listener) { throw 'No available port in the range 8765-8784.' }
try {
    $url = "http://127.0.0.1:$port/index.html"
    Write-Host "InvestHub is running at $url"
    Write-Host 'Press Ctrl+C to stop the server.'
    if (-not $NoBrowser) { Start-Process $url }
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            $client.ReceiveTimeout = 2000
            $client.SendTimeout = 3000
            $stream = $client.GetStream()
            $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::ASCII, $false, 1024, $true)
            $request = $reader.ReadLine()
            if (-not $request) { continue }
            $parts = $request.Split(' ')
            while ($null -ne ($line = $reader.ReadLine()) -and $line.Length -gt 0) {}
            $status = '404 Not Found'
            $mime = 'text/plain; charset=utf-8'
            $body = [Text.Encoding]::UTF8.GetBytes('Not found')
            if ($parts.Length -ge 2 -and $parts[0] -in @('GET', 'HEAD')) {
                $path = [Uri]::UnescapeDataString(($parts[1] -split '\?', 2)[0])
                if ($path -eq '/') { $path = '/index.html' }
                $segments = $path.TrimStart('/') -split '[/\\]'
                $hidden = @($segments | Where-Object { $_.StartsWith('.') }).Count -gt 0
                $file = [IO.Path]::GetFullPath((Join-Path $root ($segments -join [IO.Path]::DirectorySeparatorChar)))
                $extension = [IO.Path]::GetExtension($file).ToLowerInvariant()
                if (-not $hidden -and $file.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase) -and $types.ContainsKey($extension) -and [IO.File]::Exists($file)) {
                    $status = '200 OK'
                    $mime = $types[$extension]
                    $body = [IO.File]::ReadAllBytes($file)
                }
            }
            $header = "HTTP/1.1 $status`r`nContent-Type: $mime`r`nContent-Length: $($body.Length)`r`nConnection: close`r`nX-Content-Type-Options: nosniff`r`n`r`n"
            $bytes = [Text.Encoding]::ASCII.GetBytes($header)
            $stream.Write($bytes, 0, $bytes.Length)
            if ($parts[0] -ne 'HEAD') { $stream.Write($body, 0, $body.Length) }
        } catch {
            # A disconnected browser request should not stop the server.
        } finally {
            $client.Close()
        }
    }
} finally {
    $listener.Stop()
}
