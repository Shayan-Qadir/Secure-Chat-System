@echo off
rem Secure Chat - view the database contents as tables (read-only SELECT queries).
rem Needs the MongoDB container from start.bat to be running. Queries are in queries.js.
setlocal
chcp 65001 <nul >nul
set CONTAINER=secure-chat-mongo

docker exec %CONTAINER% true <nul >nul 2>&1
if errorlevel 1 (
    echo [X] MongoDB container "%CONTAINER%" is not running. Run start.bat first.
    pause
    exit /b 1
)
docker cp "%~dp0queries.js" %CONTAINER%:/tmp/queries.js <nul >nul

:menu
echo.
echo ===== Secure Chat database =====
echo   1. Users
echo   2. Messages (with sender / receiver names)
echo   3. Messages between two users
echo   4. Message count per user and type
echo   5. Row count per collection
echo   6. Image / audio messages (stored size)
echo   0. Exit
echo.
set "choice="
set /p choice=Select a query:
if not defined choice exit /b 0
if "%choice%"=="0" exit /b 0
if "%choice%"=="3" goto pair
if "%choice%"=="1" goto run
if "%choice%"=="2" goto run
if "%choice%"=="4" goto run
if "%choice%"=="5" goto run
if "%choice%"=="6" goto run
echo Invalid choice.
goto menu

:pair
set "userA="
set "userB="
set /p userA=First username:
set /p userB=Second username:

:run
docker exec %CONTAINER% mongosh secure-chat --quiet --eval "var choice=%choice%, userA='%userA%', userB='%userB%';" /tmp/queries.js <nul
goto menu
