<div align="center">

<a href="https://github.com/rndmdev/warden/releases/latest">
  <img src="docs/assets/banner.svg" alt="Warden — DayZ Server Manager" width="100%" />
</a>

<br />

[![Latest Release](https://img.shields.io/github/v/release/rndmdev/warden?style=flat-square&color=5b95ff&label=release)](https://github.com/rndmdev/warden/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/rndmdev/warden/total?style=flat-square&color=4ade80&label=downloads)](https://github.com/rndmdev/warden/releases)
[![.NET 8](https://img.shields.io/badge/.NET-8.0-512BD4?style=flat-square&logo=dotnet&logoColor=white)](https://dotnet.microsoft.com/)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux-38bdf8?style=flat-square)](https://github.com/rndmdev/warden/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-86efac?style=flat-square)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.gg/VYKxFh5Z5v)

<p>
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#themes">Themes</a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;·&nbsp;
  <a href="#build-from-source">Build</a> &nbsp;·&nbsp;
  <a href="#security--verification">Security</a> &nbsp;·&nbsp;
  <a href="#license">License</a>
</p>

</div>

---

**Warden** is a lightweight, self-contained **DayZ Server Manager** delivered as a single executable with zero installation and no Node.js/Electron overhead. Everything runs locally in your browser (`127.0.0.1`) with a native Windows system tray icon — bilingual in **English** and **Ukrainian**.

<div align="center">
  <img src="docs/assets/preview-panel.svg" alt="Warden Web Panel Preview (Glass theme)" width="100%" />
</div>

> **Status:** active development (`0.x`). Backups and non-destructive XML/JSON editors are built in, and releases include SHA-256 verification and one-click self-update from `v0.24.0+`.

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🧭 Setup Wizard</h3>
      <ul>
        <li><strong>New server from scratch:</strong> downloads SteamCMD, prompts Steam login in a native window (Warden never sees your password), installs DayZ Server, sets up map, slots, passwords and Workshop mods.</li>
        <li><strong>Existing server:</strong> point to a folder and Warden auto-detects the executable, configs, launch flags and mods via <code>meta.cpp</code>.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ Supervisor &amp; Restarts</h3>
      <ul>
        <li>Start, stop, restart, kill and automatic crash recovery.</li>
        <li>Scheduled restarts with configurable BattlEye in-game warnings and pre-restart kick.</li>
        <li>Live CPU, RAM, players and disk telemetry charts (1h / 6h / 24h) plus activity feed.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>💬 Live Console, Chat &amp; Players</h3>
      <ul>
        <li>Real-time server console output (<code>server_console.log</code>) with filtering and window hide/minimize controls.</li>
        <li>Live BattlEye RCon game chat alongside an online players panel with ping, lobby state and <strong>private admin messages</strong>.</li>
        <li>Online roster, session history, notes, kick, ban (GUID/Steam64/IP) and <code>whitelist.txt</code> management.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🧬 Lossless XML / JSON Editors</h3>
      <ul>
        <li><strong>Loot</strong> (<code>db/types.xml</code>), <strong>Events</strong> (<code>db/events.xml</code>) and <strong>Item contents</strong> (<code>cfgspawnabletypes.xml</code>, <code>cfgrandompresets.xml</code>) with bulk edits, validation and vanilla 3-way merge.</li>
        <li><strong>Gameplay</strong> tab with sub-tabs for <code>cfggameplay.json</code> and <code>db/globals.xml</code> (<code>TimeLogin</code>, <code>TimeLogout</code>, limits, cleanup, respawn).</li>
        <li>Rewrites only changed values — comments, indentation and untouched blocks stay byte-for-byte identical, with per-file restore history.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🧩 Mods, Workshop &amp; Modder Tools</h3>
      <ul>
        <li>Steam Workshop search, install, enable/disable, load-order sorting and update checks.</li>
        <li>DayZ Tools workflow: <code>P:</code> work drive mounting, game data extraction, key generation, PBO building &amp; signing via AddonBuilder, <code>config.cpp</code> checks, Workbench launcher and <code>DayZDiag_x64</code> debugging.</li>
        <li>Workshop upload via SteamCMD with safety checks against leaking <code>.biprivatekey</code> files.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🛡️ Backups, Logs &amp; Self-Update</h3>
      <ul>
        <li>Manual and scheduled ZIP backups of mission persistence, profiles and server config with pre-restore safety snapshots.</li>
        <li>Log viewer for script, console, RPT, ADM, crash dumps, debug and client logs with targeted cleanup for server and client logs.</li>
        <li><strong>GitHub Self-Update:</strong> checks releases, verifies <code>Warden.exe.sha256</code> and PE header, swaps binaries with rollback and restarts the panel <em>without stopping DayZServer</em>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🔍 Item Tooltips &amp; Previews</h3>
      <ul>
        <li>Hover any classname in loot, events or spawnable editors to view in-game display name, description, weight, slot size, ammo and preview image from <code>dayz.wiki.gg</code>.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🔌 Integrations &amp; Expansion AI</h3>
      <ul>
        <li>Auto-detected <strong>Expansion AI</strong> editor (<code>AISettings</code>, patrols, locations, loadouts) with a quick safety preset and bulk editing.</li>
        <li>Optional modular plugin JSON editor tab with backup history and live bridge command support.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Themes

Switch instantly between **8 built-in themes** — dark, frosted glass, and light — from the header palette menu.

<div align="center">
  <img src="docs/assets/themes-strip.svg" alt="8 built-in themes: Ocean, Ember, Glass, Midnight, Olive Drab, Graphite, Ocean Light, Sand" width="100%" />
</div>

---

## Quick Start

1. Download **`Warden.exe`** from the [Releases](https://github.com/rndmdev/warden/releases/latest) page (Windows 10/11 x64 — no .NET runtime installation required).
2. Place `Warden.exe` in its own folder and run it.
3. The panel opens at **`http://localhost:8070/`** and launches the setup wizard on first start.
4. Future releases (`v0.24.1+`) can be installed in one click from **Updates** or the **Needs attention** card.

All manager data is stored locally in `data\` next to `Warden.exe` (override with `--data <dir>` or `WARDEN_DATA`).

### Command-line options

| Option | Description |
| --- | --- |
| `--port N` | Local HTTP port for the web panel (default: `8070`) |
| `--data DIR` | Custom data directory |
| `--no-browser` | Do not automatically open the panel window |
| `--no-tray` | Run without the Windows system tray icon |

---

## Build from Source

Requires the **.NET 8 SDK**. No Node.js, npm, or bundler is required — the frontend is pure vanilla HTML/CSS/JS embedded into the binary.

```bash
# Run tests (no DayZ server or SteamCMD required)
dotnet test tests/Warden.Tests -c Release --filter "FullyQualifiedName!~RconTests"

# Publish single-file Windows executable
dotnet publish src/Warden -c Release -f net8.0-windows -r win-x64 --self-contained \
  -p:PublishSingleFile=true \
  -p:IncludeNativeLibrariesForSelfExtract=true \
  -p:EnableCompressionInSingleFile=true \
  -p:DebugType=none \
  -o out

# Publish Linux binary
dotnet publish src/Warden -c Release -f net8.0 -r linux-x64 --self-contained \
  -p:PublishSingleFile=true -o out-linux
```

### Repository Layout

| Path | Responsibility |
| --- | --- |
| `src/Warden.Core` | Server config & supervisor, BattlEye RCon, SteamCMD/Workshop, backups, logs, stats, lossless XML/JSON editors, PBO/`config.bin` reader, self-updater, modding tools |
| `src/Warden` | Local ASP.NET Core SlimBuilder host (`127.0.0.1` + DNS rebinding guard + session token), Windows tray icon, embedded `wwwroot/` frontend |
| `tests/Warden.Tests` | xUnit test suite with fake BattlEye RCon, SteamCMD, HTTP handlers and isolated temp environments |
| `.github/workflows/release.yml` | Automated Linux-hosted tests, Windows single-file publish, optional SignPath code signing and GitHub Release publishing |

---

## Security & Verification

- **Build Provenance:** Official `Warden.exe` releases are built exclusively from this public source repository on GitHub-hosted runners via [`.github/workflows/release.yml`](.github/workflows/release.yml).
- **SHA-256 Verification:** Every release publishes `Warden.exe.sha256` alongside `Warden.exe`. Warden verifies the PE header and SHA-256 checksum automatically during self-update; you can also verify manually on Windows:
  ```powershell
  Get-FileHash Warden.exe -Algorithm SHA256
  ```
- **Windows SmartScreen:** `Warden.exe` is not yet Authenticode-signed, so Windows SmartScreen may show an *"Unknown publisher"* warning on the first manual browser download. After verifying the SHA-256 hash, click **More info → Run anyway**. In-app self-updates (`v0.24.0+`) download directly without the browser Mark-of-the-Web tag. Community-backed code signing (such as SignPath Foundation) is planned once the project reaches the required public visibility.

### Privacy Policy

Warden runs strictly locally on `127.0.0.1` and **does not collect or transmit any telemetry, analytics, or personal data**. Network requests are made only to:
- **GitHub Releases** (`api.github.com` / `github.com`) — to check for and download signed Warden updates.
- **Steam / Steam Workshop** (`steamcommunity.com` / SteamCMD) — when searching, checking, installing or uploading mods and server updates.
- **`dayz.wiki.gg`** — optionally when fetching item preview images for editor tooltips.

---

## Roadmap

- Automatic discovery and `<ce folder>` integration of mod `types` / `events` / `cfgspawnabletypes` XML files (plus missing `config.bin` classes and duplicate highlighting).
- Multi-server management and authenticated remote access.
- `mapgroupproto.xml` merging for modded buildings and third-party mission imports.

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 [rndmdev](https://github.com/rndmdev).
