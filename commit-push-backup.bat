@echo off
setlocal

set "REPO_URL=https://github.com/dewecorp/swiftget_downloader.git"
set "PROJECT_DIR=%~dp0"
set "BACKUP_ZIP=%~dp0..\swiftget_backup.zip"

echo === SwiftGet Git Backup ===
cd /d "%PROJECT_DIR%"

REM pastikan remote origin ada
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  git remote add origin "%REPO_URL%"
) else (
  git remote set-url origin "%REPO_URL%"
)

REM status
git status --short

set /p MSG="Pesan commit (kosong = 'update'): "
if "%MSG%"=="" set "MSG=update"

git add -A
git commit -m "%MSG%" 2>nul
if errorlevel 1 echo (tidak ada perubahan untuk dicommit)

git push -u origin master
if errorlevel 1 (
  echo Push master gagal, coba branch main...
  git branch -M main
  git push -u origin main
)

REM backup zip (timpa)
powershell -NoProfile -Command "if (Test-Path '%BACKUP_ZIP%') { Remove-Item '%BACKUP_ZIP%' -Force }; Compress-Archive -Path '%PROJECT_DIR%*' -DestinationPath '%BACKUP_ZIP%' -Force"
if exist "%BACKUP_ZIP%" echo Backup dibuat: %BACKUP_ZIP%

echo === Selesai ===
pause
