@echo off
rem Uzbek Street Racing sayti. Oynani yopsangiz sayt to'xtaydi.
cd /d "%~dp0"
start "" http://127.0.0.1:8177
node server.js
pause
