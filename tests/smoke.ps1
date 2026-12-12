param([string]$BaseUrl = 'http://127.0.0.1:5080')
$ErrorActionPreference = 'Stop'
$cases = @(
    @{ Path='/api/health'; Method='GET'; Expected=200; Headers=@{} },
    @{ Path='/api/auth/me'; Method='GET'; Expected=401; Headers=@{} },
    @{ Path='/api/results'; Method='GET'; Expected=404; Headers=@{} },
    @{ Path='/api/poe/status'; Method='GET'; Expected=404; Headers=@{} },
    @{ Path='/api/auth/logout'; Method='POST'; Expected=403; Headers=@{} },
    @{ Path='/api/analyze'; Method='POST'; Expected=404; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/videos/inspect'; Method='POST'; Expected=400; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/videos/captions'; Method='POST'; Expected=400; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/videos/captions'; Method='POST'; Expected=403; Headers=@{} },
    @{ Path='/api/subtitles'; Method='GET'; Expected=401; Headers=@{} },
    @{ Path='/api/subtitles'; Method='POST'; Expected=401; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/subtitles/nonexistent'; Method='DELETE'; Expected=401; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/subtitles/nonexistent'; Method='DELETE'; Expected=403; Headers=@{} },
    @{ Path='/api/categories'; Method='GET'; Expected=401; Headers=@{} },
    @{ Path='/api/categories'; Method='POST'; Expected=401; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/translate'; Method='POST'; Expected=404; Headers=@{'X-Caption-Request'='1'} },
    @{ Path='/api/personalize'; Method='POST'; Expected=404; Headers=@{'X-Caption-Request'='1'} }
)
foreach ($case in $cases) {
    $request = @{ Uri="$BaseUrl$($case.Path)"; Method=$case.Method; Headers=$case.Headers; SkipHttpErrorCheck=$true; TimeoutSec=15 }
    if ($case.Method -eq 'POST') { $request.ContentType = 'application/json'; $request.Body = '{}' }
    $response = Invoke-WebRequest @request
    if ([int]$response.StatusCode -ne $case.Expected) { throw "Unexpected status at $($case.Path): $($response.StatusCode)" }
    Write-Output "PASS $($case.Method) $($case.Path) => $($case.Expected)"
}

