@echo off
setlocal

set "REPO_URL=https://github.com/dewecorp/swiftget_downloader.git"
set "PROJECT_DIR=%~dp0"
set "BACKUP_ZIP=%~dp0..\swiftget_backup.zip"
set "STAGE=%TEMP%\swiftget_backup_stage"

echo === SwiftGet Git Backup ===
cd /d "%PROJECT_DIR%"

REM pastikan remote origin ada
git remote get-url origin >nul 2>&1
if errorlevel 1 (
  git remote add origin "%REPO_URL%"
) else (
  git remote set-url origin "%REPO_URL%"
)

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

REM backup zip cepat: kecualikan folder besar
if exist "%STAGE%" rmdir /s /q "%STAGE%"
mkdir "%STAGE%"
robocopy "%PROJECT_DIR%" "%STAGE%" /E /XD node_modules dist .git build\icon* /XF *.zip *.7z >nul
if exist "%BACKUP_ZIP%" del /f /q "%BACKUP_ZIP%"
powershell -NoProfile -Command "Compress-Archive -Path '%STAGE%\*' -DestinationPath '%BACKUP_ZIP%' -CompressionLevel Fastest -Force"
rmdir /s /q "%STAGE%" >nul 2>&1
if exist "%BACKUP_ZIP%" echo Backup dibuat: %BACKUP_ZIP%

echo === Selesai ===
pause
