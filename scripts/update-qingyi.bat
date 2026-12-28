@echo off
chcp 65001 >nul
setlocal

set "SCRIPT_DIR=%~dp0"
set "TARGET_DIR=%SCRIPT_DIR%qingyi-ext"
set "ZIP_URL=https://github.com/fu474289451/fanyi/archive/refs/heads/prebuilt.zip"

echo.
echo 正在从 GitHub 下载最新版轻译 QingYi...
echo 目标目录: %TARGET_DIR%
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $tmp=Join-Path $env:TEMP ('qingyi-upd-'+[guid]::NewGuid().ToString('N')); try { New-Item -ItemType Directory -Path $tmp -Force | Out-Null; $zip=Join-Path $tmp 'prebuilt.zip'; $ext=Join-Path $tmp 'extract'; Invoke-WebRequest -Uri $env:ZIP_URL -OutFile $zip -UseBasicParsing; Expand-Archive -LiteralPath $zip -DestinationPath $ext -Force; $m=Get-ChildItem -LiteralPath $ext -Recurse -Filter 'manifest.json' | Select-Object -First 1; if (-not $m) { throw '下载包中未找到 manifest.json' }; $src=$m.Directory.FullName; $ver=(Get-Content -LiteralPath $m.FullName -Raw -Encoding UTF8 | ConvertFrom-Json).version; New-Item -ItemType Directory -Path $env:TARGET_DIR -Force | Out-Null; Get-ChildItem -LiteralPath $env:TARGET_DIR -Force | Remove-Item -Recurse -Force; Get-ChildItem -LiteralPath $src -Force | Copy-Item -Destination $env:TARGET_DIR -Recurse -Force; Write-Host ('[OK] 已更新轻译 QingYi 到 v'+$ver+' -> '+$env:TARGET_DIR) -ForegroundColor Green } catch { Write-Host ('[错误] '+$_.Exception.Message) -ForegroundColor Red; exit 1 } finally { if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue } }"

if errorlevel 1 (
  echo.
  echo 更新失败，请检查网络连接或代理是否能访问 github.com 后重试。
  echo.
  pause
  exit /b 1
)

echo.
echo 请打开 chrome://extensions/ ：
echo - 首次安装：开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择上面的目录。
echo - 升级更新：点击「轻译 QingYi」卡片右下角的刷新图标即可。
echo.
pause
