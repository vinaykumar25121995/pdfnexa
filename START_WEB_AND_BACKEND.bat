@echo off
cd /d "%~dp0"
echo Starting PDFNexa Backend API on http://localhost:5000 ...
start "PDFNexa Backend" cmd /k "cd /d ""%~dp0"" && node backend\dist\server.js"
echo Starting PDFNexa Web Platform on http://localhost:3000 ...
start "PDFNexa Web" cmd /k "cd /d ""%~dp0web"" && node ..\node_modules\next\dist\bin\next start -p 3000"
timeout /t 3 /nobreak >nul
start "" "http://localhost:3000"
