@echo off
echo 🎭 Starting GDG Storytelling Game with MongoDB Backend...

REM Check if Node.js is installed
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Node.js is not installed. Please install Node.js first.
    echo    Download from: https://nodejs.org/
    pause
    exit /b 1
)

REM Check if Python is installed
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Python is not installed. Please install Python first.
    pause
    exit /b 1
)

echo ✅ Node.js and Python are installed

REM Install backend dependencies
echo 📦 Installing backend dependencies...
cd server
npm install

if %errorlevel% neq 0 (
    echo ❌ Failed to install backend dependencies
    pause
    exit /b 1
)

echo ✅ Backend dependencies installed

REM Start backend server
echo 🚀 Starting backend server...
start "Backend Server" cmd /k "npm run dev"

REM Wait a moment for backend to start
timeout /t 3 /nobreak >nul

REM Start frontend server
echo 🌐 Starting frontend server...
cd ..
start "Frontend Server" cmd /k "python -m http.server 8000"

echo.
echo 🎉 GDG Storytelling Game is now running!
echo.
echo 📡 Backend API: http://localhost:5000
echo 🌐 Frontend: http://localhost:8000
echo 🗄️ MongoDB: Connected to Atlas cluster
echo.
echo Press any key to open the game in your browser...
pause >nul

REM Open browser
start http://localhost:8000

echo.
echo Press any key to exit...
pause >nul
