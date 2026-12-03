@echo off
rem Starts TwinFit on http://localhost:8765 (this computer only) and opens it in your browser.
rem Keep this window open while you use TwinFit; close it to stop.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\tools\serve.ps1"
