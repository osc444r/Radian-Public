@echo off
setlocal
rem Builds Review's replay reader (vrfkit) from source and puts it where the
rem Radian Public picks it up (vendor\vrfkit). Needs Rust (rustup) and
rem Microsoft's C++ build tools. Run again after a VALORANT patch once vrfkit
rem has a release that reads the new build: change VRF_TAG and VRF_COMMIT.
cd /d "%~dp0.."

set VRF_REPO=https://github.com/yakisoba0728/vrfkit.git
set VRF_TAG=v0.7.0
set VRF_COMMIT=fb63d5442f94f45d2afaf7c6373153384ca82b8c
set VRF_RUST=1.86.0
set SRC=third_party\vrfkit-%VRF_TAG:~1%
set OUT=vendor\vrfkit

where cargo >nul 2>nul || set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
where cargo >nul 2>nul || (echo Rust is not installed. Install it with: winget install --id Rustlang.Rustup -e & exit /b 1)

if not exist "%SRC%\Cargo.toml" (
  echo [vrfkit] Fetching %VRF_TAG% ...
  git clone --quiet --branch %VRF_TAG% --single-branch %VRF_REPO% "%SRC%" || exit /b 1
)
for /f %%c in ('git -C "%SRC%" rev-parse HEAD') do set HAVE=%%c
if /i not "%HAVE%"=="%VRF_COMMIT%" (
  echo [vrfkit] %SRC% is at %HAVE%, expected %VRF_COMMIT%. Not building unchecked code.
  exit /b 1
)

echo [vrfkit] Building with Rust %VRF_RUST% ...
rustup toolchain list | findstr /b "%VRF_RUST%" >nul || rustup toolchain install %VRF_RUST% --profile minimal || exit /b 1
pushd "%SRC%"
cargo +%VRF_RUST% build --release --locked -p vrfkit || (popd & exit /b 1)
popd

if not exist "%OUT%" mkdir "%OUT%"
copy /y "%SRC%\target\release\vrfkit.exe" "%OUT%\vrfkit.exe" >nul || exit /b 1
copy /y "%SRC%\LICENSE" "%OUT%\LICENSE" >nul
copy /y "%SRC%\NOTICE.md" "%OUT%\NOTICE.md" >nul
echo [vrfkit] Ready: %OUT%\vrfkit.exe (%VRF_TAG%, %VRF_COMMIT:~0,7%)
endlocal
