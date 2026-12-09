# easeDemo

**Share local. Anywhere.**

easeDemo is a Windows desktop application that lets developers securely share locally running web applications through a public URL. Recipients can access the shared application directly from their browser without installing anything.

## Features

- **Local Application Detection** - Detects locally running web applications and their ports.
- **Public Sharing** - Exposes a selected local application through a public URL using Cloudflare Tunnel.
- **Password Protection** - Protects shared applications with password-based authentication.
- **Time-Bound Sessions** - Automatically expires sharing sessions after the selected duration.
- **Session Management** - Start and stop sharing sessions from the desktop application.
- **Standalone Windows Installer** - Packages the application for installation on Windows.

## Tech Stack

| Component | Technologies |
|---|---|
| Desktop application | Electron, React, TypeScript |
| UI | Tailwind CSS |
| Local sharing engine | Node.js |
| HTTP forwarding | HTTP Proxy |
| Public tunnelling | Cloudflare Tunnel |
| Build and packaging | Vite, Electron Builder |

## Project Structure

```text
easeDemo/
|-- apps/
|   |-- desktop/          # Electron desktop application
|   |-- demo-app/         # Sample application for testing
|-- services/
|   |-- local-agent/      # Local detection, proxy and tunnel engine
|-- scripts/
|   |-- download-cloudflared.ps1
|-- packages/
|-- .gitignore
|-- README.md
```

## Prerequisites

- Windows 10 or later
- Node.js and npm
- Internet connection for downloading Cloudflare Tunnel

## Getting Started

### 1. Clone the repository

```powershell
git clone https://github.com/BattuNarayana/easeDemo.git
cd easeDemo
```

### 2. Download Cloudflare Tunnel

Run this from the project root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\download-cloudflared.ps1
```

The script downloads the pinned Cloudflare Tunnel version and verifies its SHA-256 checksum.

### 3. Install dependencies

```powershell
cd apps/desktop
npm install
```

### 4. Start easeDemo

```powershell
npm run dev
```

The desktop application starts in development mode.

## Build a Windows Installer

From `apps/desktop`, run:

```powershell
npm run dist:win
```

The generated Windows installer will be available in:

```text
apps/desktop/release/
```

## How It Works

1. easeDemo detects locally running web applications.
2. The developer selects an application and its port.
3. A password and session duration are configured.
4. easeDemo starts a local authentication-protected reverse proxy.
5. Cloudflare Tunnel exposes the proxy through a public URL.
6. The recipient opens the URL and authenticates in their browser.
7. The developer can stop the session, or it expires automatically.

## Current Status

easeDemo is an early working MVP. The standalone Windows application has been packaged and tested with local application detection, password-protected sharing, public tunnelling, and session expiry.

## Limitations

- Currently targets Windows.
- Uses Cloudflare Quick Tunnels, which provide temporary URLs and are not intended as a production uptime guarantee.
- Currently focuses on sharing one application endpoint per session.
- A production-grade account system and centralized session-management backend are not yet implemented.

## Future Improvements

- Persistent tunnel URLs and custom domains.
- Multi-service routing.
- User accounts and centralized session management.
- Improved session analytics and monitoring.
- Cross-platform desktop support.

---

**easeDemo - Share local. Anywhere.**
