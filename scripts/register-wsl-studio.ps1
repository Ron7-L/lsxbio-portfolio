[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][ValidatePattern('^[\p{L}\p{N} ._-]+$')][string]$Distribution)

$ErrorActionPreference = 'Stop'
# WSL distributions and their default Linux accounts belong to a Windows user.
$account = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskName = 'LSXBIO-WSL-Studio'
$wsl = (Get-Command wsl.exe -ErrorAction Stop).Source
$arguments = '-d "{0}" --exec /bin/sh -c "exec /bin/sh ~/lsxbio-portfolio/scripts/start-studio.sh"' -f $Distribution
$action = New-ScheduledTaskAction -Execute $wsl -Argument $arguments
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

if ($PSCmdlet.ShouldProcess("$taskName ($Distribution)", 'Register logon task and start the studio')) {
    $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existing -and $existing.State -eq 'Running' -and $existing.Actions.Arguments -ne $arguments) {
        throw 'A studio task for a different distribution is running. Stop that task before switching.'
    }
    $null = Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force
    Start-ScheduledTask -TaskName $taskName
    Write-Output "Started task $taskName for $Distribution. It will also start when $account signs in."
}
