# Changelog

RAM follows [Keep a Changelog](https://keepachangelog.com/) and semantic
versions. The section for the running version is what "What's new" shows
after an update; the release body on GitHub is generated from it.

## 1.6.0 (2026-12-16)

### Added
- **Animated themes.** Eight themes that move: **Starfield** (twinkling stars and the odd shooting star), **Snowfall**, **Fireflies**, **Rain**, **Code rain**, **Bubbles**, **Petals** and **Embers**, in a new Animated group under Settings → Appearance → Theme. They move only while RAM is the window in front and stand still as soon as you click into Roblox or anything else, while RAM is minimized, and while clients are launching. While you look at RAM, moving costs about 14% of one CPU core (15 frames a second; 30 and smoother with **Draw RAM with the graphics card** on) and a few MB of memory. With Windows set to show fewer animations they stay still.

### Removed
- **Wait for memory before each launch.** It paused or stopped big batches (20+ accounts) on PCs where Windows still had room, so launches now just go one after another again.

### Fixed
- **"In game" now shows for every account, not just the first ones.** With many accounts, Roblox often tells RAM to slow down its online checks. Each check used to start over at the top of the list, so accounts further down could go without an answer and showed only a time. Checks now continue where the last one stopped, so every account gets its turn.
- **No false "offline" right after start.** The first check no longer runs before the vault is unlocked (Roblox answers "offline" for almost everyone when not signed in); it runs as soon as Windows Hello or the password has opened the vault.

## 1.5.0 (2026-12-16)

### Changed
- **A start for an empty list.** With no accounts yet, the list shows what to do: **Add an account** or **Import from Roblox Account Manager**.
- **Shorter setting descriptions.** Most are one line now; the details are in the README.
- **Clearer details.** The details say "Valid · checked 3h ago" and "last online 24d ago" instead of a bare "24d".
- **No sign-in reason text.** A signed-out account shows the red **Invalid** mark only; the reason Roblox gave is in the mark's tooltip, not under the name or in the details.
- **Job ID on demand.** The launch bar shows the Place ID; the **#** button next to it opens the Job ID box for one exact server (it stays while it holds an ID).

## 1.4.0 (2026-12-15)

### Changed
- **The vault comes first.** The first time RAM opens, it asks how your cookies are kept before anything else (the tour waits), so an import from Roblox Account Manager no longer lands with every account "unknown" because no vault was set up. Windows Hello is recommended where the PC has it; your Windows account and a master password are there too.
- **No protection, if you insist.** A fourth choice keeps cookies without protection, behind a clear warning and an "I understand" switch. Anything that can read RAM's folder can then read every cookie. Settings → Security → **Protect it…** protects it later (Windows Hello, Windows account or master password) without losing anything. Older RAM versions refuse such a vault as "newer" rather than misreading it.
- **Copying a cookie or password no longer asks for Windows Hello** by default. Settings → Security → **Ask for Windows Hello before copying** turns it back on. Backing up everything and exporting cookies still always ask.
- **Import from Roblox Account Manager moved into Add** (its own tab, **From Roblox Account Manager**), out of the ⋯ menu.
- **Groups** in the right-click menu (was "Move to group"), with **New group…** at the top.
- **Follow takes a user ID** or a profile link too, not only a username.
- **Dark is now the near-black theme** that was called Midnight, and it is the default for new installs. The old grey Dark is gone; Midnight users are moved to Dark.
- **Settings is one page.** Every section is on one scrolling page; the tabs in the sidebar jump to their section and follow along as you scroll.
- **Search in Settings.** A search box at the top (Ctrl+F) shows only the settings that match, hints included.
- **Multi-instance warning.** When multi-instance is on but another program holds Roblox's lock (Roblox already open, another account manager or a bootstrapper's own multi-instance), RAM says so as it starts, names the programs it finds running, and takes the lock by itself as soon as they close. Settings → Launching has a **Try again** button too.
- Streamer mode's description explains why NVIDIA Instant Replay turns itself off while it is on (with desktop capture, it treats a window hidden from capture like protected video) and suggests Hide names instead.

### Fixed
- RAM never sets up a new vault over a vault file that is there but could not be read (damaged, or made by a newer RAM); it says so in Settings → Security instead.
- **RAM slow to answer while many clients start.** RAM hands its browser engine's memory back to Windows when you are not using it. During a big launch the new clients took that memory, and getting it back from the page file made RAM's next clicks slow. It now keeps its memory while accounts are launching and for 90 seconds after; the rest of the time it is handed back as before.

## 1.3.0 (2026-12-06)

### Changed
- **Follow checks first.** Before anything launches, RAM asks Roblox (as each selected account) whether the user is in a game that account may join. If they are offline, on the website or in Studio, nothing launches and RAM says why, instead of Roblox opening only to say the user has left. Accounts the user's joins are off for (friends only, or no one) are skipped and named. In a batch, each account checks again right before its turn, and the rest are not started once the user has left. If Roblox does not answer, Follow launches as before.
- **Tab completes the username to follow** from your own accounts: after three letters, the rest of the name shows faintly, Tab (or →) fills it in, Esc hides it. Accounts in a game are suggested first; nothing is suggested while Hide names is on.
- A username that does not exist now says so, instead of "unexpected response".

## 1.2.0 (2026-12-06)

### Changed
- **Active clients in the Clients menu** (status bar). Every open Roblox client is listed by account, with the game it is in, how long it has been open and its memory, and a **Show** or **Minimize** button for that one client. The Clients button shows how many are open.
- **In game on this PC is green** in the account list (and its avatar dot); online on the website is now the accent colour, in game elsewhere stays yellow.
- **A small Valid / Invalid mark on every account** again, instead of a badge only on accounts that need signing in.
- **Robux left the account list**; it is in the account's details pane.

### Fixed
- **Clients tied to the wrong account.** When several accounts launched a few seconds apart, the first client could show as nobody and each later one as the account before it. RAM matched a client to a Roblox log by time, and a log is created a few seconds after its client starts. RAM now asks Windows which client's thread wrote each log, so a client only ever gets its own, and the user id in that log corrects a client tied to the wrong account.
- **Open Browser works again.** Since 1.0 the browser window stayed on a blank tab and RAM gave up after 15 seconds: the protection that keeps other programs out of RAM's memory also stopped RAM from setting up its own connection to the browser. RAM now talks to the browser without needing that. Blank windows left over from earlier tries can be closed.

## 1.1.0 (2026-12-05)

### Changed
- **Settings in tabs.** Settings is split into Appearance, Launching, Performance, Security, Data and About, listed in the sidebar under Settings while it is open, so each page is short. The tutorial is under About.
- **Accounts stay hidden while Windows Hello asks.** While a Windows Hello prompt from RAM is open (unlocking at start, the switch-over, copying a cookie, a backup or an export), the whole window is blurred and cannot be clicked, and it clears once you have entered your PIN or cancelled. At start it is blurred from the first frame, so the account list never shows before the vault is unlocked.
- **Ask for Windows Hello when RAM starts** (Settings → Security, on by default). Turned off, the vault stays locked at start and Windows Hello asks the first time something needs your cookies: a launch, a sign-in check or copying one. Until then, in-game status and Robux are not refreshed.

## 1.0.0 (2026-12-05)

### New
- **Your cookies stay on this PC.** The vault is now locked to this PC with Windows Hello: its key sits in the PC's security chip, so a copy of the vault is useless on any other computer and no password opens it. RAM asks for Windows Hello once when it starts; after that, launching any number of accounts never asks again. Your existing vault switches over on the first start (Windows Hello asks a few times, once only), or later from Settings → Security.
- **Leaving the PC only through you.** Copying a cookie or password, making a backup and exporting cookies always ask for Windows Hello first.
- **Other programs can no longer read RAM's memory** while it is open. Task Manager can still end it.
- **Launch counter and Stop all.** While accounts are launching, the launch bar shows **2/6**, **3/6**… with the account being started, and a **Stop all** button that cancels every launch that has not started its client yet (and any pending rejoin). Clients already starting are left alone.
- **Memory guard** (Settings → Launching, on by default): before starting each client RAM checks there is room for it (about 3.5 GB). If not, the batch pauses for up to a minute, then stops with a message, instead of filling the PC until Windows starts closing programs.
- **Close client** for an account (right-click, or the details pane while it is playing), and **Close all alts** for every client RAM launched except Main's. Clients closed this way are recorded as closed and never rejoined.
- **Tile alt windows**: arrange every alt client in a grid on the main screen, once from the status bar or each time an alt joins (Settings → Running clients).
- **Six new themes**: High contrast, Paper, Forest, Indigo, Neon and Pastel. Each works with the see-through window backdrop.
- **Font** (Settings → Appearance): any font that comes with Windows, each shown in its own face, or any font installed on your PC from a searchable list. Default keeps the theme's own font; Place IDs and code stay monospace.
- **Text size** (90 % to 125 %): makes text and controls larger or smaller together. Font and size change at once, with no restart.
- **FAQ** in the README: why antivirus programs and SmartScreen warn, bans, where cookies are kept, memory per client, and more.

### Changed
- **A calmer main screen.** Check all, Import, Hide names and Sort are in one **⋯** menu next to Add. Rows show a status badge only when an account needs attention. The details pane saves alias and description as you type and keeps group, Favorite, Full quality and the FPS cap under **More for this account**. The status bar has one **Clients** menu (Minimize all, Restore all, Tile alt windows, Close all alts) instead of buttons and a colour legend, and the vault button in the sidebar is gone (the vault is in Settings → Security).
- The tutorial and the README screenshots show the new layout.

### Good to know
- Software with administrator rights can still get around any of this, and reinstalling Windows, clearing the TPM or resetting your Windows Hello PIN makes a Hello-locked vault unopenable. **Make a password backup** (Settings → Data → Back up everything) and keep it somewhere safe.
- After the switch, do not go back to a version before 1.0: it cannot read the new vault and would offer to set up a new, empty one.

### Fixed
- **Your own Roblox settings ended up at the alt values** (5 FPS, lowest graphics, no sound). Roblox saves its whole settings file when a client closes, so every alt that closed after a launch wrote its values over yours. RAM now remembers your own values and puts them back each time a client closes, and before every launch. If yours were already overwritten, set them once in your own client.
- **Settings on a wide window.** Stretching the window added a third and fourth column that only the first row never filled, so the cards stayed narrow beside a large empty area, and the theme tiles spilled out of the Appearance card. Settings is now two columns that grow with the window up to a readable width and stay centred (one column when the window is narrow), the theme tiles wrap to as many per row as fit, labels get more room on wide cards, and the hint under **Send a test notification** sits below the button so it no longer squeezes into a thin column.

## 0.7.2 (2026-11-26)

### Changed
- **Less memory while RAM is the window in front.** The memory of RAM's browser engine was only handed back to Windows while RAM was behind another window. It now also happens in front, whenever the keyboard and mouse have been still for 5 seconds (at most every 30 seconds), so never in the middle of scrolling or typing. Measured on the release build with 12 accounts: about 6-17 MB while RAM sits in front untouched (was about 78 MB), rising to 45-60 MB while you scroll and switch tabs, and back down once you stop. Scrolling straight after a hand-back stayed at the display's full rate with no long frame.
- **Roblox defaults (off)** now turns off everything on the Performance card: besides the graphics settings, every running-client option (minimize on launch, tiny windows, mute, CPU limit, efficiency mode, memory trim) is switched off, and a bandwidth limit is removed (Windows asks for approval for that one). With graphics off but a running-client option still on, the selector shows **Your own mix**.

## 0.7.1 (2026-11-26)

### New
- **Streamer mode** (Settings → Appearance): RAM's window does not appear at all in recordings, streams and screenshots: OBS, Discord screen share, the Windows tools. Viewers see whatever is behind it; you see it as usual. It switches at once, the status bar shows **Hidden from capture** while it is on, and names in RAM's notifications are masked too. Needs Windows 10 version 2004 or newer. A capture card or a camera pointed at the screen still sees the window, and Roblox's own windows are not hidden.

### Changed
- **RAM uses much less memory.** Measured on the release build with 12 accounts, as Task Manager's Memory column shows it (RAM plus its built-in browser engine):
  - **In front:** about 78 MB, down from about 105 MB. RAM's window is now drawn by the processor, so the engine's graphics process shrinks from about 40 MB to 9-17 MB and the graphics card is left to Roblox. Scrolling stayed smooth in testing; it costs more processor time only while something is moving. **Draw RAM with the graphics card** (Settings → Appearance) turns it back on.
  - **Behind another window:** about 25 MB a few seconds after you switch away and 10-15 MB after a minute, down from about 105 MB. Once RAM has not been the window in front for 6 seconds, the engine's memory is handed back to Windows, and again every 30 seconds; what the page still uses comes straight back, the rest stays free for the game clients.
  - **Minimized:** 10-20 MB, down from about 30-40 MB.
  RAM.exe itself (about 5 MB here) is left in memory on purpose, so the window answers at once when you come back.

## 0.7.0 (2026-11-25)

### New
- **Notifications when a client drops** (Settings, under Rejoin): a Windows notification when a client is disconnected, crashes, is replaced by another sign-in or has its sign-in refused. Never for a client you closed yourself. Several at once make one notification, names follow Hide names, and it says when RAM is rejoining. **Send a test notification** is next to the switch. Windows holds notifications back during a full-screen game; to let RAM through, add it under Windows Settings → System → Notifications → Set priority notifications.

### Changed
- **Accounts join back to back.** Each launch used to wait for the client before it to finish loading, up to a minute, before the next one started: the alt settings were written, read by that one client and put back, every time. Now they are written once, every account that uses the same settings starts right after the one before (only your *Seconds between launches* apart), and your own settings are put back once the last client has read them. A batch is ordered so accounts with different settings (Main, Full quality, their own FPS cap) are grouped, and the wait happens once per group.
- **The Clients tab is gone.** **Minimize all** and **Restore all** are in the status bar, on every screen.
- **RAM rests while minimized.** Its page stops drawing and fetching, and the built-in browser engine is asked to give memory back, until the window is shown again.
- The **23S** preset also turns on **Volume 0** for alt clients.

### Fixed
- **"Not responding" on a busy PC.** With many clients open, RAM's window froze for up to a minute when you switched away from it or back. Three causes, all fixed: every command from the page ran on the window's own thread and waited there whenever the client watcher was busy (they now run in the background); RAM competed with the game clients for CPU at the same priority (RAM and its browser engine now run above normal); and Windows paged RAM's memory out when the clients filled it (RAM's own memory is now kept in place).
- **A tiny, unclickable RAM window after minimizing.** That was the stand-in Windows shows for a frozen window. Besides no longer freezing, RAM puts its window back to its last size if it ever comes back smaller than a usable one.

## 0.6.4 (2026-11-23)

### New
- **Always on top** (Settings → Appearance): keeps RAM's window above every other window, Roblox clients included.
- **23S preset** (Settings → Performance): Max alts graphics plus, for running alt clients, minimize on launch, start tiny, 5% CPU in the background, efficiency mode and memory trim every 5 minutes. One click for running a lot of alts.
- **The tutorial covers the newer features**: in game / online, saved places, the in-game warning, resizing, auto-rejoin, themes and the see-through window, and backups (Settings → Tutorial).

### Changed
- **Max alts** caps alts at **5 FPS** (was 10).
- **Performance** and **Running clients** are one card in Settings.

### Fixed
- **Robux went stale.** The balance was only read during a sign-in check. It is now asked again every 2 minutes for every account with a stored cookie, and right after one of its clients closes.
- **The username to follow (and the Place ID and Job ID) were cleared** when you switched to another tab and back. They are now kept, also across restarts.

## 0.6.3 (2026-11-22)

### Fixed
- **The window backdrop was not see-through.** With a backdrop on, RAM gave the window a "fully transparent" background colour; Windows ignores the transparency of a window background and painted it solid black, hiding everything behind. The window now has no background colour at all in that case.
- The Join Server button could overlap the Username box when the list was narrow; the Follow group now wraps to a second row.

### New
- **Clear backdrop** (Settings → Appearance → Window backdrop). The window is simply see-through, with no blur. It works on every PC and while RAM is not the active window.
- **See-through slider** under the backdrop choice: how much of the desktop shows through against the theme's colour.
- Settings now says so when **Windows' own "Transparency effects" setting is off** (Settings → Personalization → Colors). With it off, Windows draws Mica and Acrylic as a solid colour for every app, and only while a window is active when it is on; Clear does not depend on it.

### Changed
- "Check who is in game" defaults to every **45 seconds** (10, 15, 30, 45 or 60 in Settings). A copy that already saved another value keeps it.

## 0.6.2 (2026-11-22)

### Changed
- **In game / online updates every 15 seconds** instead of once a minute, and the interval is a setting (Settings → Launching → Check who is in game every: 10, 15, 30 or 60 seconds). If Roblox asks RAM to slow down, RAM waits longer by itself and speeds back up afterwards.

## 0.6.1 (2026-11-22)

### New
- **Who is on an account right now.** RAM asks Roblox about every account once a minute, each with its own cookie, and shows it in the list: **in game** (accent when it is a client RAM started on this PC, amber when it is somewhere else: another device, or started outside RAM), **online**, or **studio**. A dot on the avatar shows the same thing at any list width, and the details pane names the game when Roblox shares it.
- **A warning before launching an account that is already playing.** Join Server and Follow ask Roblox again at that moment. If an account is in a game, RAM says which and where, and offers **Launch anyway**, **Skip it** (launch the others) or **Cancel**. Launching signs the account in again, which disconnects the session that is already playing. Auto-rejoin does not ask.
- **Last online instead of last launched here.** The time in each row is now when the account was last seen online. Roblox has removed its last-online lookup, so RAM records this itself from the presence checks and from clients running here; it is accurate from now on for as long as RAM is running, and falls back to the last launch from RAM until then.
- **Draggable dividers.** Drag the line between the sidebar and the list, or between the list and the details pane, to resize them. The widths are remembered; double-click a divider for the default.

## 0.6.0 (2026-11-22)

### New
- **Auto-rejoin** (Settings → Launching, off by default). When an alt's client is disconnected by Roblox or crashes, RAM launches it again the way it last joined: the same server, the same place, or the user it followed. The first attempt repeats that exactly; if it does not get the account back into a game within two minutes, later attempts go to the place instead (a server can be gone, a followed user can have left). Attempts are spaced out (10 s, 30 s, 90 s, longer) and capped at the number you pick; a client that stays up for 10 minutes resets the count. It never rejoins a client you closed yourself, one that was replaced by another sign-in, a refused sign-in, or Main.
- **Saved places.** The bookmark button next to the Place ID keeps a list of places: pick one to fill the box, or save the place you have typed.
- **Scheduled sign-in check** (Settings → Launching): re-checks every stored cookie every 1, 3, 6 or 12 hours and tells you which accounts need signing in again.
- **Backup and restore** (Settings → Data). One file with your accounts, settings, cookies and saved passwords, encrypted with a password you choose, restorable on any PC. Making one asks for Windows Hello or your master password, the same as copying a cookie. Restoring replaces what RAM holds and keeps the replaced data file as `store.before-restore.json`.
- **Window backdrop** (Settings → Appearance): **Mica** (Windows 11) or **Acrylic** lets your desktop show through the window, tinted by the theme. It takes effect when RAM starts again; with it off, the window is created exactly as before.
- **Ten more themes**, now in three groups. Palettes: One Dark, Solarized Dark, Solarized Light, Monokai, Everforest, Sakura. Looks: Ocean, Sunset, Frutiger Aero (glossy aqua and green), Terminal (green on black, monospace, scan lines).
- The window's title bar is dark or light to match the theme.

### Changed
- The theme picker is split into Basics, Palettes and Looks.

## 0.5.0 (2026-11-22)

### New
- **Seven more themes.** **Windows XP** (Luna blue side pane, green primary buttons, blue title bars on dialogs), **Windows Vista** (Aero glass over a soft aurora), **Classic (95)** (grey, bevelled, navy title bars), **Aurora** (see-through panels over a colour wash), **Synthwave** (neon on violet), **Tokyo Night** and **Midnight** (pure black). Settings → Appearance.
- **A bit prettier everywhere.** Dialogs blur what is behind them, menus are translucent, cards have a soft shadow, primary buttons a slight gloss, and tabs fade in when you switch. It is all plain styling with no images or running animations, so start-up time and memory use are unchanged.
- **"What's new" after every update.** The first start after an update shows the notes of every version since the one you had, not just the latest.
- **Hide names hides more.** The eye button (or Settings → Appearance → Hide names) now also masks aliases, swaps avatars for initials, and hides Robux and user IDs; the alias box shows dots.

### Fixed
- **Ending a client with End task was still recorded as a crash.** The exit code was read correctly, but the check for a crash dump counted any file Roblox touched in its crash folder, and Roblox rewrites a small settings file there on every run. Only real dump files (`.dmp`) count now.
- **"What's new" never appeared.** RAM only recorded the version you had seen when you closed that dialog, so it had nothing to compare against and never opened it.

### Changed
- The crash history only records clients that belong to an account in RAM. A client started outside RAM, or for an account that is not in your list, is still written to the debug log but no longer shows up as a crash.

## 0.4.2 (2026-11-21)

### New
- **Tutorial.** The first time RAM starts, a one-minute tour points at each part of the app in turn: adding and importing accounts, the list, joining a game, an account's details, Clients, Diagnostics, performance settings and the vault. Skip it at any step. **Settings → Tutorial** (at the very bottom) repeats it. If you already use RAM, it shows once after this update.

## 0.4.1 (2026-11-21)

### New
- **Update prompt on launch.** When a newer RAM is out, a dialog says so a moment after start, with the release notes and two choices: **Update now** or **Later**. Later keeps the "available" button in the sidebar for the rest of the session.

### Fixed
- **The sign-in queue types the login for real.** It used to set the fields from page script, which Roblox's page often ignored or wiped while it was still loading, and Sign in was not pressed. RAM now waits until the page and the form are fully loaded, types the username and password through the browser's own input channel, checks that both stuck (and types again if the page cleared them), presses Enter, and clicks Sign in with a real mouse click if the form did not react.
- **The automatic update check often never ran.** Its timer was cancelled by the first refresh of the account list after start, so a new version was only found by pressing "Check now".
- **A client you closed yourself was recorded as a crash** when it was ended from outside the game window (Task Manager's End task, a bootstrapper or another tool closing it). Such a client stops without a closing line in its log, exactly like a crash; RAM now reads the process exit code and only records a crash for a real exception, a hang, or a crash dump. The exit code is written to the debug log.

## 0.4.0 (2026-11-21)

### New
- **Bulk add from `username:password`.** Paste lines into Add → Add many at once. RAM opens Roblox's sign-in page in your browser for one account at a time, fills it in and submits it; you solve any check, RAM saves the session and moves to the next. Skip and Stop buttons; closing the browser window stops the queue. Cookie lines in the same paste are still added straight away.
- **Saved passwords (optional).** Passwords from the queue, and passwords stored in an imported AccountData.json, are kept encrypted in the vault. Right-click → Copy → Password or username:password, behind Windows Hello or the master password. Each account shows how it was signed in: *cookie only*, *browser sign-in*, or *login + password*.
- **Import finds your file.** The Import dialog searches Desktop, Downloads, Documents, your user folder, OneDrive and other drives for `AccountData.json` and its backups (`.backup`, `.bak`, `.old`), and you can pick a file directly.
- **Password-protected AccountData.json.** Enter the password you set in Roblox Account Manager and RAM unlocks the file for the import. The file is not changed and the password is not stored.
- **Running clients** (Settings): minimize on launch, start clients tiny, mute on launch, a CPU limit and efficiency mode for clients in the background, memory trim on a schedule, and a bandwidth limit (a Windows network policy; asks for administrator approval). Never applied to Main or Full quality accounts.
- **Volume 0** for alt clients (Roblox's own volume, restored afterwards).
- **Minimize all / Restore all** in Clients.
- **Browser choice** in Settings → Launching: follow the Windows default, or pin Brave, Chrome, Edge or Vivaldi.
- New app icon.

### Fixed
- A changed default browser was ignored on newer Windows 11 builds, which record the choice in a new registry key. A profile created by another browser is reset when the browser changes.
- Accounts stayed on "Client starting…" after the client was running or closed. The line now clears when the client is seen, when it exits, and after two minutes at most.

### Changed
- Performance starts at **Roblox defaults (off)**; the three presets are a selector that shows which one is active.

## 0.3.2 (2026-11-21)

### Fixed
- **Start-up took up to 30 seconds.** RAM probed every browser profile for a leftover DevTools port before showing its window, and Windows takes two seconds to refuse each dead port. The probe is now short, cleans up the leftover file, and runs after the window is up. Measured on a real data folder with seven stale profiles: 28.8 s before, 0.65 s after.

### New
- **Right-click an account** (or a selection): Join Server, Open Browser, Check sign-in, Copy (username, alias, user ID, profile link, cookie), Paste cookie, Set as Main, Favorite, Full quality, Move to group, Sort all by username, Remove cookie, Remove account.
- **Drag accounts to reorder them.** Drag one row or a ticked selection; dropping into another group moves it there.
- **Hide usernames** (Settings → Appearance, or the eye button in the toolbar): shows only the first three characters, for screenshots and streams.
- A sign-in done in an account's browser window, or a cookie Roblox renews there, is saved to the vault by itself.

### Changed
- The details pane keeps Open Browser and Check; Reveal cookie, Capture session and Set cookie are gone (use right-click → Copy → Cookie, and Paste cookie). A pasted cookie is checked with Roblox and refused if it belongs to a different account.
- The webview's own right-click menu (Back, Refresh, Print) no longer appears.

## 0.3.1 (2026-11-21)

### Fixed
- **Reveal cookie froze RAM.** The Windows Hello prompt was shown from the UI thread, which it needs for its own message loop; it now runs on a worker thread and is attached to RAM's window the way desktop apps must.
- Multi-instance no longer gives up when another program holds `ROBLOX_singletonEvent` as a different kind of object (Bloxstrap-style launchers); the mutex, which is what the client checks, is still held.
- Faster start and lighter checks: the Windows Hello availability query is cached, a batch check takes one snapshot instead of one per account, and the window opens dark instead of flashing white.

## 0.3.0 (2026-11-21)

### New
- **Add an account** the RoALT way: *Sign in with Roblox* opens your browser on Roblox's sign-in page and RAM captures the session by itself; *Paste a cookie*; *Add many at once* (cookies one per line, `user:pass:cookie` lines keep the cookie). The username comes from Roblox. The vault can be set up with one click from the dialog.
- Roblox headshots in the account list and details (public thumbnails API, refreshed daily).
- **Open Browser** opens your default browser (Brave, Chrome, Edge, Vivaldi) signed in as the account, each account in its own browser profile. The profile's cookies are wiped when the window closes; the vault stays the only store.
- Tick boxes on every row and group header: pick any set of accounts without holding Shift or Ctrl.
- The launch bar shows the name of the place you typed, or says when the ID is not a Roblox place.
- Row sizes: Compact (one line), Normal, Comfortable, Large.
- **Performance** (Settings): FPS cap, lowest graphics, lighter rendering (MSAA, texture quality, rendering mode, gray sky, no grass, lowest render quality, paused lighting) and custom FastFlags for alt clients, applied just before each launch and put back once the client has read them. Per-account FPS cap and Full quality; the Main account is never touched. Presets: Max alts, Balanced, Roblox defaults.
- **Diagnostics**: crash history (how each client ended, with the reason from its log, CSV export, open the log) and RAM's own log with level filters and a redacted "Copy diagnostics".
- Auto-update from GitHub Releases: offered in the sidebar, installed on your click, "What's new" shown once after.

### Changed
- Rows show the Roblox username first; the alias and description sit underneath and are edited in the details pane.
- Import can move the cookies of accounts that are already in RAM (re-run the import with the cookie switch on).
- The Classic layout is gone.
- RAM.log now carries dates and levels.

## 0.2.0 (2026-11-21)

- Tauri 2 + React shell; Place ID / Job ID / Follow launching; RoALT-style login check; browser profiles; import/export; cookie vault; themes.
