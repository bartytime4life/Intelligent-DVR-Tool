@echo off
cd /d "%~dp0"
py -3 -IB Start.py
if errorlevel 1 pause
