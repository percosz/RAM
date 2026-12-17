# RAM

A  very very very fast, clean Windows account manager for Roblox, built for everyday Rogue
Lineage use: switch between many accounts, join a place or follow a friend
with one click, keep every session cookie in an encrypted vault, open your
own browser already signed in as any account, run several clients at once,
and keep the alts light on your PC.


this is vibe coded!!!!!!!!! if you dont like it then i recomend using ic3wolfs account manager. this project aims to add a lot of qol while being faithful to the original. this is pretty decent for 23s and just regular use, i didnt like the old account manager because its ugly

[![Download the latest release](https://img.shields.io/badge/Download%20latest%20release-2ea043?style=for-the-badge&logo=github&logoColor=white)](https://github.com/percosz/RAM/releases/latest)

[![Total downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fpercosz%2FRAM%2Fbadges%2Fdownloads-total.json)](https://github.com/percosz/RAM/releases)
[![Latest release downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fpercosz%2FRAM%2Fbadges%2Fdownloads-latest.json)](https://github.com/percosz/RAM/releases/latest)
[![Latest release](https://img.shields.io/github/v/release/percosz/RAM?label=Latest%20Release&color=e8743b)](https://github.com/percosz/RAM/releases/latest)
[![Build](https://github.com/percosz/RAM/actions/workflows/release.yml/badge.svg)](https://github.com/percosz/RAM/actions/workflows/release.yml)
[![Licence](https://img.shields.io/badge/licence-GPL--3.0-blue)](LICENSE)

Download counts are installer and portable-zip downloads only, refreshed
every few hours. The small update-check file every installed copy fetches is
left out. An installer downloaded by the auto-updater still counts.

![Accounts](docs/screenshot-accounts.png)

<table>
<tr>
<td width="50%"><img src="docs/screenshot-welcome.png" alt="First open"><br>First open: pick how cookies are kept</td>
<td width="50%"><img src="docs/screenshot-add.png" alt="Add an account"><br>Add: sign in, paste a cookie, paste a list, or import from Roblox Account Manager</td>
</tr>
<tr>
<td><img src="docs/screenshot-menu.png" alt="Right-click menu"><br>Right-click any account; Groups makes and fills groups</td>
<td><img src="docs/screenshot-settings-search.png" alt="Settings search"><br>Settings on one page, with search (Ctrl+F)</td>
</tr>
<tr>
<td><img src="docs/screenshot-diagnostics.png" alt="Diagnostics"><br>Diagnostics: how each client ended, and why</td>
<td><img src="docs/screenshot-tutorial.png" alt="Tutorial"><br>A short tour on first launch</td>
</tr>
</table>

## Download

Go to the [latest release](https://github.com/percosz/RAM/releases/latest):

| File | Use it when |
|---|---|
| `RAM_<version>_x64-setup.exe` | You want it installed and kept up to date automatically. |
| `RAM-<version>-x64-portable.zip` | You want a single `RAM.exe` in a folder of your choice. It does not update itself. |

Windows 10 1809 or later with the WebView2 runtime (already part of Windows
11 and current Windows 10). Windows SmartScreen may warn the first time
because the installer is not code-signed with a paid certificate; the
auto-updater verifies every update against RAM's own release signature.

## What it does

- **Accounts.** A searchable, groupable list with Roblox headshots, the
  username first and your alias and description underneath, and a small
  Valid/Invalid mark; Robux and Premium are in the details pane. Each row
  shows whether the account is in a game right now (green here, yellow on
  another device), online, or when it was last seen
  online, checked with Roblox every 45 seconds (adjustable); launching an account that is
  already playing asks first. The sidebar and details pane can be resized by
  dragging their dividers. Tick boxes on rows and group headers pick any set
  of accounts; the details pane edits alias, group and description, marks
  Main and favourites, and shows how the account was added (cookie only,
  browser sign-in, or login + password). Drag rows to reorder. One click on
  the eye button hides names, aliases, avatars, Robux and user IDs for
  screenshots and streams.
- **Add accounts your way.** Sign in with Roblox in your own browser, paste a
  cookie, or paste a list. Cookies in the list are added at once;
  `username:password` lines go into a queue: RAM opens Roblox's own sign-in
  page in your browser for one account at a time, types the login and
  presses Sign in, you solve any check, and RAM saves the session and moves
  on. Skip and Stop control the queue. Passwords can be kept in the vault
  (encrypted) and copied later.
- **Right-click menu.** For one account or the ticked selection: Join Server,
  Open Browser, Check sign-in, Copy (username, alias, user ID, profile link,
  cookie, password, `username:password`), Paste cookie, Set as Main,
  Favorite, Full quality, Groups (new group, move, no group), Sort, Remove.
- **Launch.** Type a **Place ID** (Rogue Lineage is pre-filled; the bar shows
  the place's name), tick accounts, press **Join Server**. The **#** button
  next to it adds a **Job ID** for one exact server. Or type a **username**, **user ID** or profile link and
  **Follow** them into their game (Tab completes one of your own accounts). Follow first asks Roblox whether
  they are in a game your accounts may join, and launches nothing when they
  are offline or their joins are off.
  Several accounts launch back to back, spaced only by a delay you set:
  nothing waits for the client before it to finish loading. Launching
  uses a one-time Roblox authentication ticket from the stored cookie, through
  whatever handles `roblox-player:` links on your PC (Roblox itself, or
  Bloxstrap, Froststrap, Fishstrap, Voidstrap).
- **Open Browser.** Opens roblox.com in your own browser (Brave, Chrome,
  Edge, Vivaldi) already signed in as that account, each account in its own
  browser profile. RAM follows the Windows default browser, or you pin one
  in Settings. With no cookie stored yet it shows the sign-in page: sign in
  there and RAM saves the session by itself, as it does when Roblox renews
  the cookie. The profile's cookies are wiped when the window closes; the
  vault stays the only store.
- **Login check.** The RoALT method: `users.roblox.com/v1/users/authenticated`
  with the cookie. 401 means invalid; a "bound session" or verification
  challenge is reported as such; rate limits and network errors never change
  what you last knew. Rotated cookies are saved automatically. A scheduled
  check (every 1 to 12 hours) can tell you which accounts need signing in
  again.
- **Vault.** The first time RAM opens it asks how your cookies are kept,
  before anything else: locked to this PC with Windows Hello, your Windows
  account (DPAPI), a master password (Argon2id + AES‑256‑GCM, auto-lock and a
  one-time recovery code), or, with a clear warning, no protection at all.
  An unprotected vault can be protected later without losing anything.
  Backing up and exporting cookies ask for Windows Hello or the master
  password; copying one asks too if you turn that on (Settings → Security,
  off by default).
- **Multi-instance.** On by default: RAM holds Roblox's single-instance lock
  so more than one client can run. It owns a named Windows object only; it
  does not modify or inject into the client.
- **Performance for alts.** An FPS cap, lowest graphics and lighter rendering
  (MSAA, texture quality, rendering mode, gray sky, no grass, lowest render
  quality, paused lighting) plus your own FastFlags, written just before each
  batch of alt clients starts and put back once the last one has read them. Per-account FPS cap
  and *Full quality*; the **Main** account is never touched. Presets: Roblox
  defaults (the starting point: nothing is written and every running-client
  option is off), Balanced (30 FPS), Max
  alts (5 FPS, lowest) and **23S**, which adds volume 0 and the running-client limits for
  a lot of alts at once. Volume 0 is an option.
- **Running clients.** Minimize on launch, tiny windows, mute, a background
  CPU limit, efficiency mode and memory trim for alt clients, all off until
  you turn them on and never applied to Main or Full quality accounts. A
  bandwidth limit is also there; it is a Windows network policy, so it asks
  for administrator approval and applies to every Roblox client on the PC.
- **Auto-rejoin.** Optional: when an alt is disconnected or crashes, RAM
  launches it again the way it last joined (same server, same place, or the
  user it followed), falling back to the place if that does not work, with
  spaced and capped attempts. Never a client you closed yourself, never Main.
- **Saved places.** A bookmark button next to the Place ID keeps your places
  one click away.
- **Notifications.** A Windows notification when a client is disconnected,
  crashes, is replaced by another sign-in or has its sign-in refused; never
  for a client you closed yourself. Several at once make one notification.
- **Minimize all / Restore all.** In the status bar: every open Roblox
  client in one click, without taking focus from the window you are in.
- **Stays responsive.** RAM runs above normal priority, keeps its own memory
  from being paged out and never does work on its window's thread, so the
  window still answers with dozens of clients open. Minimized, it stops
  drawing.
- **Streamer mode.** One switch keeps RAM's window out of recordings,
  streams and screenshots altogether (OBS, Discord, the Windows tools):
  viewers see what is behind it, you see it as usual. Names in RAM's
  notifications are masked while it is on. NVIDIA Instant Replay turns
  itself off while it is on if it records the desktop (it treats a window
  hidden from capture like protected video); use **Hide names** instead,
  which masks names in RAM and its notifications and leaves recorders alone.
- **Small in memory.** RAM's window is drawn by the processor, not the
  graphics card, and whenever RAM is not the window in front the memory of
  its browser engine is handed back to Windows, and in front too once the
  keyboard and mouse have been still for a few seconds: about 6 to 17 MB
  while idle, 45 to 60 MB while you are scrolling and switching tabs
  (release build, 12 accounts). Not while accounts are launching, nor for
  a minute and a half after, so RAM stays quick while new clients fill the
  PC's memory.
- **Diagnostics.** A crash history that says how each client ended
  (disconnected, crashed, replaced, sign-in refused) with the reason from its
  log, CSV export and a link to the log. A client you close yourself is not
  recorded, including one ended with End task, and neither is a client that
  does not belong to an account in RAM. RAM's own log has level filters and
  a redacted "Copy diagnostics".
- **Import / export.** RAM searches your PC for Roblox Account Manager's
  `AccountData.json` and its backups (`.backup`, `.bak`, `.old`), unlocks the
  file if it has a password, shows a preview, and moves its cookies and saved
  passwords into the vault; export back out with or without cookies.
- **Backup and restore.** One file with your accounts, settings, cookies and
  saved passwords, encrypted with a password you choose and restorable on
  any PC.
- **Themes, fonts and rows.** Forty-two themes, any font installed on your
  PC and a text size setting. Palettes: Dark (near-black, the default),
  System, Light, High contrast, Catppuccin (Mocha, Macchiato, Frappé,
  Latte), Nord, Dracula, Gruvbox, Rosé Pine, Tokyo Night, One Dark, Solarized
  (dark and light), Monokai, Everforest, Sakura, Paper, Forest, Indigo and a
  muted Lineage palette. Looks that restyle the whole app: Windows XP,
  Windows Vista (Aero glass), Classic (95), Frutiger Aero, Aurora, Ocean,
  Sunset, Synthwave, Neon, Pastel and Terminal. Animated ones that move
  behind the window: Starfield, Snowfall, Fireflies, Rain, Code rain,
  Bubbles, Petals and Embers (they move only while RAM is in front). An
  optional **window backdrop** lets the desktop show through: Clear (no
  blur, works everywhere), or Windows' Mica and Acrylic materials, with a
  slider for how see-through it is. Plus an accent colour, corner radius, and four row
  sizes from Compact (one line) to Large.
- **Tutorial.** A one-minute tour on first launch points at each part of the
  app in turn; skip it at any step and repeat it from Settings → About.
- **Updates.** RAM checks GitHub Releases when it starts and every 6 hours.
  A new version is announced in a dialog with its release notes and two
  choices, **Update now** or **Later**; Later keeps the offer in the sidebar.
  Nothing installs without your click, and the installer must carry RAM's
  release signature. The first start after an update shows what is new in
  every version since the one you had.

<details>
<summary>More screenshots: themes and Settings</summary>

![Windows XP theme](docs/screenshot-theme-xp.png)

![Windows Vista theme](docs/screenshot-theme-vista.png)

![Aurora theme](docs/screenshot-theme-aurora.png)

![Frutiger Aero theme](docs/screenshot-theme-frutiger.png)

![Neon theme](docs/screenshot-theme-neon.png)

![Paper theme](docs/screenshot-theme-paper.png)

![Terminal theme](docs/screenshot-theme-terminal.png)

![Settings](docs/screenshot-settings.png)

</details>

## Getting started

1. Install RAM (or unzip the portable build) and run it. The tutorial shows
   you around the first time; skip it if you like.
2. Choose how your cookies are kept, when RAM asks: locked to this PC with
   Windows Hello (or, without Hello, your Windows account or a master
   password).
3. **Add** an account: **Sign in with Roblox** (your browser opens, RAM saves
   the session), paste a cookie, or paste a list of cookies or
   `username:password` lines. Or **Add → From Roblox Account Manager** (see
   the [FAQ](#faq)).
4. Mark your own account as **Main** (details pane or right-click), then pick
   a preset in **Settings → Performance** if you want light alts.
5. Tick accounts, keep the Place ID (Rogue Lineage) or type another, press
   **Join Server**.

## Keyboard and mouse

| Keys | Action |
|---|---|
| Tick box | Add or remove one account from the selection |
| Right-click | Actions for that account or the selection: join, open browser, copy (cookie, password and more), paste cookie, groups, Main, remove |
| Drag a row | Reorder accounts; drop into another group to move it there |
| Click / Ctrl+click / Shift+click | Select / toggle / range-select accounts |
| Ctrl+A | Select all (Main excluded) |
| Enter | Join Server with the selected accounts |
| Double-click | Join Server with that account |
| Delete | Remove the selected accounts |
| Esc | Close a dialog |
| ← / → , Enter, Esc | In the tutorial: back / next, next, skip |

## Privacy and security

- RAM talks only to Roblox (login check, tickets, headshots, place names)
  and, for update checks, to GitHub. There is no telemetry.
- Everything stays in `%LOCALAPPDATA%\RAM`: `store.json` (accounts, settings,
  crash history), `vault.bin` (encrypted cookies and saved passwords),
  `browser-profiles\` and `RAM.log`. Cookies and passwords never reach the
  log or the plain data file.
- A stored session cookie is as powerful as a password. The vault is locked
  to this PC with Windows Hello: its key never leaves the PC's security chip,
  a copy of `vault.bin` is useless elsewhere, and opening it, exporting or
  backing up need your PIN, face or fingerprint (copying a cookie too, if you
  turn that on).
  Other programs cannot read RAM's memory while it runs. Malware with
  administrator rights can still get around this, and a Windows reinstall or
  a cleared TPM makes the vault unopenable, so keep a password backup. On a
  PC without Windows Hello the vault uses Windows data protection or a master
  password instead. Passwords are only ever typed into
  Roblox's own sign-in page in your browser; turn "Save passwords" off and
  they are forgotten as soon as the form is filled. Use the master-password
  vault on shared machines and keep the recovery code offline. If you chose
  no protection, anything that can read RAM's folder can read every cookie:
  protect it in Settings → Security.
- Open Browser drives the browser through Chrome's DevTools protocol on a
  loopback port that only exists while that window is open; any program
  running as you could talk to that window during that time. Close it when
  you are done.
- Running several clients at once is not officially supported by Roblox. The
  performance settings use the same files Roblox and Bloxstrap use (Roblox's
  own settings XML and `ClientAppSettings.json`) and are restored after each
  launch.
- The limits for running clients only minimize, resize, mute or slow down
  client processes from the outside. The bandwidth limit is the one setting
  that changes Windows itself (a network policy named `RAM-Roblox`); remove
  it in Settings, or it goes away when the PC restarts.

## FAQ

**How do I bring over my accounts from Roblox Account Manager?**

1. Close Roblox Account Manager, so its file is not being written while
   RAM reads it.
2. In RAM, click **Add** → **From Roblox Account Manager** → **Find
   AccountData.json**. RAM finds `AccountData.json` on its own, including its backups
   (`.backup`, `.bak`, `.old`), in your Desktop, Downloads, Documents and user
   folder. If it is somewhere else, use **Choose folder…** or **Choose
   file…**: it is in the folder you run Roblox Account Manager from.
3. If you set a password in Roblox Account Manager, type it when asked. It is
   used once to read the file and is not kept.
4. Check the preview, leave **Also move the cookies into the vault** on, and
   press **Import**. Your aliases, descriptions, groups and saved places come
   along, the cookies (and any saved passwords) go into RAM's vault, and
   every account is checked right away.

The old file is only read, never changed, so Roblox Account Manager keeps
working as before. Importing again later only adds or updates what changed.

**Why is RAM flagged as a virus, or why does Windows SmartScreen warn about it?**
RAM is not signed with a paid code-signing certificate and is downloaded by
few people, so Windows and some antivirus programs have no reputation for it
yet and warn by default. Some also flag it on behaviour alone: an account
manager stores session cookies, opens browser profiles, holds Roblox's
single-instance lock and resizes, mutes or slows down other programs (the
game clients), which is also what some malware does. What you can check:

- The full source is in this repository, and every release is built from it
  by GitHub Actions ([the release workflow](.github/workflows/release.yml)),
  not on someone's PC. Each release page links the build that made it.
- Download it only from [Releases](https://github.com/percosz/RAM/releases).
  A copy from anywhere else may not be this program.
- You can upload the installer to [VirusTotal](https://www.virustotal.com)
  yourself. A few generic or "heuristic" hits are usual for unsigned tools;
  a named trojan family from many engines is not, so do not run that file.
- SmartScreen: **More info → Run anyway**. If your antivirus quarantines a
  copy you downloaded from Releases, restore it and add an exception for the
  RAM folder.

**Can my accounts get banned for using RAM?**
Roblox does not officially support running several clients at once. RAM
does not inject into or modify the Roblox client: it launches it the normal
way, with a one-time ticket, and changes only Roblox's own settings files.
Roblox has said its enforcement is aimed at modified clients, but nobody
outside Roblox can promise anything. Use it at your own risk.

**Can my cookies leave this PC?**
Not without you. The vault is locked to this PC with Windows Hello: its key
sits in the PC's security chip (TPM), so a copy of the file is useless on any
other computer, and opening it needs your PIN, face or fingerprint. Exporting
or making a backup asks for Windows Hello again, and so does copying a cookie
if you turn that on in Settings → Security. Malware
with administrator rights can get around anything a normal program does, and
if Windows is reinstalled or the TPM is cleared the vault cannot be opened
again, so keep a password backup (Settings → Data → Back up everything).

**Why does each Roblox client use so much memory?**
That is the game, not RAM. A Rogue Lineage client at the lowest settings
uses about 2.4 GB of RAM and reserves about 3.3 GB. With many alts, make the
Windows page file bigger so Windows does not start closing programs.

**My own Roblox is stuck at 5 FPS, low graphics or no sound.**
Before 1.0, an alt that closed could save its settings over yours. RAM now
puts your values back every time an alt closes. If they were already
overwritten, set them once in your own client; RAM keeps them from then on.

**How many accounts can I run?**
As many as your memory allows: roughly free RAM plus page file divided by
3.5 GB. The status bar's **Clients** menu lists every open client with its
game and memory, shows or minimizes any one of them, and minimizes, tiles or
closes them all at once.

**Does RAM need administrator rights?**
No. Only the optional bandwidth limit asks for administrator approval,
because it is a Windows network policy.

## Building

See [docs/BUILD.md](docs/BUILD.md). In short:

```powershell
.\scripts\package.ps1
```

Releases are built and signed by [the Release workflow](.github/workflows/release.yml)
when a version tag is pushed.

## Documentation

- [Changelog](CHANGELOG.md) · [Design decisions](docs/DECISIONS.md) · [Reference code study](docs/REFERENCE_CODE_STUDY.md)
- [Migration notes](docs/MIGRATION.md) · [Support matrix](docs/SUPPORT_MATRIX.md) · [Benchmarks](docs/BENCHMARKS.md)
- [Legacy source audit](docs/LEGACY_AUDIT.md) · [Research notes](docs/RESEARCH_NOTES.md)

## Credits and licence

RAM is a Rust rewrite of
[Roblox Account Manager](https://github.com/ic3w0lf22/Roblox-Account-Manager)
by ic3w0lf22, with a React front-end in a Tauri 2 shell. Its login check,
performance model and crash history follow [RoALT](https://github.com/inspectsoftware/RoALT),
its browser-profile idea follows [niccs' RAM v4](https://github.com/niccsprojects/Roblox-Account-Manager)
and [alyae](https://github.com/vysaely/alyae), and its layout takes cues from
both. See [NOTICE.md](NOTICE.md) for what was taken from where.

GPL-3.0-or-later. See [LICENSE](LICENSE). Roblox and Rogue Lineage are
trademarks of their owners; RAM is not affiliated with either and does not
modify the Roblox client.
