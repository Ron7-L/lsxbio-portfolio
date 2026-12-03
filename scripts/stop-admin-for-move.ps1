[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$settings = Get-Content -LiteralPath (Join-Path $project '.env') | Where-Object { $_ -match '^(PORT|REMOTE_ADMIN_PORT)=\d+$' } | ConvertFrom-StringData
$ports = @($settings | ForEach-Object { $_.Values } | ForEach-Object { [int]$_ } | Sort-Object -Unique)
if ($ports.Count -ne 2) { throw 'Expected two distinct admin ports in the project .env.' }

$listeners = @(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.LocalPort -in $ports })
$backend = $null
if ($listeners.Count) {
    $owners = @($listeners.OwningProcess | Sort-Object -Unique)
    if ($listeners.Count -ne 2 -or $owners.Count -ne 1) { throw 'Admin ports have unexpected owners. No process was stopped.' }
    $backend = Get-CimInstance Win32_Process -Filter "ProcessId=$($owners[0])"
    if ($backend.Name -ne 'node.exe' -or $backend.CommandLine -notmatch '(?i)(?:\s|[\\/"])server\.mjs"?\s*$') {
        throw 'Expected the LSXBIO Node server. No process was stopped.'
    }
}

$config = Join-Path $project '.local\tunnel\ingress.yml'
$tunnels = @(Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf($config,[StringComparison]::OrdinalIgnoreCase) -ge 0
})
foreach ($process in @($tunnels) + @($backend)) {
    if ($process -and $PSCmdlet.ShouldProcess("LSXBIO $($process.Name) (PID $($process.ProcessId))",'Stop')) {
        Stop-Process -Id $process.ProcessId -ErrorAction Stop
        Wait-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    }
}
