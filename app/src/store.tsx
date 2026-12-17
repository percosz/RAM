// App-wide state: the backend snapshot, selection, toasts, theme application,
// the update offer and the crash counter.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type Account, type GraphicsSettings, type LimitSettings, type QueueProgress, type Settings, type Snapshot } from "./api";
import type { ToastItem } from "./components";

export interface UpdateOffer {
  version: string;
  notes: string;
  date: string;
  state: "available" | "downloading" | "installing" | "dismissed" | "failed";
  progress: number; // 0..1 while downloading
  error: string;
  /** Portable copies cannot self-install; the dialog links to the release instead. */
  portable: boolean;
}

interface Ctx {
  snap: Snapshot | null;
  accounts: Account[];
  settings: Settings | null;
  refresh: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  saveGraphics: (patch: Partial<GraphicsSettings>) => Promise<void>;
  saveLimits: (patch: Partial<LimitSettings>) => Promise<void>;
  selected: number[];
  setSelected: (ids: number[]) => void;
  toast: (text: string, tone?: ToastItem["tone"]) => void;
  toasts: ToastItem[];
  dismissToast: (id: number) => void;
  launchStatus: Record<number, { state: string; message: string }>;
  /** Launches in progress ("2/6"), or null when nothing is queued. */
  queue: QueueProgress | null;
  /** Everything is blurred: a Windows Hello prompt is open, or the start's
   *  unlock of a Hello vault has not been answered yet. The text says why. */
  shield: string | null;
  update: UpdateOffer | null;
  checkForUpdate: (manual: boolean) => Promise<string>;
  installUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  crashCount: number;
  clearCrashCount: () => void;
  /** A username as it should be shown: masked when Hide usernames is on. */
  nameOf: (username: string) => string;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

const THEME_ATTR: Record<string, string> = {
  System: "", Light: "light", Dark: "dark", Mocha: "mocha", Macchiato: "macchiato", Frappe: "frappe", Latte: "latte",
  Nord: "nord", Dracula: "dracula", Gruvbox: "gruvbox", RosePine: "rosepine", Lineage: "lineage",
  TokyoNight: "tokyonight", Synthwave: "synthwave", Aurora: "aurora",
  WindowsXp: "xp", WindowsVista: "vista", Classic: "classic",
  OneDark: "onedark", SolarizedDark: "solarized-dark", SolarizedLight: "solarized-light", Monokai: "monokai",
  Everforest: "everforest", Sakura: "sakura", Ocean: "ocean", Sunset: "sunset", FrutigerAero: "frutiger", Terminal: "terminal",
  HighContrast: "contrast", Paper: "paper", Forest: "forest", Neon: "neon", Pastel: "pastel", Indigo: "indigo",
  Starfield: "starfield", Snowfall: "snowfall", Fireflies: "fireflies",
  Rain: "rain", CodeRain: "coderain", Bubbles: "bubbles", Petals: "petals", Embers: "embers",
};
/** Themes whose look depends on their own corner shape; the Corners slider is ignored for them. */
export const FIXED_CORNERS: Record<string, number> = { WindowsXp: 3, Classic: 0, Terminal: 0, Neon: 2 };
/** The title bar's last known shade, so Windows is only told when it changes. */
let titleBarDark: boolean | null = null;

function applyTheme(s: Settings, backdrop: string) {
  const root = document.documentElement;
  if (backdrop) root.setAttribute("data-backdrop", backdrop); else root.removeAttribute("data-backdrop");
  // How much of the theme's colour sits in front of the desktop.
  const tint = Math.max(20, Math.min(95, s.backdrop_tint || 70));
  root.style.setProperty("--tint", `${tint}%`);
  root.style.setProperty("--tint-panel", `${Math.max(10, tint - 14)}%`);
  let name = THEME_ATTR[s.theme] ?? "";
  if (!name) name = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  root.setAttribute("data-theme", name);
  root.setAttribute("data-density", (s.density ?? "Normal").toLowerCase());
  if (s.accent != null) {
    const hex = "#" + (s.accent & 0xffffff).toString(16).padStart(6, "0");
    root.style.setProperty("--accent", hex);
    // Readable text on the accent: pick by luminance.
    const r = (s.accent >> 16) & 255, g = (s.accent >> 8) & 255, b = s.accent & 255;
    root.style.setProperty("--accent-text", (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#101214" : "#ffffff");
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-text");
  }
  const fixed = FIXED_CORNERS[s.theme];
  const corner = fixed ?? Math.max(0, Math.min(16, s.corner_radius));
  root.style.setProperty("--radius", `${fixed ?? corner + 4}px`);
  root.style.setProperty("--radius-sm", `${corner}px`);
  // The native title bar (and a Mica backdrop) follow the theme's shade.
  const dark = getComputedStyle(root).getPropertyValue("--scheme").trim() !== "light";
  if (dark !== titleBarDark) { titleBarDark = dark; api.setWindowTheme(dark).catch(() => {}); }
  // Font: inline on :root, so it wins over a theme's own font. Monospace
  // places use --mono and are left alone.
  if (s.font) root.style.setProperty("--font", fontStack(s.font)); else root.style.removeProperty("--font");
  const zoom = Math.max(75, Math.min(150, s.text_scale || 100));
  if (zoom !== uiZoom) { uiZoom = zoom; api.setUiZoom(zoom).catch(() => {}); }
}

/** The page's zoom last sent to the window. 100 is what a new window has. */
let uiZoom = 100;

/** A CSS font stack that tries `family` first. */
export function fontStack(family: string): string {
  return `"${family.replace(/["\\]/g, "")}", "Segoe UI", system-ui, sans-serif`;
}

/** "Thornwick_Eli" → "Tho********" when hiding, like niccs' manager. */
export function maskName(username: string, hide: boolean): string {
  if (!hide || !username) return username;
  return username.slice(0, 3) + "********";
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [launchStatus, setLaunchStatus] = useState<Record<number, { state: string; message: string }>>({});
  const [queue, setQueue] = useState<QueueProgress | null>(null);
  const [helloOpen, setHelloOpen] = useState(false);
  const [vaultNote, setVaultNote] = useState("");
  // Until the start's Windows Hello unlock has been answered.
  const [starting, setStarting] = useState(true);
  const [update, setUpdate] = useState<UpdateOffer | null>(null);
  const [crashCount, setCrashCount] = useState(0);
  const toastId = useRef(1);

  const refresh = useCallback(async () => {
    try {
      const s = await api.snapshot();
      setSnap(s);
      applyTheme(s.settings, s.backdrop);
      setSelected((sel) => sel.filter((id) => s.accounts.some((a) => a.id === id)));
    } catch (e) {
      console.error(e);
    }
  }, []);

  const toast = useCallback((text: string, tone?: ToastItem["tone"]) => {
    const id = toastId.current++;
    setToasts((t) => [...t, { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    if (!snap) return;
    const next = { ...snap.settings, ...patch };
    applyTheme(next, snap.backdrop);
    const saved = await api.setSettings(next);
    setSnap((s) => (s ? { ...s, settings: saved } : s));
  }, [snap]);

  const saveGraphics = useCallback(async (patch: Partial<GraphicsSettings>) => {
    if (!snap) return;
    const saved = await api.setGraphics({ ...snap.graphics, ...patch });
    setSnap((s) => (s ? { ...s, graphics: saved } : s));
  }, [snap]);

  const saveLimits = useCallback(async (patch: Partial<LimitSettings>) => {
    if (!snap) return;
    const saved = await api.setLimits({ ...snap.limits, ...patch });
    setSnap((s) => (s ? { ...s, limits: saved } : s));
  }, [snap]);

  /** Asks GitHub for a newer release. Returns a one-line result for Settings. */
  const checkForUpdate = useCallback(async (manual: boolean): Promise<string> => {
    try {
      const u = await api.updateCheck();
      if (!u) { if (manual) setUpdate(null); return "RAM is up to date."; }
      const portable = (await api.installKind().catch(() => "installed")) === "portable";
      setUpdate((cur) => cur && cur.version === u.version && cur.state === "dismissed" && !manual
        ? cur
        : { version: u.version, notes: u.notes, date: u.date, state: "available", progress: 0, error: "", portable });
      return `RAM ${u.version} is available.`;
    } catch (e) {
      return `Could not check for updates: ${String(e)}`;
    }
  }, []);

  const installUpdate = useCallback(async () => {
    if (!update || update.portable) return;
    setUpdate((u) => (u ? { ...u, state: "downloading", progress: 0, error: "" } : u));
    try {
      await api.updateInstall();
      // On Windows the installer takes over and RAM exits here.
    } catch (e) {
      setUpdate((u) => (u ? { ...u, state: "failed", error: String(e) } : u));
    }
  }, [update]);

  const dismissUpdate = useCallback(() => setUpdate((u) => (u ? { ...u, state: "dismissed" } : u)), []);
  const clearCrashCount = useCallback(() => setCrashCount(0), []);

  useEffect(() => {
    void refresh();
    // Headshots: public API, refreshed when missing or a day old.
    api.refreshAvatars().catch(() => {});
    const unsubs: Array<() => void> = [];
    // The session's one Windows Hello prompt (unlocking a Hello vault, or the
    // one-time switch of a Windows-account vault), now that the window is
    // up. The backend runs it once per start of RAM; the note about prompts
    // about to appear is listened for first.
    Promise.all([
      api.onVaultNote((text) => { setVaultNote(text); toast(text, "warn"); }),
      api.onHelloPrompt((open) => setHelloOpen(open)),
    ])
      .then((us) => { unsubs.push(...us); return api.vaultSessionStart(); })
      .then((r) => { if (r.message) toast(r.message, r.tone || undefined); void refresh(); })
      .catch(() => {})
      .finally(() => { setStarting(false); setHelloOpen(false); setVaultNote(""); });
    // A batch check fires one event per account; take one snapshot for the burst.
    let pending: number | null = null;
    const later = () => {
      if (pending != null) return;
      pending = window.setTimeout(() => { pending = null; void refresh(); }, 120);
    };
    // These two events only ever mean "take a new snapshot". While the
    // window is minimized the page does not listen for them at all, so it
    // is not woken to fetch something nobody can see; one snapshot is taken
    // when the window is shown again.
    let quiet: Array<() => void> = [];
    let listening = false;
    const listenQuiet = () => {
      listening = true;
      for (const sub of [api.onAccountUpdated(later), api.onPresence(later)]) {
        void sub.then((u) => { if (listening) quiet.push(u); else u(); });
      }
    };
    const dropQuiet = () => { listening = false; quiet.forEach((u) => u()); quiet = []; };
    const onVisibility = () => { dropQuiet(); if (!document.hidden) { listenQuiet(); void refresh(); } };
    if (!document.hidden) listenQuiet();
    document.addEventListener("visibilitychange", onVisibility);
    unsubs.push(() => { document.removeEventListener("visibilitychange", onVisibility); dropQuiet(); });
    // A launch line is cleared when the client is seen (Running) or gone
    // (Exited), and "Client starting…" never outlives two minutes.
    const expiry = new Map<number, number>();
    const clear = (account: number) => setLaunchStatus((m) => { const n = { ...m }; delete n[account]; return n; });
    api.onLaunchStatus((e) => {
      const old = expiry.get(e.account); if (old) window.clearTimeout(old);
      if (e.state === "Running" || e.state === "Exited") { clear(e.account); return; }
      setLaunchStatus((m) => ({ ...m, [e.account]: { state: e.state, message: e.message } }));
      if (e.state === "Failed") toast(e.message, "bad");
      expiry.set(e.account, window.setTimeout(() => clear(e.account), e.state === "Failed" ? 30_000 : 120_000));
    }).then((u) => unsubs.push(u));
    // "Launching 2/6": shown while anything is queued, and for a few
    // seconds after the last one started.
    let queueDone: number | null = null;
    api.onLaunchQueue((q) => {
      if (queueDone != null) { window.clearTimeout(queueDone); queueDone = null; }
      if (q.stopped) toast(`Stopped ${q.stopped} queued launch${q.stopped === 1 ? "" : "es"}.`, "warn");
      if (q.total === 0) { setQueue(null); return; }
      setQueue(q);
      if (q.done >= q.total) queueDone = window.setTimeout(() => setQueue(null), 4000);
    }).then((u) => unsubs.push(u));
    api.onCrashesChanged((n) => setCrashCount((c) => c + n)).then((u) => unsubs.push(u));
    api.onUpdateProgress((p) => setUpdate((u) => (u ? { ...u, state: p.done ? "installing" : "downloading", progress: p.done ? 1 : p.total ? Math.min(1, p.got / p.total) : 0 } : u))).then((u) => unsubs.push(u));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => { void refresh(); };
    mq.addEventListener("change", onScheme);
    // A master-password vault locks itself after inactivity (timed by the backend).
    api.onVaultLocked(() => { toast("Vault locked after inactivity.", "warn"); void refresh(); }).then((u) => unsubs.push(u));
    return () => { unsubs.forEach((u) => u()); mq.removeEventListener("change", onScheme); };
  }, [refresh, toast]);

  // An update check right after start, then every 6 hours, when enabled.
  // Keyed on the setting alone: keyed on the whole snapshot, the first
  // refresh after start (the account checks) cancelled the timer and the
  // check never ran.
  const autoCheck = !!snap?.settings.check_updates;
  useEffect(() => {
    if (!autoCheck) return;
    const t = window.setTimeout(() => { void checkForUpdate(false); }, 1500);
    const every = window.setInterval(() => { void checkForUpdate(false); }, 6 * 3600 * 1000);
    return () => { window.clearTimeout(t); window.clearInterval(every); };
  }, [autoCheck, checkForUpdate]);

  // Scheduled sign-in check: every stored cookie, on the chosen interval,
  // with one line about the accounts that turned out to be signed out.
  const snapRef = useRef<Snapshot | null>(null);
  snapRef.current = snap;
  const everyHours = snap?.settings.check_every_hours ?? 0;
  useEffect(() => {
    if (!everyHours) return;
    const run = async () => {
      const s = snapRef.current;
      if (!s || !s.vault.unlocked) return;
      const ids = s.accounts.filter((a) => a.has_cookie).map((a) => a.id);
      if (!ids.length) return;
      const before = new Set(s.accounts.filter((a) => a.sign_in.state === "SignedOut").map((a) => a.id));
      try { await api.checkAccounts(ids); } catch { return; }
      // Results come in account by account; look once they have had time to.
      window.setTimeout(() => {
        const now = snapRef.current;
        if (!now) return;
        const dead = now.accounts.filter((a) => a.sign_in.state === "SignedOut" && !before.has(a.id));
        if (!dead.length) return;
        const names = dead.slice(0, 4).map((a) => maskName(a.username, now.settings.hide_usernames)).join(", ");
        toast(`${dead.length === 1 ? "1 account needs" : `${dead.length} accounts need`} signing in again: ${names}${dead.length > 4 ? "…" : ""}`, "warn");
      }, Math.min(120_000, 8000 + ids.length * 1500));
    };
    const t = window.setInterval(run, everyHours * 3600 * 1000);
    return () => window.clearInterval(t);
  }, [everyHours, toast]);

  const hideNames = !!snap?.settings.hide_usernames;
  const nameOf = useCallback((username: string) => maskName(username, hideNames), [hideNames]);

  // Blurred while Windows Hello asks; from the very first frame when the
  // vault is a Hello vault that is still locked at start, so the accounts
  // are never shown before the PIN is in.
  const helloAtStart = starting && snap?.vault.mode === "hello" && !snap.vault.unlocked && snap.settings.hello_on_start;
  const shield = helloOpen || helloAtStart ? (vaultNote || "Waiting for Windows Hello…") : null;

  const value = useMemo<Ctx>(() => ({
    snap, accounts: snap?.accounts ?? [], settings: snap?.settings ?? null, refresh, saveSettings, saveGraphics, saveLimits,
    selected, setSelected, toast, toasts, dismissToast, launchStatus, queue, shield,
    update, checkForUpdate, installUpdate, dismissUpdate, crashCount, clearCrashCount, nameOf,
  }), [nameOf, saveLimits, snap, refresh, saveSettings, saveGraphics, selected, toast, toasts, dismissToast, launchStatus, queue, shield, update, checkForUpdate, installUpdate, dismissUpdate, crashCount, clearCrashCount]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
