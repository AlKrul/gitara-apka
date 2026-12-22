@echo off
rem ===========================================================================
rem  build.bat - buduje samodzielna wersje Windows: dist\ApkaGitarowa.exe
rem
rem  Uzycie:   build.bat [--clean] [--no-tests] [--debug]
rem    --clean     usuwa katalog build\ przed konfiguracja
rem    --no-tests  pomija budowanie i uruchamianie testow
rem    --debug     buduje konfiguracje Debug zamiast Release
rem
rem  Wymagania: CMake 3.24+, Python 3, Visual Studio (Build Tools) z C++.
rem ===========================================================================
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"

set "BUILD_DIR=build"
set "CONFIG=Release"
set "TESTS=ON"
set "CLEAN=0"

:parse_args
if "%~1"=="" goto args_done
if /i "%~1"=="--clean"    ( set "CLEAN=1"    & shift & goto parse_args )
if /i "%~1"=="--no-tests" ( set "TESTS=OFF"  & shift & goto parse_args )
if /i "%~1"=="--debug"    ( set "CONFIG=Debug" & shift & goto parse_args )
if /i "%~1"=="-h"     goto usage
if /i "%~1"=="--help" goto usage
echo [build] Nieznany argument: %~1
goto usage
:args_done

rem --- Znajdz CMake: PATH, potem CMake dolaczony do CLion / Visual Studio -----
set "CMAKE="
where cmake >nul 2>&1 && set "CMAKE=cmake"
if not defined CMAKE (
    for /d %%D in ("%ProgramFiles%\JetBrains\CLion*") do (
        if exist "%%~D\bin\cmake\win\x64\bin\cmake.exe" set "CMAKE=%%~D\bin\cmake\win\x64\bin\cmake.exe"
    )
)
if not defined CMAKE (
    set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
    if exist "!VSWHERE!" (
        for /f "usebackq delims=" %%P in (`"!VSWHERE!" -latest -products * -property installationPath`) do (
            set "VSCMAKE=%%P\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
            if exist "!VSCMAKE!" set "CMAKE=!VSCMAKE!"
        )
    )
)
if not defined CMAKE (
    echo [build] BLAD: nie znaleziono CMake. Zainstaluj CMake 3.24+ lub dodaj go do PATH.
    exit /b 1
)
echo [build] CMake: %CMAKE%

set "PY_CMD="
where python >nul 2>&1 && set "PY_CMD=python"
if not defined PY_CMD (
    where py >nul 2>&1 && set "PY_CMD=py -3"
)
if not defined PY_CMD (
    echo [build] BLAD: nie znaleziono Pythona 3 ^(wymagany do osadzania zasobow web/^).
    exit /b 1
)

if "%CLEAN%"=="1" if exist "%BUILD_DIR%" (
    echo [build] Usuwanie %BUILD_DIR%\ ...
    rmdir /s /q "%BUILD_DIR%" || exit /b 1
)

rem --- Konfiguracja -----------------------------------------------------------
rem Lokalny build ma commit "dev", wiec auto-updater go pomija. Z prawdziwym SHA
rem podmienilby swiezy plik na wydanie "latest" z GitHuba (porownuje tylko, czy SHA sa rozne).
echo [build] Konfiguracja ^(%CONFIG%, testy=%TESTS%^) ...
"%CMAKE%" -B "%BUILD_DIR%" ^
    -DGITARA_BUILD_JUCE_APP=OFF ^
    -DGITARA_BUILD_DESKTOP_APP=ON ^
    -DGITARA_BUILD_COMMIT=dev ^
    -DGITARA_BUILD_TESTS=%TESTS%
if errorlevel 1 ( echo [build] BLAD: konfiguracja CMake nie powiodla sie. & exit /b 1 )

rem --- Budowanie --------------------------------------------------------------
echo [build] Budowanie ...
"%CMAKE%" --build "%BUILD_DIR%" --config %CONFIG% --parallel
if errorlevel 1 ( echo [build] BLAD: budowanie nie powiodlo sie. & exit /b 1 )

rem --- Testy ------------------------------------------------------------------
if "%TESTS%"=="ON" (
    for %%C in ("%CMAKE%") do set "CTEST=%%~dpCctest.exe"
    if not exist "!CTEST!" set "CTEST=ctest"
    echo [build] Testy ...
    "!CTEST!" --test-dir "%BUILD_DIR%" --output-on-failure -C %CONFIG%
    if errorlevel 1 ( echo [build] BLAD: testy nie przeszly. & exit /b 1 )
)

rem --- Kopia do dist\ i szybki test uruchomieniowy -----------------------------
set "EXE=%BUILD_DIR%\%CONFIG%\ApkaGitarowa.exe"
if not exist "%EXE%" set "EXE=%BUILD_DIR%\ApkaGitarowa.exe"
if not exist "%EXE%" ( echo [build] BLAD: nie znaleziono ApkaGitarowa.exe w %BUILD_DIR%\. & exit /b 1 )

if not exist dist mkdir dist
copy /y "%EXE%" "dist\ApkaGitarowa.exe" >nul || exit /b 1

echo [build] Smoke test ...
"dist\ApkaGitarowa.exe" --version
if errorlevel 1 ( echo [build] BLAD: --version zwrocil blad. & exit /b 1 )
"dist\ApkaGitarowa.exe" --headless-check --no-update
if errorlevel 1 ( echo [build] BLAD: --headless-check zwrocil blad. & exit /b 1 )
if /i "%CONFIG%"=="Release" (
    %PY_CMD% tools\check_win_deps.py "dist\ApkaGitarowa.exe"
    if errorlevel 1 ( echo [build] BLAD: ApkaGitarowa.exe wymaga zewnetrznych DLL MSVC! & exit /b 1 )
)

echo.
echo [build] Gotowe: %CD%\dist\ApkaGitarowa.exe
exit /b 0

:usage
echo Uzycie: build.bat [--clean] [--no-tests] [--debug]
exit /b 2
