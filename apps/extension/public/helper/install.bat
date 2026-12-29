@echo off
rem Connects the Video Library extension to yt-dlp on this computer (once). Undo: uninstall.bat
where yt-dlp >nul 2>nul || (
  echo yt-dlp is not installed. Windows can install it from its own store ^(with FFmpeg and Deno, about 200 MB^).
  choice /m "Install yt-dlp now"
  if errorlevel 2 goto connect
  winget install --id yt-dlp.yt-dlp -e
)
:connect
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.videolibrary.helper" /ve /t REG_SZ /d "%~dp0host.json" /f >nul && echo Connected. Open the extension's popup on a video and press Download. || echo Could not connect.
if not "%1"=="quiet" pause
