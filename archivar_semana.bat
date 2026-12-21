@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   Aranda Riber Infantil C - Archivar semana actual
echo ========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\archivar_semana.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo archivar la semana.
  pause
  exit /b 1
)

echo.
pause
