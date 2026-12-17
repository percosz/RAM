import { useCallback, useEffect, useRef, useState } from "react";
import { Users, Settings as SettingsIcon, Stethoscope, ArrowDownToLine, ShieldCheck, ChevronUp, Minimize2, Maximize2, LayoutGrid, XCircle } from "lucide-react";
import { ContextMenu, type MenuItem } from "./menu";
import { ConfirmDialog } from "./dialogs";
import { api, type RunningClient } from "./api";
import { AppProvider, maskName, useApp } from "./store";
import { Avatar, Toasts } from "./components";
import { AccountsView } from "./views/Accounts";
import { SETTINGS_TABS, SettingsView, type SettingsTab } from "./views/Settings";
import { DiagnosticsView } from "./views/Diagnostics";
import { UpdateDialog, WhatsNewDialog } from "./views/Updates";
import { Tour } from "./views/Tour";
import { Splitter, restoreSplits } from "./splitter";
import { MultiInstanceDialog, VaultSetupDialog, VaultUnlockDialog } from "./dialogs";
import "./styles/ui.css";
import "./styles/app.css";
import "./styles/themes.css";
import "./styles/themes2.css";
import "./styles/animated.css";
import { ANIMATED_THEMES, AnimatedBackground } from "./anim";

type View = "accounts" | "diagnostics" | "settings";

function Shell() {
  const { snap, accounts, selected, setSelected, toasts, dismissToast, refresh, update, crashCount, saveSettings, toast, shield, queue } = useApp();
  const [view, setView] = useState<View>("accounts");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");
  // Bumped on every click of a Settings tab: the page scrolls to it.
  const [settingsJump, setSettingsJump] = useState(0);
  const openSettingsTab = (t: SettingsTab) => { setSettingsTab(t); setSettingsJump((n) => n + 1); };
  // "settings:launching" opens Settings at that tab (the tutorial, screenshots).
  const goTo = (to: string) => {
    const [v, tab] = to.split(":");
    if (v === "settings" || v === "accounts" || v === "diagnostics") setView(v);
    if (tab && SETTINGS_TABS.some(([id]) => id === tab)) openSettingsTab(tab as SettingsTab);
  };
  const [unlock, setUnlock] = useState(false);
  const [showUpdate, setShowUpdate] = useState(false);
  // The tutorial: the step it opens at, or null while closed. It opens by
  // itself the first time RAM runs and from Settings → About.
  const [tour, setTour] = useState<number | null>(null);
  // No vault yet: choosing how cookies are kept comes before anything else
  // (the tour, the update offer), so imports and sign-ins have somewhere to
  // put them. Not offered over a vault file that is there but unreadable.
  const needVault = !!snap && !snap.vault.configured && !snap.vault.unreadable;
  // Multi-instance on but the lock taken by another program: said once as
  // RAM starts (after the vault setup and the tour), never mid-session.
  const [multiWarn, setMultiWarn] = useState(false);
  const multiChecked = useRef(false);
  useEffect(() => {
    if (!snap || multiChecked.current || needVault || tour !== null) return;
    multiChecked.current = true;
    if (snap.settings.multi_instance && !snap.multi_instance_held) setMultiWarn(true);
  }, [snap, needVault, tour]);
  const tourOffered = useRef(false);
  useEffect(() => {
    if (!snap || tourOffered.current || needVault) return;
    tourOffered.current = true;
    if (!snap.settings.tour_seen) setTour((t) => t ?? 0);
  }, [snap, needVault]);
  const endTour = () => {
    setTour(null);
    setView("accounts");
    if (snap && !snap.settings.tour_seen) void saveSettings({ tour_seen: true });
  };
  // A new version found at launch is announced once: Update now or Later.
  // One found hours into a session only lights the sidebar pill, so a
  // dialog never lands on top of whatever the user is doing.
  const born = useRef(Date.now());
  const announced = useRef(false);
  useEffect(() => {
    if (announced.current || !update || update.state !== "available") return;
    // The vault setup and the tutorial go first; the offer follows.
    if (tour !== null || needVault) return;
    if (Date.now() - born.current > 300_000) return;
    announced.current = true;
    setShowUpdate(true);
  }, [update, tour, needVault]);
  // The webview's own right-click menu (Back, Refresh, Print) has no place
  // in an app; text fields keep theirs for copy and paste.
  useEffect(() => {
    const block = (e: MouseEvent) => { const el = e.target as HTMLElement; if (!el.closest("input, textarea")) e.preventDefault(); };
    window.addEventListener("contextmenu", block);
    return () => window.removeEventListener("contextmenu", block);
  }, []);
  // Dev hook for screenshots (env vars; no effect in normal use).
  const [hinted, setHinted] = useState(false);
  useEffect(() => {
    if (hinted || !snap) return;
    setHinted(true);
    api.startHint().then(([v, first, dialog]) => {
      if (v) goTo(v);
      if (first && snap.accounts.length) setSelected([snap.accounts[0]!.id]);
      if (dialog.startsWith("tour")) setTour(Number(dialog.split(":")[1] ?? 0) || 0);
      else if (dialog === "bottom") goTo("settings:about");
      else if (dialog) window.dispatchEvent(new CustomEvent("ram-start-dialog", { detail: dialog }));
    }).catch(() => {});
  }, [snap, hinted, setSelected]);
  const valid = accounts.filter((a) => a.sign_in.state === "Verified").length;
  const invalid = accounts.filter((a) => a.sign_in.state === "SignedOut").length;
  const running = accounts.filter((a) => a.client === "Running").length;
  // "What's new" once after an update: the stored seen_version lags the running one.
  // (A fresh install starts with seen_version set to its own version; an
  // older data file with none recorded gets the notes once.)
  const whatsNew = !!snap && snap.settings.seen_version !== snap.version;

  // Every open Roblox client at once; never takes focus from the user.
  const allClients = async (minimize: boolean) => {
    try {
      const n = await api.clientsMinimizeAll(minimize);
      toast(n ? `${minimize ? "Minimized" : "Restored"} ${n} client${n === 1 ? "" : "s"}.` : "No Roblox clients are open.");
    } catch (e) { toast(String(e), "bad"); }
  };

  // The status bar's Clients menu: everything that acts on all clients.
  const [clientsMenu, setClientsMenu] = useState<null | { x: number; y: number }>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  // Open clients, read while the Clients menu is open.
  const [clients, setClients] = useState<RunningClient[] | null>(null);
  const readClients = useCallback(() => { api.clientsRunning().then(setClients).catch(() => setClients([])); }, []);
  useEffect(() => {
    if (!clientsMenu) { setClients(null); return; }
    readClients();
    const t = window.setInterval(readClients, 2000);
    return () => window.clearInterval(t);
  }, [clientsMenu, readClients]);
  const clientWindow = async (pid: number, show: boolean) => {
    try { await api.clientWindow(pid, show); } catch (e) { toast(String(e), "bad"); }
    window.setTimeout(readClients, 350);
  };
  const clientList = clients && (
    <div className="clients-list" onClick={(e) => e.stopPropagation()}>
      <div className="cl-head"><b>Active clients</b><span className="cl-count">{clients.length} open</span></div>
      {clients.length === 0 && <div className="cl-empty">No Roblox clients are open.</div>}
      <div className="cl-rows">{clients.map((c) => {
        const a = c.account != null ? accounts.find((x) => x.id === c.account) : undefined;
        const hide = !!snap?.settings.hide_usernames;
        const name = a ? maskName(a.username, hide) : "Not tied to an account";
        const up = Math.max(0, Math.floor(Date.now() / 1000) - c.started);
        const upText = up < 3600 ? `${Math.max(1, Math.floor(up / 60))}m` : `${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`;
        const where = c.in_game ? (c.game || "In a game") : c.game ? `Joining ${c.game}` : "Starting";
        const mem = c.memory_mb >= 1024 ? `${(c.memory_mb / 1024).toFixed(1)} GB` : `${c.memory_mb} MB`;
        return (
          <div key={c.pid} className={`cl-row ${c.minimized ? "min" : ""}`} title={`${name} · ${where} · open ${upText} · ${mem}${c.minimized ? " · minimized" : ""} · process ${c.pid}`}>
            <Avatar name={a && !hide ? a.username : "?"} seed={a?.id ?? c.pid} src={a && !hide ? a.avatar_url : null} />
            <span className="cl-name ellipsis">{name}{a?.is_main && <span className="main-tag">MAIN</span>}</span>
            <span className={`cl-game ellipsis ${c.in_game ? "good" : ""}`}>{where}</span>
            <span className="cl-num">{upText}</span>
            <span className="cl-num">{mem}</span>
            {c.minimized
              ? <button type="button" className="cl-btn" title={`Show ${name}: bring its client to the front`} onClick={() => void clientWindow(c.pid, true)}><Maximize2 /></button>
              : <button type="button" className="cl-btn" title={`Minimize ${name}'s client (never takes the focus)`} onClick={() => void clientWindow(c.pid, false)}><Minimize2 /></button>}
          </div>
        );
      })}</div>
      <div className="menu-sep" />
    </div>
  );
  const clientItems: MenuItem[] = [
    { label: "Minimize all", icon: <Minimize2 />, hint: "never takes focus", onClick: () => void allClients(true) },
    { label: "Restore all", icon: <Maximize2 />, onClick: () => void allClients(false) },
    { label: "Tile alt windows", icon: <LayoutGrid />, hint: "grid on this screen", onClick: async () => { try { const n = await api.clientsTile(); toast(n ? `Tiled ${n} window${n === 1 ? "" : "s"}.` : "No alt clients are open."); } catch (e) { toast(String(e), "bad"); } } },
    { sep: true },
    { label: "Close all alts…", icon: <XCircle />, danger: true, onClick: () => setConfirmClose(true) },
  ];
  const tabs: Array<[View, string, React.ReactNode]> = [["accounts", "Accounts", <Users />], ["diagnostics", "Diagnostics", <Stethoscope />], ["settings", "Settings", <SettingsIcon />]];

  return (
    <div className="shell">
      <AnimatedBackground kind={ANIMATED_THEMES[snap?.settings.theme ?? ""] ?? null} busy={!!queue && queue.done < queue.total} gpu={!!snap?.settings.gpu_rendering} />
      <aside className="sidebar">
        <div className="brand">
          <svg className="mark" viewBox="0 0 512 512" aria-hidden>
            <rect x="16" y="16" width="480" height="480" rx="112" className="mark-bg" />
            <circle cx="148" cy="156" r="44" className="mark-on" /><rect x="222" y="124" width="198" height="64" rx="32" className="mark-on" />
            <circle cx="148" cy="256" r="44" className="mark-off" /><rect x="222" y="224" width="198" height="64" rx="32" className="mark-off" />
            <circle cx="148" cy="356" r="44" className="mark-off" /><rect x="222" y="324" width="138" height="64" rx="32" className="mark-off" />
          </svg>
          <b>RAM</b>
        </div>
        {tabs.map(([id, name, icon]) => (
          <button key={id} data-tour={`nav-${id}`} className={`nav ${view === id ? "active" : ""}`} onClick={() => setView(id)}>
            {icon} {name}{id === "diagnostics" && crashCount > 0 && <span className="pip" title={`${crashCount} new crash record${crashCount === 1 ? "" : "s"}`} />}
          </button>
        ))}
        {view === "settings" && (
          <div className="subnav" role="tablist" aria-label="Settings">
            {SETTINGS_TABS.map(([id, name, icon]) => (
              <button key={id} role="tab" aria-selected={settingsTab === id} data-tour={`settings-${id}`} className={`nav sub ${settingsTab === id ? "active" : ""}`} onClick={() => openSettingsTab(id)}>
                {icon} <span className="ellipsis">{name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="spacer" />
        {update && update.state !== "dismissed" && (
          <div className="update-pill" onClick={() => setShowUpdate(true)} title="A new RAM is available">
            <ArrowDownToLine />
            <span className="grow ellipsis">{update.state === "installing" ? `Installing ${update.version}…` : update.state === "downloading" ? `Downloading ${update.version}…` : `RAM ${update.version} available`}</span>
          </div>
        )}
      </aside>
      <Splitter kind="sidebar" />
      <main className="content">
        {view === "accounts" && <AccountsView onNeedUnlock={() => setUnlock(true)} />}
        {view === "diagnostics" && <DiagnosticsView />}
        {view === "settings" && <SettingsView tab={settingsTab} jump={settingsJump} onTab={setSettingsTab} onNeedUnlock={() => setUnlock(true)} onShowUpdate={() => setShowUpdate(true)} onShowTour={() => setTour(0)} />}
      </main>
      <footer className="statusbar">
        <span><b className="accent">{selected.length}</b> selected</span>
        <span><b>{accounts.length}</b> accounts</span>
        <span><b className="good">{valid}</b> valid</span>
        <span><b className="good">{running}</b> in game</span>
        <span className="sb-actions" data-tour="clients-bar">
          <button className="sb-btn" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setClientsMenu({ x: r.left, y: r.top - 6 }); }} title="Every open Roblox client: show or minimize one, or all at once, tile or close them">Clients{running > 0 && <span className="sb-count">{running}</span>} <ChevronUp /></button>
        </span>
        {snap?.settings.streamer_mode && <span className="accent" title="Streamer mode is on: this window is left out of recordings, streams and screenshots. Turn it off in Settings.">Hidden from capture</span>}
        {snap?.startup_note && <span className="warn ellipsis" title={snap.startup_note}>{snap.startup_note}</span>}
        {invalid > 0 && <span className="bad">{invalid} need signing in again</span>}
      </footer>
      {clientsMenu && <ContextMenu x={clientsMenu.x} y={clientsMenu.y} items={clientItems} top={clientList} className="clients-menu" onClose={() => setClientsMenu(null)} />}
      {confirmClose && <ConfirmDialog title="Close all alts" text="Every Roblox client RAM launched is asked to close, except Main's. They are not rejoined." danger yes="Close them" onYes={async () => { try { const n = await api.clientsCloseAlts(); toast(n ? `Asked ${n} client${n === 1 ? "" : "s"} to close.` : "No alt clients are open."); } catch (e) { toast(String(e), "bad"); } }} onClose={() => setConfirmClose(false)} />}
      <Toasts items={toasts} dismiss={dismissToast} />
      {unlock && <VaultUnlockDialog onClose={() => { setUnlock(false); void refresh(); }} />}
      {showUpdate && update && tour === null && <UpdateDialog onClose={() => setShowUpdate(false)} />}
      {whatsNew && !showUpdate && tour === null && !needVault && <WhatsNewDialog />}
      {needVault && <VaultSetupDialog required onClose={() => void refresh()} />}
      {multiWarn && !needVault && tour === null && <MultiInstanceDialog onClose={() => setMultiWarn(false)} />}
      {tour !== null && <Tour key={tour} start={tour} setView={goTo} onDone={endTour} />}
      {shield && (
        <div className="hello-shield" role="status" aria-live="polite">
          <div className="card">
            <ShieldCheck />
            <b>Windows Hello</b>
            <span>{shield}</span>
            <span className="muted">Enter your PIN, or use your face or fingerprint, in the Windows Security window. RAM shows your accounts again once it is done.</span>
          </div>
        </div>
      )}
    </div>
  );
}

restoreSplits();

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
