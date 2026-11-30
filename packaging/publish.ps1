# Radian Public: build "Radian Public.exe" (PyInstaller onedir), zip it, and publish a GitHub release.
#
# Usage (from the Radian Public folder):
#   powershell -ExecutionPolicy Bypass -File packaging\publish.ps1 -LocalOnly
#     (build + zip only; nothing is uploaded)
#   powershell -ExecutionPolicy Bypass -File packaging\publish.ps1 -Notes "What's new"
#   powershell -ExecutionPolicy Bypass -File packaging\publish.ps1 -SkipBuild -Notes "..."   (reuse dist\Radian Public)
# The release body comes from -NotesFile if given (Markdown), otherwise -Notes.

param(
    [switch]$SkipBuild,
    [switch]$LocalOnly,
    [string]$Notes = "",
    [string]$NotesFile = "",
    [string]$Repo = "osc444r/Radian-Public"
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $Root

$verLine = Select-String -Path (Join-Path $Root "radian_public\__init__.py") -Pattern '^VERSION\s*=\s*"([^"]+)"' | Select-Object -First 1
if (-not $verLine) { throw "Could not read VERSION from radian_public/__init__.py" }
$Version = $verLine.Matches[0].Groups[1].Value
$Tag = "v$Version"
Write-Host "[publish] Radian Public $Version ($Tag) -> $Repo"

# Keep the exe's version resource in step with VERSION.
$parts = ($Version.Split(".") + @("0", "0", "0"))[0..3] | ForEach-Object { [int]$_ }
$tuple = "(" + ($parts -join ", ") + ")"
$vi = Join-Path $Root "packaging\version_info.txt"
$text = Get-Content $vi -Raw
$text = $text -replace "filevers=\([^)]*\)", "filevers=$tuple" -replace "prodvers=\([^)]*\)", "prodvers=$tuple"
$text = $text -replace "u'FileVersion', u'[^']*'", "u'FileVersion', u'$Version'" -replace "u'ProductVersion', u'[^']*'", "u'ProductVersion', u'$Version'"
[IO.File]::WriteAllText($vi, $text)

$appDir = Join-Path $Root "dist\Radian Public"
$exe = Join-Path $appDir "Radian Public.exe"
$zip = Join-Path $Root "dist\Radian-Public-$Version.zip"

if (-not $SkipBuild) {
    if (-not (Test-Path (Join-Path $Root "vendor\vrfkit\vrfkit.exe"))) {
        throw "vendor\vrfkit\vrfkit.exe is missing. Run tools\build_vrfkit.bat first (Review needs it)."
    }
    $py = Join-Path $Root ".venv\Scripts\python.exe"
    if (-not (Test-Path $py)) { throw "No .venv: run INSTALL.bat first." }
    & $py -m pip install --quiet "pyinstaller>=6.16"
    & $py -m pip install --quiet -r (Join-Path $Root "requirements.txt")
    Remove-Item -Recurse -Force (Join-Path $Root "build\pyinstaller") -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $appDir -ErrorAction SilentlyContinue
    & $py -m PyInstaller --noconfirm --clean --distpath (Join-Path $Root "dist") --workpath (Join-Path $Root "build\pyinstaller") (Join-Path $Root "packaging\RadianPublic.spec")
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }
}
if (-not (Test-Path $exe)) { throw "Missing $exe. Run without -SkipBuild first." }

if (Test-Path $zip) { Remove-Item -Force $zip }
Write-Host "[publish] zipping -> $zip"
# The zip holds one "Radian Public" folder, so unzipping anywhere gives a tidy folder.
Compress-Archive -Path $appDir -DestinationPath $zip -CompressionLevel Optimal
$sha = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToLowerInvariant()
$size = (Get-Item $zip).Length
Write-Host "[publish] size $([math]::Round($size / 1MB, 1)) MB, sha256 $sha"

if ($LocalOnly) {
    Write-Host "[publish] Built locally, nothing uploaded: $zip" -ForegroundColor Green
    exit 0
}

$notesPath = Join-Path $Root "dist\release-notes-$Version.md"
$body = if ($NotesFile) { Get-Content $NotesFile -Raw } elseif ($Notes) { $Notes } else { "Radian Public $Version" }
$body = $body.TrimEnd() + "`n`nSHA-256 of the zip: ``$sha```n"
[IO.File]::WriteAllText($notesPath, $body)

# gh writes "release not found" to stderr; Windows PowerShell would treat that as an error under "Stop".
$ErrorActionPreference = "Continue"
& gh release view $Tag --repo $Repo *> $null
$exists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = "Stop"
if ($exists) { throw "Release $Tag already exists on $Repo. Bump VERSION first." }
& gh release create $Tag $zip --repo $Repo --title "Radian Public $Version" --notes-file $notesPath --latest
if ($LASTEXITCODE -ne 0) { throw "gh release create failed" }
Write-Host "[publish] Published https://github.com/$Repo/releases/tag/$Tag" -ForegroundColor Green
