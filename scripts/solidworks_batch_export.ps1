[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$InputRoot,
    [Parameter(Mandatory = $true)][string]$OutputRoot
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutputRoot | Out-Null
$log = New-Object System.Collections.Generic.List[object]
$sw = $null
$success = 0
$failed = 0
$skipped = 0
try {
    $sw = New-Object -ComObject SldWorks.Application
    $sw.Visible = $false
    $sw.UserControl = $false
} catch {
    throw "SolidWorks COM automation is unavailable. This runner must be Windows x64 with licensed SolidWorks installed. $($_.Exception.Message)"
}
try {
    $files = Get-ChildItem -LiteralPath $InputRoot -Recurse -File |
        Where-Object { $_.Extension.ToLowerInvariant() -in @(".sldprt", ".sldasm") } |
        Sort-Object FullName
    foreach ($file in $files) {
        $relative = $file.FullName.Substring($InputRoot.TrimEnd('\').Length).TrimStart('\')
        $targetDir = Join-Path $OutputRoot (Split-Path $relative -Parent)
        New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
        $target = Join-Path $targetDir ($file.BaseName + ".step")
        if (Test-Path -LiteralPath $target) {
            $skipped++
            $log.Add([pscustomobject]@{ source = $relative; output = $target; status = "skipped_existing" })
            continue
        }
        $openErrors = 0; $openWarnings = 0; $saveErrors = 0; $saveWarnings = 0
        $model = $null
        try {
            $docType = if ($file.Extension.ToLowerInvariant() -eq ".sldasm") { 2 } else { 1 }
            $model = $sw.OpenDoc6($file.FullName, $docType, 1, "", [ref]$openErrors, [ref]$openWarnings)
            if ($null -eq $model -or $openErrors -ne 0) { throw "OpenDoc6 failed; errors=$openErrors warnings=$openWarnings" }
            $saved = $model.Extension.SaveAs($target, 0, 1, $null, [ref]$saveErrors, [ref]$saveWarnings)
            if (-not $saved -or $saveErrors -ne 0 -or -not (Test-Path -LiteralPath $target)) {
                throw "STEP export failed; errors=$saveErrors warnings=$saveWarnings"
            }
            $success++
            $log.Add([pscustomobject]@{
                source = $relative
                output = $target.Substring($OutputRoot.TrimEnd('\').Length).TrimStart('\')
                status = "exported"
                bytes = (Get-Item -LiteralPath $target).Length
                open_warnings = $openWarnings
                save_warnings = $saveWarnings
            })
        } catch {
            $failed++
            $log.Add([pscustomobject]@{
                source = $relative; output = $target; status = "failed"
                error = $_.Exception.Message
                open_errors = $openErrors; open_warnings = $openWarnings
                save_errors = $saveErrors; save_warnings = $saveWarnings
            })
        } finally {
            if ($null -ne $model) {
                try { $sw.CloseDoc($model.GetTitle()) } catch {}
                try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($model) } catch {}
            }
        }
    }
} finally {
    if ($null -ne $sw) {
        try { $sw.ExitApp() } catch {}
        try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($sw) } catch {}
    }
    [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
$report = [pscustomobject]@{
    schema_version = 1; converter = "SolidWorks COM automation"; output_format = "STEP"
    source_root = $InputRoot; output_root = $OutputRoot
    files_exported = $success; files_failed = $failed; files_skipped = $skipped; files = $log
}
$reportPath = Join-Path $OutputRoot "solidworks-export-report.json"
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $reportPath -Encoding UTF8
Write-Output ($report | ConvertTo-Json -Depth 4)
if ($success -eq 0 -and $failed -gt 0) { exit 2 }
