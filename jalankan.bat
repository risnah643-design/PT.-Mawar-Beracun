@echo off
setlocal
cd /d "%~dp0"

title Aplikasi Toko Mawar Beracun
echo ======================================
echo  Menyiapkan Aplikasi Ms-04 Retail
echo ======================================
echo.

where bun >nul 2>nul
if errorlevel 1 (
  echo ERROR: Bun belum terpasang atau belum dikenali.
  echo Instal Bun versi 1.4 atau lebih baru, lalu jalankan file ini lagi.
  pause
  exit /b 1
)

for /f "tokens=1,2 delims=." %%A in ('bun --version') do (
  set "BUN_MAJOR=%%A"
  set "BUN_MINOR=%%B"
)
if not defined BUN_MAJOR (
  echo ERROR: Versi Bun tidak dapat diperiksa.
  pause
  exit /b 1
)
if %BUN_MAJOR% LSS 1 (
  echo ERROR: Retail memerlukan Bun versi 1.4 atau lebih baru.
  pause
  exit /b 1
)
if %BUN_MAJOR% EQU 1 if %BUN_MINOR% LSS 4 (
  echo ERROR: Retail memerlukan Bun versi 1.4 atau lebih baru.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Menginstal dependency dengan Bun...
  call bun install
  if errorlevel 1 (
    echo ERROR: Dependency gagal diinstal.
    pause
    exit /b 1
  )
)

set "MYSQL="
set "MYSQLADMIN="
if exist "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysql.exe" (
  set "MYSQL=C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysql.exe"
  set "MYSQLADMIN=C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysqladmin.exe"
) else if exist "C:\xampp\mysql\bin\mysql.exe" (
  set "MYSQL=C:\xampp\mysql\bin\mysql.exe"
  set "MYSQLADMIN=C:\xampp\mysql\bin\mysqladmin.exe"
)

if not defined MYSQL (
  echo ERROR: MySQL Laragon atau XAMPP tidak ditemukan.
  echo Pastikan Laragon atau XAMPP sudah terpasang.
  pause
  exit /b 1
)

"%MYSQLADMIN%" --host=localhost --port=3306 --user=root ping >nul 2>nul
if errorlevel 1 (
  echo MySQL belum aktif.
  if exist "C:\laragon\laragon.exe" (
    echo Membuka Laragon... tekan Start All, lalu kembali ke jendela ini.
    start "" "C:\laragon\laragon.exe"
  ) else if exist "C:\xampp\xampp-control.exe" (
    echo Membuka XAMPP... tekan Start pada MySQL, lalu kembali ke jendela ini.
    start "" "C:\xampp\xampp-control.exe"
  )
  pause
)

"%MYSQLADMIN%" --host=localhost --port=3306 --user=root ping >nul 2>nul
if errorlevel 1 (
  echo ERROR: MySQL masih belum dapat dijangkau di localhost:3306.
  echo Aktifkan MySQL di Laragon atau XAMPP, lalu jalankan file ini lagi.
  pause
  exit /b 1
)

set "DB_CHECK_FILE=%TEMP%\ms04-retail-dbcheck-%RANDOM%.txt"
"%MYSQL%" --host=localhost --port=3306 --user=root --batch --skip-column-names -e "SELECT IF(EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema='db_retail' AND table_name='retails'), 'EXISTS', 'MISSING');" > "%DB_CHECK_FILE%" 2>nul
if errorlevel 1 (
  del /q "%DB_CHECK_FILE%" >nul 2>nul
  echo ERROR: Tidak dapat memeriksa database db_retail.
  echo Pastikan MySQL aktif dan akun root dapat digunakan.
  pause
  exit /b 1
)

findstr /x /c:"EXISTS" "%DB_CHECK_FILE%" >nul
if not errorlevel 1 (
  del /q "%DB_CHECK_FILE%" >nul 2>nul
  echo Database db_retail sudah tersedia. Data yang ada akan dipertahankan.
) else (
  findstr /x /c:"MISSING" "%DB_CHECK_FILE%" >nul
  if errorlevel 1 (
    del /q "%DB_CHECK_FILE%" >nul 2>nul
    echo ERROR: Hasil pemeriksaan database db_retail tidak dikenali.
    pause
    exit /b 1
  )
  del /q "%DB_CHECK_FILE%" >nul 2>nul
  echo Menyiapkan database dan data contoh...
  "%MYSQL%" --host=localhost --port=3306 --user=root < "migrations\0001_init.sql"
  if errorlevel 1 (
    echo ERROR: Setup database gagal.
    echo Periksa koneksi MySQL atau password root.
    pause
    exit /b 1
  )
)

echo.
echo Memulai server aplikasi...
echo Setelah muncul alamat http://localhost:3004, browser akan dibuka.
echo.

start "" "http://localhost:3004"
call bun run start

if errorlevel 1 (
  echo.
  echo ERROR: Server aplikasi berhenti atau gagal dijalankan.
  pause
)
