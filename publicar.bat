@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   Aranda Riber Infantil C - Publicar en GitHub Pages
echo ========================================================
echo.

echo [1/5] Generando data/jugadores.json (solo lectura)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\generar_jugadores.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Publicacion cancelada: no se pudo generar jugadores.json.
  pause
  exit /b 1
)

echo.
echo [2/5] Validando archivos JSON...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\validar_json.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Publicacion cancelada: corrige los errores del JSON antes de subir.
  pause
  exit /b 1
)

echo.
echo [3/5] Comprobando Git...
where git >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Git no esta instalado o no esta en el PATH.
  pause
  exit /b 1
)

if not exist ".git" (
  echo [AVISO] Esta carpeta aun no esta vinculada a un repositorio Git.
  echo Para vincularla a GitHub por primera vez:
  echo   1. git init -b main
  echo   2. git remote add origin https://github.com/TU_USUARIO/TU_REPO.git
  echo   3. Vuelve a ejecutar publicar.bat
  pause
  exit /b 1
)

echo.
echo [4/5] Comprobando cambios...
git status --porcelain > "%TEMP%\aranda_git_status.tmp"
for %%A in ("%TEMP%\aranda_git_status.tmp") do set "HAS_CHANGES=%%~zA"
del "%TEMP%\aranda_git_status.tmp" >nul 2>nul

if "%HAS_CHANGES%"=="0" (
  echo No hay cambios pendientes para publicar.
  pause
  exit /b 0
)

set "DEFAULT_MSG=Actualizacion entrenamientos %DATE%"
set "COMMIT_MSG="
set /p "COMMIT_MSG=Mensaje del commit (Enter para '%DEFAULT_MSG%'): "
if "%COMMIT_MSG%"=="" set "COMMIT_MSG=%DEFAULT_MSG%"

echo.
echo [5/5] Subiendo cambios a GitHub...
git add -A
if errorlevel 1 goto :giterr
git commit -m "%COMMIT_MSG%"
if errorlevel 1 goto :giterr
git push
if errorlevel 1 goto :giterr

echo.
echo [OK] Publicado correctamente. GitHub Pages se actualizara en 1-2 minutos.
pause
exit /b 0

:giterr
echo.
echo [ERROR] Hubo un problema al ejecutar Git. Revisa la salida anterior.
pause
exit /b 1
