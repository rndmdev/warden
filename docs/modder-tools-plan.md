# Modder tools — plan (next update)

What DayZ Tools gives us (checked on a real install, DayZ Tools build 1.2.142):

- **Work drive (P:)** — `Bin\WorkDrive\WorkDrive.exe /y /Silent /nowarnings /mount P: "<folder>"`.
  No admin rights needed. The folder and the letter live in `DayZ Tools\settings.ini`:
  `[ProjectDrive] path=... Letter=P`, `[Tools] Mount=1`.
- **Game data on P:** — `WorkDrive.exe /ExtractGameData` unpacks every vanilla PBO (dta + maps) to the
  work drive folder and converts configs (UnRaP). The first run is the long one (~25 min, full data);
  later runs skip PBOs that are up to date. So Warden calls it instead of its own extractor.
- **Workbench** — `Bin\Workbench\WorkbenchApp.exe` with `dayz.gproj` next to it ("Game Root" = `./`).
  Needs the Steam client running (otherwise: "Unable to locate a running instance of Steam").
  The DayZ client folder has its own `dayz.gproj` too.
- **Script debugging** — `DayZDiag_x64.exe` is in the DayZ client folder (server + client with `-server`).
- **Publisher** — `Bin\Publisher\Publisher.exe` is GUI only, no command line → Workshop upload goes
  through SteamCMD `workshop_build_item` (app 221100) with the account Warden already uses.
- Other useful bits: `CfgConvert\CfgConvert.exe -txt -dst <cpp> <bin>`, `PboUtils\BankRev.exe`,
  `DsUtils\DSCheckSignatures.exe`, `ImageToPAA\ImageToPAA.exe` (mod.cpp logos).

## Steps

1. **P: drive** — show state (mounted / folder / letter, read from settings.ini), mount / unmount,
   remount on Warden start if it was mounted; link project mods as `P:\<prefix>`;
   "Extract game data" button (WorkDrive /ExtractGameData as a job with a live log).
2. **Workshop** — per project: title, description, preview, visibility, change note; first upload
   creates the item and the id is saved; later "Update". Checks before upload: built + signed,
   .bikey present, no .biprivatekey in the folder, mod.cpp present. mod.cpp editor.
3. **Workbench** — "Open Workbench" with a generated .gproj (project mods + P:), Steam running check.
4. **Debugging** — DayZDiag server + client with the project mods, no BattlEye; Workbench attaches.
5. Extras: "Full cycle" (build → restart server → client), config.cpp checks
   (CfgPatches, requiredAddons, prefix clashes), script log viewer for client and server.
