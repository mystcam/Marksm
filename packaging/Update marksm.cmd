@echo off
title Update marksm
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\updater.ps1" -PackagePath "%~1"
if errorlevel 1 pause
