@echo off
setlocal DisableDelayedExpansion
where.exe node.exe >nul 2>&1
if errorlevel 1 goto missing
node.exe "%~dp0launch.cjs" %*
set "rc=%errorlevel%"
if "%rc%"=="0" exit /b 0
goto failed
:missing
set "rc=1"
:failed
for /f "tokens=2 delims=:" %%C in ('chcp') do set "oldcp=%%C"
chcp 65001 >nul
if not defined oldcp goto end
where.exe node.exe >nul 2>&1
if errorlevel 1 echo Không tìm thấy Node.js trong PATH. Hãy cài Node.js từ phiên bản 22.24.0 trở lên tại https://nodejs.org/ rồi mở lại cửa sổ dòng lệnh. 1>&2
if not "%~1"=="" goto end
echo Nhấn phím bất kỳ để đóng cửa sổ này.
pause >nul
:end
if defined oldcp chcp %oldcp% >nul
exit /b %rc%
