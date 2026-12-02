@echo off
rem Start the GT CCC control room on http://localhost:8765
cd /d "%~dp0"
python -m uvicorn server.main:app --host 127.0.0.1 --port 8765
