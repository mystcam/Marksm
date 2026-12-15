@echo off
title marksm
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\launcher.ps1" %*
if errorlevel 1 pause
