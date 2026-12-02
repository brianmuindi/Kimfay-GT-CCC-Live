@echo off
rem Starts the POWER BI copy of the GT CCC: API on port 8001 and web app on port 3001.
rem It shares the Redis cache server (port 6379) with the original, using its own cache database and prefix.
cd /d "%~dp0"
netstat -ano | findstr /R /C:":6379 .*LISTENING" >nul || start "CCC Redis" /min "C:\laragon\bin\redis\redis-x64-5.0.14.1\redis-server.exe" --port 6379
start "CCC PBI API" /min cmd /c "php -d zend_extension=opcache -d opcache.enable=1 -d opcache.enable_cli=1 -d opcache.memory_consumption=128 -d opcache.max_accelerated_files=20000 -d opcache.validate_timestamps=1 -d opcache.revalidate_freq=1 -S 127.0.0.1:8001 -t ccc-api\public ccc-api\serve.php"
if not exist "ccc-web\.next\BUILD_ID" (
  echo First start: building the web app, this takes about a minute...
  call npm --prefix ccc-web run build
)
start "CCC PBI Web" /min cmd /c "npm --prefix ccc-web run start -- -p 3001"
rem Pulls from the SFA database every 20 minutes, 8:00 AM to 9:00 PM (close the "CCC PBI Sync" window to stop it).
start "CCC PBI Sync" /min cmd /k "cd ccc-api && php artisan sfa:sync --loop"
echo Starting... the Power BI copy opens at http://localhost:3001 in a few seconds.
timeout /t 6 >nul
start "" http://localhost:3001
