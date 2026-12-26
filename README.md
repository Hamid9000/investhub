# InvestHub

InvestHub is a web application for tracking stock portfolios and strategies.

## Open on Windows

1. Download the repository using **Code → Download ZIP** on GitHub and extract it.
2. Open the extracted folder.
3. Double-click **Start-InvestHub.bat**.
4. The login page opens in your default browser. Keep the server window open while using the site.
5. Press **Ctrl+C** in the server window to stop it.

The launcher uses Windows PowerShell and serves the site locally. No separate package installation is required. An internet connection is needed for Supabase authentication and data.

## Open from PowerShell

From the project folder, run

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-InvestHub.ps1
```

The server normally opens http://127.0.0.1:8765/index.html. If the port is busy, it tries ports 8766 through 8784. Use the address printed in the server window.

## Login and configuration

The app uses Supabase from `auth-client.js`. Email login and registration require a configured Supabase project. Google login requires the Google provider to be enabled. For local authentication redirects, add the local login URL printed by the launcher to the allowed redirect URLs in Supabase Auth settings. If you use a different port, add that URL too.

The QR login preview is currently unconnected. Opening `index.html` directly as a file can prevent JavaScript modules from loading, so use the launcher.

## Main files

- `index.html` — login page
- `dashboard.html` — dashboard
- `auth-client.js` — Supabase authentication configuration
- `Start-InvestHub.bat` and `Start-InvestHub.ps1` — Windows launcher and local server
