@echo off
rem Starts Oculus on this computer and opens it in your browser (T-056, D-088).
rem Double-click this file, or make a desktop shortcut to it. This window
rem closes once Oculus runs; its icon beside the clock opens it again and
rem stops it (S-3790). The very first time it also sets up Oculus's
rem database (T-057) and asks a few questions. The first time, and after each
rem update, it builds Oculus first, which takes a few minutes; it installs
rem what Oculus needs (from the internet) only when an update changes that.
rem If Oculus is already running, it just opens it (S-034e).
setlocal
cd /d "%~dp0.."

rem Ask first if Oculus runs, so nothing is rebuilt under it
rem (Builds from before S-034e have no desktop-probe-cli.js.)
if not exist "packages\api\dist\desktop-probe-cli.js" goto pull
node packages\api\dist\desktop-probe-cli.js
rem 0: a window opened on the running Oculus. 4: it's starting or busy.
rem 6: it runs with another database. 5: not running, so get the latest
rem from GitHub first. Anything else (the probe couldn't run, as after an
rem interrupted install): update without pulling, since Oculus may be open.
if "%ERRORLEVEL%"=="0" exit /b 0
if "%ERRORLEVEL%"=="4" goto wait
if "%ERRORLEVEL%"=="6" goto failed
if "%ERRORLEVEL%"=="5" goto pull
goto update

:pull
rem Gets the latest Oculus from GitHub (git pull --ff-only, D-221). Never
rem stops the start: offline, no git, or "updateFromGitHub": false in
rem desktop.json just starts the version this folder has.
node scripts\desktop-pull.mjs & goto update

:update
rem The pull may have changed this file, and cmd reads on from where it was in
rem the old one: the jump here, read before the pull, finds its place anew (S-2037).
rem Installs (only if the update changed what Oculus needs) and builds
rem (only if something changed). Needs no git; offline is fine unless an
rem install is needed. 12: another window is updating.
node scripts\desktop-update.mjs
if "%ERRORLEVEL%"=="12" goto wait
if not "%ERRORLEVEL%"=="0" goto failed

set "SETTINGS=%APPDATA%\Oculus"
if defined OCULUS_DESKTOP_HOME set "SETTINGS=%OCULUS_DESKTOP_HOME%"
set "RETRIED="
if defined OCULUS_DATABASE_URL goto start
if not exist "%SETTINGS%\desktop.json" goto database
rem A desktop.json with only a port still needs the database made.
findstr /c:"\"databaseUrl\"" "%SETTINGS%\desktop.json" >nul || goto database
goto start

:database
echo Setting up Oculus's database...
node packages\api\dist\desktop-database-cli.js
rem 5: only the public sites' reader couldn't be added; Oculus works as before.
if "%ERRORLEVEL%"=="5" goto start
if not "%ERRORLEVEL%"=="0" goto failed

:start
rem Node directly (not npm run), so its exit code arrives as it is.
node packages\api\dist\desktop-cli.js --background
rem 3: the database is made but the setup questions were never finished.
if "%ERRORLEVEL%"=="3" if not defined RETRIED (
  set "RETRIED=1"
  goto database
)
rem 4: another start is still starting or busy; leave its message on screen.
if "%ERRORLEVEL%"=="4" goto wait
if not "%ERRORLEVEL%"=="0" goto failed
exit /b 0

:wait
pause
exit /b 0

:failed
rem Any code but 0, below 0 too: a crash on Windows gives one (S-2037).
echo.
echo Oculus did not start. The message above says why.
pause
exit /b 1
