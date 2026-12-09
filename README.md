 <div align="center">

# easeDemo

### Share local. Anywhere.

**Share your locally running web applications with anyone through a password-protected public URL. No deployment. No installation for the recipient.**

[![Platform](https://img.shields.io/badge/Platform-Windows-0078D4?logo=windows)](https://www.microsoft.com/windows)
[![Electron](https://img.shields.io/badge/Electron-Desktop-47848F?logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-UI-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Language-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Tunnel](https://img.shields.io/badge/Tunneling-Cloudflare-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)

</div>

---

## What is easeDemo?

Sharing a project running on `localhost` usually means deploying it, configuring hosting, or asking someone to set up the project locally.

**easeDemo makes that simpler.**

It is a Windows desktop application that detects locally running web applications and makes a selected application accessible through a public URL. The shared link is protected by password-based authentication and can be configured to expire after a selected duration.

The recipient simply opens the link in a browser and enters the password.

## ✨ Features

| Feature | Description |
|---|---|
| 🔍 **Local App Detection** | Detects locally running web applications and their ports. |
| 🌐 **Public Sharing** | Exposes a selected local application through a public URL. |
| 🔐 **Password Protection** | Restricts access using password-based authentication. |
| ⏱️ **Time-Limited Sessions** | Automatically expires sharing sessions after the selected duration. |
| 🎛️ **Session Management** | Start and stop sharing directly from the desktop application. |
| 📦 **Windows Installer** | Packaged as a standalone Windows desktop installer. |

### ⬇️ Download easeDemo for Windows

1. Open the [easeDemo v1.0.0 Release](https://github.com/BattuNarayana/easeDemo/releases/tag/v1.0.0).
2. Under **Assets**, download `easeDemo Setup 1.0.0.exe`.
3. Run the installer and complete the installation.
4. Launch easeDemo from the Windows Start Menu.

That's it! You're ready to share your locally running web applications.

**Note:** Currently, easeDemo supports Windows only.

## ⚙️ How It Works

```text
┌──────────────────────────┐
│  Your Local Web App      │
│  localhost:3000          │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│  easeDemo Local Agent    │
│  Detection + Auth Proxy  │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│  Cloudflare Quick Tunnel │
│  Public HTTPS URL        │
└────────────┬─────────────┘
             │
             ▼
┌──────────────────────────┐
│  Recipient's Browser     │
│  Password Authentication│
└──────────────────────────┘
```

**Sharing flow:**

1. easeDemo detects locally running web applications.
2. Select the application and its port.
3. Configure a password and session duration.
4. easeDemo starts the authentication-protected local proxy.
5. Cloudflare Tunnel exposes the proxy through a public URL.
6. Share the URL with the recipient.
7. The recipient authenticates through their browser.
8. Stop the session whenever you want, or let it expire automatically.

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| Desktop Framework | Electron |
| Frontend | React, TypeScript |
| Styling | Tailwind CSS |
| Local Agent | Node.js |
| Request Forwarding | HTTP Proxy |
| Public Tunneling | Cloudflare Tunnel |
| Build Tooling | Vite, Electron Builder |

## 🚀 Getting Started

### Prerequisites

- Windows 10 or later
- Node.js and npm
- Internet connection to download Cloudflare Tunnel

### 1. Clone the repository

```bash
git clone https://github.com/BattuNarayana/easeDemo.git
cd easeDemo
```

### 2. Download Cloudflare Tunnel

Run this command from the project root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\download-cloudflared.ps1
```

The script downloads the pinned Cloudflare Tunnel version and verifies its SHA-256 checksum.

### 3. Install dependencies

```bash
cd apps/desktop
npm install
```

### 4. Run in development mode

```bash
npm run dev
```

The easeDemo desktop application should now launch.

## 📦 Build the Windows Installer

From the `apps/desktop` directory, run:

```bash
npm run dist:win
```

The generated installer will be available in:

```text
apps/desktop/release/
```

## 📁 Project Structure

```text
easeDemo/
│
├── apps/
│   ├── desktop/              # Electron desktop application
│   └── demo-app/             # Sample application for testing
│
├── services/
│   └── local-agent/          # Detection, proxy and tunnel engine
│
├── scripts/
│   └── download-cloudflared.ps1
│
├── packages/
├── .gitignore
└── README.md
```

## 📌 Current Status

**Version 1.0.0 — Initial Working MVP**

The Windows desktop application has been packaged and tested with:

- Local application detection
- Password-protected public sharing
- Cloudflare Quick Tunnel integration
- Time-limited sharing sessions
- Session start and stop controls

## ⚠️ Current Limitations

- Windows is currently the supported desktop platform.
- Uses Cloudflare Quick Tunnels, which generate temporary URLs.
- One application endpoint is supported per sharing session.
- No production-grade account system or centralized session-management backend yet.
- Quick Tunnels are intended for development and testing, not guaranteed production uptime.

## 🛣️ Roadmap

- [ ] Persistent tunnel URLs and custom domains
- [ ] Multi-service routing
- [ ] User accounts and centralized session management
- [ ] Session analytics and monitoring
- [ ] Cross-platform desktop support

## 🤝 Contributing

Contributions, suggestions, and bug reports are welcome.

If you have an idea to improve easeDemo, feel free to open an issue or submit a pull request.

---

<div align="center">

### easeDemo

**Share local. Anywhere.**

Built to make sharing local development environments simpler.

[GitHub Repository](https://github.com/BattuNarayana/easeDemo)

</div>