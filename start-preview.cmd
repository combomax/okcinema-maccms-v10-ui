@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18 or newer, then run this file again.
  pause
  exit /b 1
)
for /f "delims=" %%P in ('powershell -NoProfile -Command "$port=4173; while($port -lt 4200){$listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port); try{$listener.Start();$listener.Stop();$port;break}catch{$port++}}"') do set "PORT=%%P"
if not defined PORT (
  echo Could not find a free port between 4173 and 4199.
  pause
  exit /b 1
)
start "OK Cinema Preview Server" /D "%~dp0" cmd /k "set PORT=%PORT%&& npm start"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:%PORT%/"
endlocal
