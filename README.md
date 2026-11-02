# Warden — DayZ Server Manager

Warden installs, runs and looks after a DayZ server: start/stop/restart, crash recovery, scheduled restarts with in-game warnings, Steam Workshop mods, backups, logs and statistics — from one panel in the browser and a tray icon.

> Status: early development (0.x). Expect changes.

## Download

Get `Warden.exe` from the [Releases](https://github.com/rndmdev/warden/releases) page (Windows 10/11 x64, no install needed).
A release is built automatically when the version in `Directory.Build.props` changes on `main` (`.github/workflows/release.yml`); its notes come from `docs/releases/v<version>.md`.

## Features

- **Setup wizard:**
  - **New server from scratch:** Warden downloads SteamCMD and you log in to Steam in the SteamCMD window (Warden never sees the password).
    - Then it installs the server with progress, sets up map, name, slots and passwords, adds Workshop mods and runs a health check.
  - **Existing server:** pick the folder and Warden finds the exe and the cfg files.
    - Mods are detected with their Workshop ids from `meta.cpp`.
    - Launch options come from `start.bat` (`-mod`, `-serverMod`, `-config`, `-port`, `-profiles`).
- **Loot editor:** `db/types.xml` and the mod types files from `cfgeconomycore.xml`.
  - Filter by category (weapons split into guns, ammo, magazines, optics and attachments), usage, tier, tag and state.
  - Single item: every field with explanations.
  - Bulk edit: set, scale or add numbers, add or remove usage/tier/tag, set category or flags, delete.
  - Checks values against `cfglimitsdefinition.xml` and catches mistakes (min > nominal, nowhere to spawn).
  - Saving rewrites only the changed items, so comments and formatting stay.
  - Every save is kept in the history and can be restored; edits made outside the editor are detected.
  - **Own mission:** the vanilla `dayzOffline.*` folder is overwritten by server updates.
    - One click copies it with the world to `<name>.<map>` and switches the server to it; the wizard does this for new servers.
    - Later vanilla updates (new items, Bohemia changes) are offered as a three-way merge: new, safe updates, conflicts.
- **Events editor:** `db/events.xml` and the mod events files: vehicles, animals, infected, heli crashes and other spawns.
  - Groups by event type, filters by state and spawn position, spawn point counts from `cfgeventspawns.xml`.
  - Every field with explanations, flags, secondary event and the list of spawned classes (min/max, loot min/max).
  - Bulk on/off and number changes; warnings for min > max, missing spawn points or secondary events.
  - Same careful saving and history as the loot editor.
- **Item contents editor:** `cfgspawnabletypes.xml`, `cfgrandompresets.xml` and the mod files of these types.
  - Per item: damage range, hoarder flag, attachment and cargo groups with chances, presets; groups can be reordered.
  - Presets tab: edit a preset and see which items use it.
  - Bulk: set or remove damage, add or remove a preset.
  - Warnings for duplicates, missing presets, empty groups and unknown class names.
  - Saving rewrites only the changed nodes; comments and formatting stay. Files the game accepts but strict XML does not (e.g. `--` in comments) are handled too.
- **Item tooltips:** hover an item name in loot or item contents to see the in-game name, description, weight, inventory size, ammo and magazines.
  - Read from the server's own game files (PBO `config.bin` and `stringtable.csv`) and the enabled mods, once, then cached.
  - Pictures from [dayz.wiki.gg](https://dayz.wiki.gg) (content under CC BY-NC-SA 4.0): the picture named after the class, else the item page's picture; downloaded once, kept locally, can be turned off in Settings. No picture when the wiki has none. Own pictures in `data\item-images\ClassName.png` win.
- **Vanilla updates for events, item contents and presets:** the same three-way merge as for the loot (new / safe updates / conflicts), with a side-by-side view of what changed; on the pages and on the Updates page.
- **Gameplay editor:** `cfggameplay.json` of the mission, by sections, with explanations and search.
  - Stamina, shock, movement, base building checks, temperatures by month, wet clothes weight, map, hit indicator, vehicles; unknown (newer) keys are shown too.
  - Shows whether the server reads the file (`enableCfgGameplayFile`) and turns it on or off in the server cfg.
  - Checks that the object spawner and restricted area files exist; saving changes only the edited values.
- **Server control:** start, restart, stop and kill, plus normal/dev mode.
  - Warden watches the server and restarts it after a crash.
  - It gives up when the server keeps crashing right after start.
  - Closing Warden leaves the server running; the next start picks it up again.
- **Scheduled restarts:** fixed times and/or every N hours.
  - In-game warnings (e.g. 10/5/3 min) through BattlEye RCon.
  - The server is locked and players are kicked shortly before the restart (anti-dupe).
- **Settings:** server settings are kept by Warden and the server cfg is generated from them.
  - Previous versions of the cfg are kept.
  - Tooltips explain each setting.
  - Reset to defaults keeps the name, passwords and shard id.
- **Mods:**
  - Steam Workshop search by name, id or link.
  - Add, remove, enable/disable and load order.
  - SteamCMD download and sync to the server, with keys copied.
  - Periodic update check with a notice.
- **SteamCMD jobs:** a live log window with progress; the Steam Guard code is entered right there.
- **Backups:** mission and persistence, admin tools profile and settings.
  - Taken on start and on a timer; old ones are rotated.
  - Restore selected parts.
- **Dashboard:** state with uptime, online count, next restart and the address for players (copy button); "needs attention" list (mod and DayZ updates, crashes, vanilla changes, unbuilt mods, low disk) with one action each; CPU / RAM / players / disk and backups; "what happened" feed; the server console.
  - **Game chat:** live from BattlEye RCon (chat, admin messages, joins, leaves, kicks), kept per day, with a box for admin messages to everyone.
  - Works on phones: the side panel becomes a drawer with a tab bar at the bottom.
- **Server console on the dashboard:** the DayZ console window text (saved by the generated cfg with `logFile`) with highlighting, merged with Warden's events; filters for server / Warden / errors.
  - The DayZ console window itself is minimized or hidden after start (setting), and can be shown from the dashboard.
- **Players:** who is online (BattlEye RCon: ping, IP, GUID, lobby), with message / kick / ban per player and a message to everyone.
  - Player log: every player Warden has seen, names they used, sessions and play time, notes; Steam64 and DayZ id are picked up from the server logs.
  - Bans: BattlEye bans by GUID, Steam64 (turned into the GUID) or IP, for a time or permanently. Live through RCon while the server runs, `battleye/bans.txt` while it is stopped.
  - Whitelist: `whitelist.txt` by Steam64 and the `enableWhitelist` switch.
- **Logs:** console, script, RPT, ADM, crash, admin tools and Warden logs; tail, search and cleanup.
- **Statistics:** CPU, RAM and player history (24 h), online players, today's events.
- **Modder tools:**
  - Getting ready: a step list that finds what is installed (Steam, DayZ, DayZ Tools, work drive, game data, keys, Steam account) and says what to press next.
  - Work drive P: through DayZ Tools' WorkDrive (no admin rights, settings shared with DayZ Tools, mounted again after a reboot) and unpacking the vanilla game data onto it, with a notice when the game was updated.
  - A new mod from a template (config.cpp + script modules), adding mods found on P:, links on P: for mods kept elsewhere.
  - Signing keys, PBO build with AddonBuilder, file-patching links, client launch.
  - config.cpp checks before every build (CfgPatches, requiredAddons, script module folders, $PBOPREFIX$, PBO name clashes).
  - Full cycle: build → restart the server → start the client once the mission is loaded.
  - Workbench with the project mods (-mod), script debugging with DayZDiag_x64 (server + client, no BattlEye, file patching, its own storage_99 world).
  - Debug server and game client logs on the Logs page.
  - Steam Workshop publishing with SteamCMD: title, description, preview, visibility, change note; checks that the mod is built and signed and that no private key gets uploaded.
- **Other:** health check, Ukrainian/English UI, 8 themes, grouped side panel that collapses to icons.

## Roadmap

1. Mod items in the mission (the Bohemia way: mod XML files kept apart from vanilla and registered with `<ce folder>` in `cfgeconomycore.xml`):
   - When a mod is added, find its `types` / `events` / `cfgspawnabletypes` XML files, copy them to `<mission>\custom\<mod>\` and register them; vanilla `types.xml` is not touched. Removing a mod offers to turn its block off (files are kept).
   - Items without loot entries: classes from the mod's `config.bin` that no types file has (they would never spawn), with a button that creates entries to tune in the loot editor.
   - Duplicates: the same class in vanilla and a mod file (or two mods) marked in the table, with which entry is in effect.
   - Turn off a vanilla item a mod replaces (`nominal=0`) in a separate override file, not by editing vanilla.
   - Loot filter by source with names instead of paths: Vanilla, All mods, each mod by its Workshop name; a source label next to each item; a "no entries" state.
   - Later: merging `mapgroupproto.xml` for mod buildings, a mission from a folder or zip for third-party maps.
2. "Support the developer" in the side panel: Ko-fi and Donatello with links and QR codes (handy from a PC and a phone).
3. Several servers in one Warden, remote access from a browser or phone: logins and roles for several admins, an action log, HTTPS or a tunnel.
4. Self-update.
5. Code signing for `Warden.exe` (no SmartScreen warning) when the code is opened.

## Run

Windows: download `Warden.exe` from [Releases](https://github.com/rndmdev/warden/releases) (self-contained, no .NET install needed) and run it. The panel opens at `http://localhost:8070/`. The first start opens the setup wizard.

Data lives in `data\` next to the exe (or `--data <dir>` / `WARDEN_DATA`).

Command-line options:

| Option | Meaning |
| --- | --- |
| `--port N` | Panel port |
| `--data DIR` | Data folder |
| `--no-browser` | Do not open the panel window |
| `--no-tray` | No tray icon |

## Build

```
dotnet test
dotnet publish src/Warden -c Release -f net8.0-windows -r win-x64 --self-contained -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o artifacts/win-x64
```

Linux: `dotnet publish src/Warden -c Release -f net8.0 -r linux-x64 --self-contained -p:PublishSingleFile=true`.

## Layout

- `src/Warden.Core`: config, cfg generator, supervisor, RCon, Steam/Workshop, mods, backups, logs, stats, jobs, setup, dev tools.
- `src/Warden`: local web host (API + embedded panel) and Windows tray.
- `tests/Warden.Tests`: xUnit tests (fake server, fake BattlEye RCon, fake SteamCMD).
