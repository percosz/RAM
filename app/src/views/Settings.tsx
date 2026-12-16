import { useEffect, useRef, useState, type ReactNode } from "react";
import { Archive, Gauge, GraduationCap, Info, Palette, Rocket, Search, ShieldCheck, X } from "lucide-react";
import { open as pickDialog } from "@tauri-apps/plugin-dialog";
import { api, type BrowserChoice, type GraphicsSettings, type LimitSettings, type Msaa, type RenderMode, type Texture, type ThemeKind } from "../api";
import { Btn, Field, Toggle } from "../components";
import { FIXED_CORNERS, fontStack, useApp } from "../store";
import { BackupDialog, ChangePasswordDialog, ConfirmDialog, HelloSwitchDialog, ImportDialog, MasterPasswordDialog, RestoreDialog, VaultSetupDialog } from "../dialogs";

const THEMES: Array<{ id: ThemeKind; name: string; bg: string; fg: string }> = [
  { id: "System", name: "System", bg: "#000000", fg: "#f5f5f4" },
  { id: "Light", name: "Light", bg: "#f5f5f4", fg: "#2f6fb5" },
  { id: "Dark", name: "Dark", bg: "#000000", fg: "#7c9cff" },
  { id: "Mocha", name: "Catppuccin Mocha", bg: "#1e1e2e", fg: "#cba6f7" },
  { id: "Macchiato", name: "Macchiato", bg: "#24273a", fg: "#c6a0f6" },
  { id: "Frappe", name: "Frappé", bg: "#303446", fg: "#ca9ee6" },
  { id: "Latte", name: "Latte", bg: "#eff1f5", fg: "#8839ef" },
  { id: "Nord", name: "Nord", bg: "#2e3440", fg: "#88c0d0" },
  { id: "Dracula", name: "Dracula", bg: "#282a36", fg: "#bd93f9" },
  { id: "Gruvbox", name: "Gruvbox", bg: "#282828", fg: "#fe8019" },
  { id: "RosePine", name: "Rosé Pine", bg: "#191724", fg: "#eb6f92" },
  { id: "Lineage", name: "Lineage", bg: "#1b1d1a", fg: "#8fa37a" },
  { id: "TokyoNight", name: "Tokyo Night", bg: "#1a1b26", fg: "#7aa2f7" },
  { id: "Synthwave", name: "Synthwave", bg: "#24113f", fg: "#ff4fd8" },
  { id: "Aurora", name: "Aurora (glass)", bg: "#16303a", fg: "#7ee0c3" },
  { id: "WindowsXp", name: "Windows XP", bg: "#ece9d8", fg: "#245edb" },
  { id: "WindowsVista", name: "Windows Vista", bg: "#cfe0f3", fg: "#2a7fd6" },
  { id: "Classic", name: "Classic (95)", bg: "#c0c0c0", fg: "#000080" },
  { id: "OneDark", name: "One Dark", bg: "#282c34", fg: "#61afef" },
  { id: "SolarizedDark", name: "Solarized Dark", bg: "#002b36", fg: "#268bd2" },
  { id: "SolarizedLight", name: "Solarized Light", bg: "#fdf6e3", fg: "#268bd2" },
  { id: "Monokai", name: "Monokai", bg: "#272822", fg: "#a6e22e" },
  { id: "Everforest", name: "Everforest", bg: "#2d353b", fg: "#a7c080" },
  { id: "Sakura", name: "Sakura", bg: "#fff5f8", fg: "#e0568c" },
  { id: "Ocean", name: "Ocean", bg: "#061624", fg: "#38bdf8" },
  { id: "Sunset", name: "Sunset", bg: "#6d2760", fg: "#ffb454" },
  { id: "FrutigerAero", name: "Frutiger Aero", bg: "#bfe9fb", fg: "#3fba4f" },
  { id: "Terminal", name: "Terminal", bg: "#050805", fg: "#39ff14" },
  { id: "HighContrast", name: "High contrast", bg: "#000000", fg: "#ffff00" },
  { id: "Paper", name: "Paper", bg: "#efe6d2", fg: "#9c4f2c" },
  { id: "Forest", name: "Forest", bg: "#0e1a13", fg: "#3fcf8e" },
  { id: "Indigo", name: "Indigo", bg: "#313338", fg: "#5b67f0" },
  { id: "Neon", name: "Neon", bg: "#07070d", fg: "#00e5ff" },
  { id: "Pastel", name: "Pastel", bg: "#fde4ec", fg: "#8c7fe4" },
];
/** The picker's sections, in order. */
const THEME_GROUPS: Array<[string, ThemeKind[]]> = [
  ["Basics", ["System", "Light", "Dark", "HighContrast"]],
  ["Palettes", ["Mocha", "Macchiato", "Frappe", "Latte", "Nord", "Dracula", "Gruvbox", "RosePine", "Lineage", "TokyoNight", "OneDark", "SolarizedDark", "SolarizedLight", "Monokai", "Everforest", "Sakura", "Paper", "Forest", "Indigo"]],
  ["Looks", ["Aurora", "Ocean", "Sunset", "Synthwave", "Neon", "Pastel", "FrutigerAero", "WindowsVista", "WindowsXp", "Classic", "Terminal"]],
];

/** Fonts that come with Windows 10 and 11, by kind. `css` is the name the
 *  page asks for when it differs from the installed family's name. */
const FONT_GROUPS: Array<[string, Array<{ name: string; css?: string }>]> = [
  ["Sans serif", [{ name: "Segoe UI Variable", css: "Segoe UI Variable Text" }, { name: "Segoe UI" }, { name: "Bahnschrift" }, { name: "Calibri" }, { name: "Candara" }, { name: "Corbel" }, { name: "Arial" }, { name: "Verdana" }, { name: "Tahoma" }, { name: "Trebuchet MS" }, { name: "Franklin Gothic Medium" }, { name: "Lucida Sans Unicode" }]],
  ["Serif", [{ name: "Cambria" }, { name: "Constantia" }, { name: "Georgia" }, { name: "Palatino Linotype" }, { name: "Sitka Text" }, { name: "Times New Roman" }]],
  ["Monospace", [{ name: "Cascadia Code" }, { name: "Cascadia Mono" }, { name: "Consolas" }, { name: "Lucida Console" }, { name: "Courier New" }]],
  ["Handwriting", [{ name: "Ink Free" }, { name: "Segoe Print" }, { name: "Comic Sans MS" }]],
];
const CURATED_CSS = new Set(FONT_GROUPS.flatMap(([, fs]) => fs.map((f) => f.css ?? f.name)));
/** Installed family -> the name a page draws it by, where they differ. */
const CSS_NAME = new Map(FONT_GROUPS.flatMap(([, fs]) => fs.filter((f) => f.css).map((f) => [f.name, f.css!] as [string, string])));
const ANY_FONT = "*any*";

/** Settings → Appearance → Font: Windows' own fonts, each shown in its own
 *  face, or any font installed on this PC from a filterable list. */
function FontPicker({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const [installed, setInstalled] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  useEffect(() => { api.listFonts().then(setInstalled).catch(() => {}); }, []);
  const have = new Set(installed.map((f) => f.toLowerCase()));
  // Until the list is in (or if it cannot be read), offer every Windows font.
  const present = (name: string) => have.size === 0 || have.has(name.toLowerCase());
  const q = filter.trim().toLowerCase();
  const shown = q ? installed.filter((f) => f.toLowerCase().includes(q)) : installed;
  return (
    <>
      <select className="select" value={value} style={value ? { fontFamily: fontStack(value) } : undefined}
        onChange={(e) => { if (e.target.value === ANY_FONT) { setOpen(true); return; } setOpen(false); onChange(e.target.value); }}>
        <option value="" style={{ fontFamily: "var(--font)" }}>Default (the theme's own)</option>
        {FONT_GROUPS.map(([group, fonts]) => (
          <optgroup key={group} label={group}>
            {fonts.filter((f) => present(f.name)).map((f) => <option key={f.name} value={f.css ?? f.name} style={{ fontFamily: fontStack(f.css ?? f.name) }}>{f.name}</option>)}
          </optgroup>
        ))}
        {value && !CURATED_CSS.has(value) && <optgroup label="Installed"><option value={value} style={{ fontFamily: fontStack(value) }}>{value}</option></optgroup>}
        <option value={ANY_FONT}>Any installed font…</option>
      </select>
      {open && (
        <>
          <span />
          <div className="font-any">
            <div className="row">
              <input className="input grow" autoFocus placeholder={`Filter ${installed.length} installed fonts`} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)} />
              <Btn sm kind="ghost" onClick={() => setOpen(false)}>Done</Btn>
            </div>
            <div className="font-list">
              {shown.map((f) => (
                <button key={f} type="button" title={f} className={`font-item ${value === (CSS_NAME.get(f) ?? f) ? "active" : ""}`} style={{ fontFamily: fontStack(CSS_NAME.get(f) ?? f) }} onClick={() => onChange(CSS_NAME.get(f) ?? f)}>{f}</button>
              ))}
              {shown.length === 0 && <div className="hint">{installed.length ? "No installed font matches." : "Reading the fonts on this PC…"}</div>}
            </div>
          </div>
        </>
      )}
    </>
  );
}
const ACCENTS = [0xcba6f7, 0x89b4fa, 0x94e2d5, 0xa6e3a1, 0xf9e2af, 0xfab387, 0xf38ba8, 0xeb6f92, 0xf5c2e7, 0x5b9be0];

function Seg<T extends string>({ value, options, onChange, sm }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; sm?: boolean }) {
  return (
    <div className={`seg ${sm ? "sm" : ""}`}>
      {options.map(([v, label]) => <button key={v} type="button" className={value === v ? "active" : ""} onClick={() => onChange(v)}>{label}</button>)}
    </div>
  );
}

function PerfRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="perf-row">
      <div className="lbl">{label}</div>
      {hint && <div className="hint">{hint}</div>}
      <div className="ctl">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <label className="toggle"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="track" /></label>;
}

/** Max alts / Balanced / Roblox defaults, modelled on RoALT's presets. */
const PRESETS: Record<"max" | "balanced" | "defaults", Partial<GraphicsSettings>> = {
  max: { enabled: true, fps_cap: 5, low_graphics: true, lighter_rendering: true, render: { msaa: "X1", texture: "Lowest", mode: "Default", gray_sky: true, no_grass: true, lowest_frm: true, pause_voxelizer: true } },
  balanced: { enabled: true, fps_cap: 30, low_graphics: true, lighter_rendering: true, render: { msaa: "X1", texture: "Lowest", mode: "Default", gray_sky: false, no_grass: true, lowest_frm: true, pause_voxelizer: false } },
  defaults: { enabled: false, fps_cap: 0, low_graphics: false, lighter_rendering: false, mute_volume: false },
};

/** The 23S preset: Max alts graphics with volume 0, plus these limits for
 *  running clients, for a lot of alts at once. */
const LIMITS_23S: Partial<LimitSettings> = { minimize_on_launch: true, tiny_on_launch: true, cpu_limit_percent: 5, efficiency_mode: true, trim_every_min: 5 };
function is23s(l: LimitSettings): boolean {
  return (Object.keys(LIMITS_23S) as Array<keyof LimitSettings>).every((k) => l[k] === LIMITS_23S[k]);
}

/** Roblox defaults also turns every running-client option off (the window
 *  size fields keep their numbers). The bandwidth limit is a Windows policy
 *  and is removed separately, because Windows asks for approval. */
const LIMITS_OFF: Partial<LimitSettings> = { minimize_on_launch: false, tiny_on_launch: false, mute_on_launch: false, cpu_limit_percent: 0, efficiency_mode: false, trim_every_min: 0, tile_on_launch: false };
function limitsOff(l: LimitSettings): boolean {
  return (Object.keys(LIMITS_OFF) as Array<keyof LimitSettings>).every((k) => l[k] === LIMITS_OFF[k]) && !l.bandwidth_kbps;
}

/** Which preset the current settings match, or "custom". */
function presetOf(g: GraphicsSettings): "max" | "balanced" | "defaults" | "custom" {
  if (!g.enabled) return "defaults";
  const same = (p: Partial<GraphicsSettings>) => g.fps_cap === p.fps_cap && g.low_graphics === p.low_graphics && g.lighter_rendering === p.lighter_rendering && JSON.stringify(g.render) === JSON.stringify(p.render);
  return same(PRESETS.max) ? "max" : same(PRESETS.balanced) ? "balanced" : "custom";
}

/** Settings' tabs, listed in the sidebar under Settings while it is open. */
export type SettingsTab = "appearance" | "launching" | "performance" | "security" | "data" | "about";
export const SETTINGS_TABS: Array<[SettingsTab, string, ReactNode]> = [
  ["appearance", "Appearance", <Palette />],
  ["launching", "Launching", <Rocket />],
  ["performance", "Performance", <Gauge />],
  ["security", "Security", <ShieldCheck />],
  ["data", "Data", <Archive />],
  ["about", "About", <Info />],
];

/** One part of the Settings page, with its heading; the sidebar's tabs jump to it. */
function Sec({ id, children }: { id: SettingsTab; children: ReactNode }) {
  const t = SETTINGS_TABS.find(([i]) => i === id)!;
  return (
    <div className="set-sec" id={`set-${id}`} data-sec={id}>
      <h2 className="set-h">{t[2]}{t[1]}</h2>
      {children}
    </div>
  );
}

/** Words typed into the search box, all of which must appear. */
function matches(el: Element | null, words: string[]): boolean {
  if (!el) return false;
  const placeholders = [...el.querySelectorAll("input, textarea")].map((i) => (i as HTMLInputElement).placeholder || "").join(" ");
  const text = `${el.textContent ?? ""} ${placeholders}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

/** Hides what does not match the search: rows inside a card, cards whose
 *  rows all miss (unless the card's or the section's title matches), and
 *  sections left empty. Done on the page itself, so every setting is
 *  searchable without a separate index. Returns whether anything shows. */
function filterSettings(root: HTMLElement, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  root.querySelectorAll<HTMLElement>(".set-sec").forEach((sec) => {
    const secHit = !words.length || matches(sec.querySelector(".set-h"), words);
    let secAny = false;
    sec.querySelectorAll<HTMLElement>(":scope > .card").forEach((card) => {
      const body = card.querySelector(".card-b");
      const titleHit = secHit || matches(card.querySelector(".card-h"), words);
      let cardAny = titleHit;
      if (body) {
        [...body.children].forEach((row) => {
          const show = titleHit || matches(row, words);
          row.classList.toggle("s-hide", !show);
          if (show) cardAny = true;
        });
      } else if (!titleHit) {
        cardAny = matches(card, words);
      }
      card.classList.toggle("s-hide", !cardAny);
      if (cardAny) secAny = true;
    });
    sec.classList.toggle("s-hide", !secAny);
    if (secAny) any = true;
  });
  return any || !words.length;
}

export function SettingsView({ tab, jump, onTab, onNeedUnlock, onShowUpdate, onShowTour }: { tab: SettingsTab; jump: number; onTab: (t: SettingsTab) => void; onNeedUnlock: () => void; onShowUpdate: () => void; onShowTour: () => void }) {
  const { snap, settings, saveSettings, saveGraphics, saveLimits, refresh, toast, update, checkForUpdate } = useApp();
  // One page with every section; the sidebar's tabs jump to a section, and
  // scrolling marks the section in view there.
  const root = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [nothing, setNothing] = useState(false);
  // True from a jump until the user scrolls by hand, so a section that
  // cannot reach the top (the last ones) keeps the tab that was clicked.
  const jumped = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    const el = root.current?.querySelector<HTMLElement>(`#set-${tab}`);
    if (!el) return;
    jumped.current = true;
    el.scrollIntoView({ block: "start", behavior: mounted.current ? "smooth" : "auto" });
    mounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump, !!snap]);
  const spy = () => {
    const el = root.current;
    if (!el || jumped.current) return;
    const secs = [...el.querySelectorAll<HTMLElement>(".set-sec:not(.s-hide)")];
    if (!secs.length) return;
    const line = el.getBoundingClientRect().top + 80;
    let cur = secs[0]!.dataset.sec;
    for (const s of secs) if (s.getBoundingClientRect().top <= line) cur = s.dataset.sec;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) cur = secs[secs.length - 1]!.dataset.sec;
    if (cur && cur !== tab) onTab(cur as SettingsTab);
  };
  const byHand = () => { jumped.current = false; };
  // The search: Ctrl+F jumps to it, Esc clears it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); searchBox.current?.focus(); searchBox.current?.select(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (root.current) setNothing(!filterSettings(root.current, query));
  });
  const search = (q: string) => {
    setQuery(q);
    jumped.current = false;
    root.current?.scrollTo({ top: 0 });
  };
  const [browsers, setBrowsers] = useState<BrowserChoice[]>([]);
  const [bw, setBw] = useState("");
  const [bwBusy, setBwBusy] = useState(false);
  useEffect(() => { api.listBrowsers().then(setBrowsers).catch(() => {}); }, []);
  useEffect(() => { if (snap) setBw(snap.limits.bandwidth_kbps ? String(snap.limits.bandwidth_kbps) : ""); }, [snap?.limits.bandwidth_kbps]);
  const [dlg, setDlg] = useState<null | "setup" | "change" | "removeVault" | "import" | "backup" | "restore" | "hello">(null);
  const [exportPwDir, setExportPwDir] = useState<string | null>(null);
  const [helloBusy, setHelloBusy] = useState(false);
  const [exportCookies, setExportCookies] = useState(false);
  const [checkMsg, setCheckMsg] = useState("");
  const [flagsText, setFlagsText] = useState<string | null>(null);
  const [flagsErr, setFlagsErr] = useState("");
  if (!snap || !settings) return null;
  const v = snap.vault;
  const g = snap.graphics;
  const lim = snap.limits;
  const preset = presetOf(g);
  // "Roblox defaults" is only what is shown as active when nothing at all
  // is being done to alt clients: no graphics and no running-client option.
  const allOff = preset === "defaults" && limitsOff(lim);
  const applyDefaults = async () => {
    await saveGraphics(PRESETS.defaults);
    await saveLimits(LIMITS_OFF);
    // Only when one is set: removing it makes Windows ask for approval.
    if (lim.bandwidth_kbps) await applyBandwidth(0);
  };
  const applyBandwidth = async (kbps: number) => {
    setBwBusy(true);
    try { await api.applyBandwidth(kbps); await refresh(); toast(kbps ? `Bandwidth limit set to ${kbps} kbit/s.` : "Bandwidth limit removed.", "good"); }
    catch (e) { toast(String(e), "bad"); } finally { setBwBusy(false); }
  };
  const hex = settings.accent != null ? "#" + (settings.accent & 0xffffff).toString(16).padStart(6, "0") : "";
  const mainName = snap.accounts.find((a) => a.is_main)?.username;

  const exportNow = async () => {
    if (exportCookies && !v.unlocked) { onNeedUnlock(); return; }
    const dir = await pickDialog({ directory: true, title: "Choose where to write AccountData.json" });
    if (!dir || Array.isArray(dir)) return;
    try { toast(await api.exportAccounts(dir, exportCookies), "good"); }
    catch (e) {
      const t = String(e);
      // A fresh Windows Hello check guards cookies leaving RAM; without
      // Windows Hello a master-password vault asks for its password.
      if (t === "PASSWORD_REQUIRED") setExportPwDir(dir);
      else if (t !== "Cancelled.") toast(t, "bad");
    }
  };
  const unlockHello = async () => {
    setHelloBusy(true);
    try { await api.vaultUnlock(""); await refresh(); toast("Vault unlocked.", "good"); }
    catch (e) { const t = String(e); toast(t === "Cancelled." ? "Windows Hello was cancelled; the vault is still locked." : t, t === "Cancelled." ? "warn" : "bad"); }
    finally { setHelloBusy(false); }
  };
  const render = (patch: Partial<GraphicsSettings["render"]>) => saveGraphics({ render: { ...g.render, ...patch } });
  const saveFlags = async () => {
    if (flagsText === null) return;
    try {
      const parsed = flagsText.trim() ? JSON.parse(flagsText) : {};
      if (typeof parsed !== "object" || Array.isArray(parsed) || parsed === null) throw new Error("Must be a JSON object of \"Flag\": \"value\" pairs.");
      const flags: Record<string, string> = {};
      for (const [k, val] of Object.entries(parsed)) flags[k] = typeof val === "string" ? val : JSON.stringify(val);
      await saveGraphics({ custom_flags: flags });
      setFlagsText(null); setFlagsErr("");
    } catch (e) { setFlagsErr(String((e as Error).message ?? e)); }
  };

  return (
    <div className="settings" ref={root} onScroll={spy} onWheel={byHand} onMouseDown={byHand} onKeyDown={byHand} onTouchStart={byHand}>
      <div className="set-search">
        <Search />
        <input ref={searchBox} className="input" placeholder="Search settings (Ctrl+F)" value={query} spellCheck={false} aria-label="Search settings"
          onChange={(e) => search(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); search(""); } }} />
        {query && <button type="button" className="set-clear" aria-label="Clear the search" onClick={() => { search(""); searchBox.current?.focus(); }}><X /></button>}
      </div>
      {nothing && <div className="muted set-none">No setting matches “{query.trim()}”.</div>}
      <Sec id="appearance">
      <section className="card">
        <div className="card-h">Theme</div>
        <div className="card-b">
          {THEME_GROUPS.map(([group, ids]) => (
            <div key={group} style={{ display: "contents" }}>
              <div className="theme-group">{group}</div>
              <div className="theme-grid">
                {ids.map((id) => THEMES.find((t) => t.id === id)!).map((t) => (
                  <button key={t.id} type="button" className={`theme-chip ${settings.theme === t.id ? "active" : ""}`} onClick={() => saveSettings({ theme: t.id })}>
                    <span className="sw"><i style={{ background: t.bg }} /><i style={{ background: t.fg }} /></span>{t.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="kv" data-tour="backdrop">
            <span>Window backdrop</span>
            <Seg sm value={settings.backdrop} options={[["", "Solid"], ["clear", "Clear"], ["mica", "Mica"], ["acrylic", "Acrylic"]]} onChange={(b) => saveSettings({ backdrop: b })} />
            <span />
            <div className="hint">
              Lets your desktop show through the window, tinted by the theme. <b>Clear</b> shows what is behind as it is, with no blur, and works on every PC. <b>Mica</b> (Windows 11, a soft blur of the wallpaper) and <b>Acrylic</b> (a blur of whatever is behind) are Windows' own materials: Windows only draws them while RAM is the active window and its Transparency effects are on. Windows XP and Classic stay solid.
              {(settings.backdrop === "mica" || settings.backdrop === "acrylic") && !snap.transparency_effects && <> <b className="warn">Transparency effects are turned off in Windows on this PC (Settings → Personalization → Colors), so {settings.backdrop === "mica" ? "Mica" : "Acrylic"} shows as a solid colour. Use Clear, or turn that setting on.</b></>}
              {settings.backdrop === "mica" && snap.windows_build > 0 && snap.windows_build < 22000 && <> <b>Mica needs Windows 11; this PC stays solid.</b></>}
              {settings.backdrop !== snap.backdrop && !(settings.backdrop === "mica" && snap.windows_build > 0 && snap.windows_build < 22000) && <> <b>Takes effect when RAM starts again.</b> <a href="#" onClick={(e) => { e.preventDefault(); api.restartApp().catch(() => {}); }}>Restart now</a></>}
            </div>
          </div>
          {(settings.backdrop !== "" || snap.backdrop !== "") && (
            <div className="kv">
              <span>See-through</span>
              <input type="range" min={20} max={95} step={5} value={115 - settings.backdrop_tint} onChange={(e) => saveSettings({ backdrop_tint: 115 - Number(e.target.value) })} title={`${100 - settings.backdrop_tint}% of the desktop shows through`} />
              <span />
              <div className="hint">Further right shows more of the desktop and less of the theme's colour. Text gets harder to read over a busy background.</div>
            </div>
          )}
          <Field label="Accent">
            <div className="accent-row">
              <button type="button" className={`accent-dot ${settings.accent == null ? "active" : ""}`} style={{ background: "conic-gradient(#cba6f7,#89b4fa,#a6e3a1,#f9e2af,#f38ba8,#cba6f7)" }} title="Theme default" onClick={() => saveSettings({ accent: null })} />
              {ACCENTS.map((c) => <button key={c} type="button" className={`accent-dot ${settings.accent === c ? "active" : ""}`} style={{ background: "#" + c.toString(16).padStart(6, "0") }} onClick={() => saveSettings({ accent: c })} />)}
              <input className="input" style={{ width: 110 }} placeholder="#RRGGBB" defaultValue={hex} key={hex}
                onBlur={(e) => { const m = e.target.value.trim().match(/^#?([0-9a-fA-F]{6})$/); if (m) void saveSettings({ accent: parseInt(m[1], 16) }); }} />
            </div>
          </Field>
          <div className="kv">
            <span>Corners</span>
<input type="range" min={0} max={16} value={settings.corner_radius} disabled={settings.theme in FIXED_CORNERS} title={settings.theme in FIXED_CORNERS ? "This theme has its own corners" : undefined} onChange={(e) => saveSettings({ corner_radius: Number(e.target.value) })} />
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">Text</div>
        <div className="card-b">
          <div className="kv">
            <span>Font</span>
            <FontPicker value={settings.font ?? ""} onChange={(font) => saveSettings({ font })} />
            <span />
            <div className="hint">Each font is shown in its own face. <b>Default</b> is the theme's font (Windows XP, Classic and Terminal have their own). Place IDs, job IDs and code stay monospace.</div>
          </div>
          <div className="kv">
            <span>Text size</span>
            <Seg sm value={String(settings.text_scale || 100)} options={[["90", "90%"], ["100", "100%"], ["110", "110%"], ["125", "125%"]]} onChange={(v) => saveSettings({ text_scale: Number(v) })} />
            <span />
            <div className="hint">Text and the controls around it grow together, like zooming a web page.</div>
          </div>
          <div className="kv">
            <span>Rows</span>
            <Seg sm value={settings.density} options={[["Compact", "Compact"], ["Normal", "Normal"], ["Comfortable", "Comfortable"], ["Large", "Large"]]} onChange={(d) => saveSettings({ density: d })} />
            <span />
            <div className="hint">Compact shows one line per account; the others show the alias and description underneath.</div>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">Window and privacy</div>
        <div className="card-b">
          <Toggle checked={settings.always_on_top} onChange={(c) => saveSettings({ always_on_top: c })} label="Always on top" hint="Keeps RAM's window above every other window, Roblox clients included, until you turn this off. A game in exclusive fullscreen still covers it." />
          <Toggle checked={settings.streamer_mode} onChange={(c) => saveSettings({ streamer_mode: c })} label="Streamer mode"
            hint="RAM's window does not appear at all in recordings, streams and screenshots (OBS, Discord, the Windows tools): viewers see whatever is behind it, while you see it as usual. Names in RAM's notifications are masked too. Works at once, no restart. Needs Windows 10 version 2004 or newer; a capture card or a camera pointed at the screen still sees the window, and Roblox's own windows are not hidden. NVIDIA Instant Replay turns itself off while this is on when it records the desktop: it treats a window hidden from capture like protected video. To keep Instant Replay, leave this off and turn on Hide names: names are masked in RAM and its notifications, and recorders keep working." />
          <Toggle checked={settings.gpu_rendering} onChange={(c) => saveSettings({ gpu_rendering: c })} label="Draw RAM with the graphics card" hint="Off, RAM's window is drawn by the processor: about 25 MB less memory, and the graphics card is left to Roblox. Turn it on if scrolling or animations feel slow. Applies the next time RAM starts." />
          <Toggle checked={settings.hide_usernames} onChange={(c) => saveSettings({ hide_usernames: c })} label="Hide names" hint="For screenshots and streams: usernames and aliases show only their first three characters, and avatars, Robux and user IDs are hidden." />
        </div>
      </section>
      </Sec>

      <Sec id="launching">
      <section className="card">
        <div className="card-h">Launching</div>
        <div className="card-b">
          <Toggle checked={settings.multi_instance} onChange={(c) => saveSettings({ multi_instance: c })} label="Run several Roblox clients at once (multi-instance)"
            hint={`Holds Roblox's single-instance lock so more than one client can run; never modifies the client. ${snap.multi_instance_held ? "Active." : settings.multi_instance ? "Not working: another program already holds the lock (close Roblox or the other manager, then Try again)." : ""}`} />
          {settings.multi_instance && !snap.multi_instance_held && (
            <div className="row" style={{ gap: 8 }}>
              <Btn sm onClick={async () => { const s = await api.multiInstanceStatus(true); await refresh(); toast(s.held ? "Multi-instance works now." : `Still held by another program${s.suspects.length ? `: maybe ${s.suspects.join(", ")}` : ""}.`, s.held ? "good" : "warn"); }}>Try again</Btn>
            </div>
          )}
          <div className="kv">
            <span>Seconds between launches</span>
            <input className="input" type="number" min={0} max={120} value={settings.launch_spacing_secs} onChange={(e) => saveSettings({ launch_spacing_secs: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} />
          </div>
          <Toggle checked={settings.include_main_in_batch} onChange={(c) => saveSettings({ include_main_in_batch: c })} label="Include Main in Select All" />
          <Toggle checked={settings.memory_guard} onChange={(c) => saveSettings({ memory_guard: c })} label="Wait for memory before each launch"
            hint="Before starting each client, RAM checks there is room for it (about 3.5 GB). If not, the batch pauses for up to a minute and then stops, instead of filling the PC until Windows starts closing programs." />
          <div className="kv">
            <span>Browser</span>
            <select className="select" value={settings.browser} onChange={(e) => saveSettings({ browser: e.target.value })}>
              <option value="">Windows default{browsers.find((b) => b.is_default) ? ` (${browsers.find((b) => b.is_default)!.name})` : ""}</option>
              {browsers.map((b) => <option key={b.path} value={b.path}>{b.name}</option>)}
            </select>
            <span />
            <div className="hint">Used for Open Browser and for signing in, with a separate profile per account. "Windows default" follows your default browser each time; pick one to pin it. Now using <b>{snap.browser_name || "none (install Brave, Chrome or Edge)"}</b>.</div>
          </div>
          <div className="hint">Launches go through <b>{snap.launcher_name}</b>, the program registered for roblox-player links.</div>
        </div>
      </section>

      <section className="card" data-tour="rejoin">
        <div className="card-h">While clients run</div>
        <div className="card-b">
          <Toggle checked={settings.auto_rejoin} onChange={(c) => saveSettings({ auto_rejoin: c })} label="Rejoin when a client is disconnected or crashes"
            hint="Launches the alt again the way it last joined: the same server, the same place, or the user it followed. If that does not get it back in, it goes to the place instead. Not when you close a client yourself, not when another sign-in replaced it, and never Main." />
          {settings.auto_rejoin && (
            <div className="kv">
              <span>Rejoin attempts</span>
              <Seg sm value={String(settings.rejoin_max)} options={[["1", "1"], ["3", "3"], ["5", "5"], ["10", "10"]]} onChange={(v) => saveSettings({ rejoin_max: Number(v) })} />
              <span />
              <div className="hint">Waits 10 s before the first, then 30 s, 90 s and longer. A client that stays up for 10 minutes resets the count.</div>
            </div>
          )}
          <Toggle checked={settings.notify_ended} onChange={(c) => saveSettings({ notify_ended: c })} label="Notify when a client drops"
            hint="A Windows notification when a client is disconnected, crashes, is replaced by another sign-in or has its sign-in refused. Not when you close one yourself. Several at once are counted in one notification, and names follow Hide names." />
          {settings.notify_ended && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, marginLeft: 46 }}>
              <Btn sm onClick={async () => { try { await api.notifyTest(); } catch (e) { toast(String(e), "bad"); } }}>Send a test notification</Btn>
              <span className="hint">Nothing appeared? Windows holds notifications back while Do not disturb is on, which it turns on by itself during a full-screen game. They wait in the notification centre. To let RAM through: Windows Settings → System → Notifications → Set priority notifications → Add apps → RAM.</span>
            </div>
          )}
          <div className="kv">
            <span>Check who is in game every</span>
            <Seg sm value={String(settings.presence_every_secs)} options={[["10", "10 s"], ["15", "15 s"], ["30", "30 s"], ["45", "45 s"], ["60", "60 s"]]} onChange={(v) => saveSettings({ presence_every_secs: Number(v) })} />
            <span />
            <div className="hint">How often RAM asks Roblox whether each account is online or in a game. It is also asked right before every launch. If Roblox asks RAM to slow down, it waits longer by itself.</div>
          </div>
          <div className="kv">
            <span>Check sign-ins automatically</span>
            <Seg sm value={String(settings.check_every_hours)} options={[["0", "Off"], ["1", "1 h"], ["3", "3 h"], ["6", "6 h"], ["12", "12 h"]]} onChange={(v) => saveSettings({ check_every_hours: Number(v) })} />
            <span />
            <div className="hint">Re-checks every stored cookie on that schedule and tells you which accounts need signing in again.</div>
          </div>
        </div>
      </section>
      </Sec>

      <Sec id="performance">
      <section className="card">
        <div className="card-h">Alt graphics</div>
        <div className="card-b">
          <div className="hint">
            Lower each alt client's FPS and graphics. The FPS cap and quality go into Roblox's own settings file; rendering flags go into the FastFlag file {snap.launcher_name === "Roblox" ? "next to the client" : `${snap.launcher_name} applies at launch`}. Both are written just before a client starts and put back as soon as it has read them, so your own Roblox keeps its settings.
            {mainName ? <> <b>{mainName}</b> is Main and is never touched.</> : <> Mark your own account as <b>Main</b> so it is never touched.</>}
          </div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <div className="seg" data-tour="perf">
              <button type="button" className={allOff ? "active" : ""} title="Turns everything on this card off: nothing is written to Roblox's settings, and every running-client option below (windows, sound, CPU, memory, network) is switched off." onClick={() => void applyDefaults()}>Roblox defaults (off)</button>
              <button type="button" className={preset === "balanced" ? "active" : ""} onClick={() => saveGraphics(PRESETS.balanced)}>Balanced (30 FPS)</button>
              <button type="button" className={preset === "max" && !(is23s(lim) && g.mute_volume) ? "active" : ""} onClick={() => saveGraphics(PRESETS.max)}>Max alts (5 FPS, lowest)</button>
              <button type="button" className={preset === "max" && is23s(lim) && g.mute_volume ? "active" : ""} title="Max alts, plus: volume 0, minimize on launch, start tiny, 5% CPU in the background, efficiency mode and memory trim every 5 minutes." onClick={async () => { await saveGraphics({ ...PRESETS.max, mute_volume: true }); await saveLimits(LIMITS_23S); }}>23S (many alts)</button>
              {(preset === "custom" || (preset === "defaults" && !allOff)) && <button type="button" className="active">Your own mix</button>}
            </div>
          </div>
          <div>
            <PerfRow label="Apply performance settings to alt clients" hint="Off: nothing is written anywhere.">
              <Switch checked={g.enabled} onChange={(c) => saveGraphics({ enabled: c })} />
            </PerfRow>
            <PerfRow label="FPS cap" hint="Frames per second each alt client draws (5–360). 0 leaves the user's own cap. Override it per account in its details; Main is exempt.">
              <input className="input" type="number" min={0} max={360} value={g.fps_cap} onChange={(e) => saveGraphics({ fps_cap: Math.max(0, Math.min(360, Number(e.target.value) || 0)) })} /><span className="muted">FPS</span>
            </PerfRow>
            <PerfRow label="Lowest graphics" hint="Graphics quality level 1 for alts. Saves most of the GPU and CPU.">
              <Switch checked={g.low_graphics} onChange={(c) => saveGraphics({ low_graphics: c })} />
            </PerfRow>
            <PerfRow label="Lighter rendering" hint="FastFlags that cut detail further. Uses much less GPU memory.">
              <Switch checked={g.lighter_rendering} onChange={(c) => saveGraphics({ lighter_rendering: c })} />
            </PerfRow>
            {g.lighter_rendering && (
              <div className="perf-sub">
                <PerfRow label="Anti-aliasing (MSAA)" hint="Lower is faster, edges look jagged.">
                  <Seg sm value={g.render.msaa} options={[["Default", "Default"], ["X1", "x1"], ["X2", "x2"], ["X4", "x4"]] as Array<[Msaa, string]>} onChange={(msaa) => render({ msaa })} />
                </PerfRow>
                <PerfRow label="Texture quality" hint="Lowest uses the least GPU memory.">
                  <Seg sm value={g.render.texture} options={[["Default", "Default"], ["Lowest", "Lowest"], ["Low", "Low"], ["Medium", "Medium"], ["High", "High"]] as Array<[Texture, string]>} onChange={(texture) => render({ texture })} />
                </PerfRow>
                <PerfRow label="Rendering mode" hint="Change only for artifacts or crashes. Roblox may ignore Vulkan and OpenGL.">
                  <Seg sm value={g.render.mode} options={[["Default", "Roblox default"], ["D3D11", "Direct3D 11"], ["Vulkan", "Vulkan"], ["OpenGl", "OpenGL"]] as Array<[RenderMode, string]>} onChange={(mode) => render({ mode })} />
                </PerfRow>
                <PerfRow label="Gray sky" hint="Replaces the skybox with flat gray."><Switch checked={g.render.gray_sky} onChange={(gray_sky) => render({ gray_sky })} /></PerfRow>
                <PerfRow label="No grass" hint="Removes rendered grass."><Switch checked={g.render.no_grass} onChange={(no_grass) => render({ no_grass })} /></PerfRow>
                <PerfRow label="Lowest render quality" hint="Forces Roblox's lowest internal quality level."><Switch checked={g.render.lowest_frm} onChange={(lowest_frm) => render({ lowest_frm })} /></PerfRow>
                <PerfRow label="Pause lighting updates" hint="Stops voxel lighting updates; lighting can look wrong."><Switch checked={g.render.pause_voxelizer} onChange={(pause_voxelizer) => render({ pause_voxelizer })} /></PerfRow>
              </div>
            )}
            <PerfRow label="Volume 0" hint="Sets Roblox's own volume to 0 for alt clients, and puts yours back afterwards. Full quality accounts keep their sound.">
              <Switch checked={g.mute_volume} onChange={(c) => saveGraphics({ mute_volume: c, ...(c && !g.enabled ? { enabled: true } : {}) })} />
            </PerfRow>
            <PerfRow label="Custom FastFlags" hint="Your own flags, written for every alt client after the ones above (so they win). Applied even for Full quality accounts.">
              {flagsText === null
                ? <Btn sm onClick={() => setFlagsText(JSON.stringify(g.custom_flags, null, 2))}>Edit… ({Object.keys(g.custom_flags).length})</Btn>
                : <Btn sm kind="primary" onClick={saveFlags}>Save</Btn>}
            </PerfRow>
            {flagsText !== null && (
              <div>
                <textarea className="textarea mono" rows={8} style={{ width: "100%" }} value={flagsText} onChange={(e) => setFlagsText(e.target.value)} placeholder={'{\n  "DFIntTaskSchedulerTargetFps": "60"\n}'} />
                {flagsErr && <div className="bad">{flagsErr}</div>}
                <div className="row" style={{ marginTop: 6 }}><Btn sm kind="ghost" onClick={() => { setFlagsText(null); setFlagsErr(""); }}>Cancel</Btn></div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">Running clients: windows, sound, CPU, memory, network</div>
        <div className="card-b">
          <div className="hint">Applied to alt clients while they run, never to Main or Full quality accounts, and only to clients RAM can tie to an account. Everything is off until you turn it on.</div>
          <div>
            <PerfRow label="Minimize on launch" hint="Each alt client minimizes once it has joined a game, without stealing your focus.">
              <Switch checked={lim.minimize_on_launch} onChange={(c) => saveLimits({ minimize_on_launch: c })} />
            </PerfRow>
            <PerfRow label="Start clients tiny" hint="Each alt client's window shrinks to this size once it has joined a game (smaller than Roblox normally allows). A client you restore from minimized grows back.">
              <input className="input" type="number" min={160} max={1920} value={lim.tiny_width} onChange={(e) => saveLimits({ tiny_width: Number(e.target.value) || 320 })} /><span className="muted">×</span>
              <input className="input" type="number" min={120} max={1080} value={lim.tiny_height} onChange={(e) => saveLimits({ tiny_height: Number(e.target.value) || 240 })} /><span className="muted">px</span>
              <Switch checked={lim.tiny_on_launch} onChange={(c) => saveLimits({ tiny_on_launch: c })} />
            </PerfRow>
            <PerfRow label="Tile alt windows" hint="Each time an alt joins a game, every alt window is arranged in a grid on the main screen (Main and Full quality accounts are left where they are). Replaces Start clients tiny. Also in the status bar: Clients → Tile alt windows.">
              <Switch checked={lim.tile_on_launch} onChange={(c) => saveLimits({ tile_on_launch: c })} />
            </PerfRow>
            <PerfRow label="Mute clients on launch" hint="Each alt client is muted in the Windows volume mixer once it has joined a game. Unmute one there.">
              <Switch checked={lim.mute_on_launch} onChange={(c) => saveLimits({ mute_on_launch: c })} />
            </PerfRow>
            <PerfRow label="CPU limit in the background" hint="Caps each alt client that is not the window in front, as a share of the whole processor. The client in front runs free.">
              <Seg sm value={String(lim.cpu_limit_percent)} options={[["0", "Off"], ["50", "50%"], ["25", "25%"], ["10", "10%"], ["5", "5%"]]} onChange={(v) => saveLimits({ cpu_limit_percent: Number(v) })} />
            </PerfRow>
            <PerfRow label="Efficiency mode in the background" hint="Windows' efficiency mode (lower priority, power-saving cores) for alt clients that are not in front.">
              <Switch checked={lim.efficiency_mode} onChange={(c) => saveLimits({ efficiency_mode: c })} />
            </PerfRow>
            <PerfRow label="Trim memory" hint="Pages each alt client's memory out on a schedule; Windows brings back what the client still needs.">
              <Seg sm value={String(lim.trim_every_min)} options={[["0", "Off"], ["5", "5m"], ["15", "15m"], ["30", "30m"], ["60", "60m"]]} onChange={(v) => saveLimits({ trim_every_min: Number(v) })} />
            </PerfRow>
            <PerfRow label="Bandwidth limit" hint={`A Windows network policy for every Roblox client on this PC (Main included), in kilobits per second. Windows asks for administrator approval to set or remove it; it lasts until removed here or the PC restarts. ${lim.bandwidth_kbps ? `Now ${lim.bandwidth_kbps} kbit/s.` : "Now off."}`}>
              <input className="input" type="number" min={64} placeholder="kbit/s" value={bw} onChange={(e) => setBw(e.target.value)} />
              <Btn sm disabled={bwBusy || !(Number(bw) >= 64)} onClick={() => applyBandwidth(Number(bw))}>Apply…</Btn>
              <Btn sm disabled={bwBusy || !lim.bandwidth_kbps} onClick={() => applyBandwidth(0)}>Remove…</Btn>
            </PerfRow>
          </div>
        </div>
      </section>
      </Sec>

      <Sec id="security">
      <section className="card">
        <div className="card-h">Cookie vault</div>
        <div className="card-b">
          <div className="hint">
            {!v.configured ? (v.unreadable
                ? "A vault file is there but could not be read (it is damaged, or was made by a newer RAM). It was left alone, and no new vault is set up over it: update RAM, or restore a backup."
                : "Not set up. Stored cookies let RAM launch, check and open the browser as each account without signing in again.") :
              v.mode === "none" ? `Not protected: anything that can read RAM's folder can read ${v.cookies === 0 ? "every cookie you store" : v.cookies === 1 ? "the 1 stored cookie" : `all ${v.cookies} stored cookies`}.` :
              v.mode === "hello" ? `Locked to this PC with Windows Hello (TPM key), ${v.unlocked ? "unlocked" : "locked"} · ${v.cookies} cookie${v.cookies === 1 ? "" : "s"}.` :
              v.mode === "dpapi" ? `Windows account (DPAPI), ${v.unlocked ? "unlocked" : "locked"} · ${v.cookies} cookie${v.cookies === 1 ? "" : "s"}.` :
              `Master password (Argon2id + AES‑256‑GCM), ${v.unlocked ? "unlocked" : "locked"} · ${v.cookies} cookie${v.cookies === 1 ? "" : "s"}.`}
          </div>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {!v.configured && !v.unreadable && <Btn kind="primary" onClick={() => setDlg("setup")}>Set up vault…</Btn>}
            {v.mode === "none" && <Btn kind="primary" onClick={() => setDlg("setup")}>Protect it…</Btn>}
            {v.configured && !v.unlocked && (v.mode === "hello"
              ? <Btn kind="primary" disabled={helloBusy} onClick={unlockHello}>{helloBusy ? "Waiting for Windows Hello…" : "Unlock with Windows Hello"}</Btn>
              : <Btn kind="primary" onClick={onNeedUnlock}>Unlock</Btn>)}
            {v.configured && v.unlocked && v.mode !== "none" && <Btn onClick={async () => { await api.vaultLock(); await refresh(); }}>Lock</Btn>}
            {v.configured && v.mode === "password" && <Btn onClick={() => setDlg("change")}>Change password…</Btn>}
            {v.configured && v.mode !== "hello" && v.mode !== "none" && v.hello_key_supported && <Btn onClick={() => (v.unlocked ? setDlg("hello") : onNeedUnlock())}>Lock the vault to this PC with Windows Hello</Btn>}
            {v.configured && <Btn kind="danger" onClick={() => setDlg("removeVault")}>Remove vault…</Btn>}
          </div>
          {v.configured && (
            <>
              {(v.hello_available || v.mode === "password") && (
                <Toggle checked={settings.confirm_copy} onChange={(c) => saveSettings({ confirm_copy: c })}
                  label={v.hello_available ? "Ask for Windows Hello before copying a cookie or password" : "Ask for the master password before copying a cookie or password"}
                  hint={settings.confirm_copy
                    ? "Right-click → Copy asks every time, so nobody at your PC can take a cookie without your PIN."
                    : "Right-click → Copy puts it on the clipboard straight away."} />
              )}
              <div className="hint">
                {v.hello_available
                  ? "Backing up everything and exporting cookies always ask for Windows Hello first."
                  : v.mode === "password" ? "Backing up everything and exporting cookies always ask for the master password (Windows Hello is not set up on this PC)." : "Windows Hello is not set up on this PC, so backing up and exporting are not asked again."}
              </div>
              {v.mode === "hello" && (
                <Toggle checked={settings.hello_on_start} onChange={(c) => saveSettings({ hello_on_start: c })} label="Ask for Windows Hello when RAM starts"
                  hint={settings.hello_on_start
                    ? "RAM is blurred until you have entered your PIN, then launches never ask again."
                    : "The vault stays locked when RAM starts. Windows Hello asks the first time something needs your cookies: a launch, a sign-in check or copying one. Until then, in-game status and Robux are not refreshed."} />
              )}
              {v.mode === "hello" && <div className="hint">Unlocked once per start of RAM, or when first needed. Malware with administrator rights can get around it, and a Windows reinstall, a cleared TPM or a reset Windows Hello PIN makes the vault unopenable: keep a password backup (Data → Back up everything).</div>}
              {v.mode !== "hello" && v.mode !== "none" && v.hello_key_supported && <div className="hint">Locking it to this PC makes a copy of the vault useless elsewhere and stops other programs opening it without a Windows Hello prompt.</div>}
              {(v.mode === "password" || v.mode === "hello") && (
                <div className="kv">
                  <span>Lock after idle (minutes)</span>
                  <input className="input" type="number" min={0} max={1440} defaultValue={Math.round(v.auto_lock_secs / 60)} key={v.auto_lock_secs}
                    onBlur={(e) => api.vaultOptions(Math.max(0, Number(e.target.value) || 0) * 60, v.require_hello).then(refresh)} />
                </div>
              )}
            </>
          )}
        </div>
      </section>
      </Sec>

      <Sec id="data">
      <section className="card" data-tour="data">
        <div className="card-h">Data</div>
        <div className="card-b">
          <div className="row"><Btn onClick={() => setDlg("import")}>Import from AccountData.json…</Btn><Btn onClick={exportNow}>Export AccountData.json…</Btn></div>
          <Toggle checked={exportCookies} onChange={setExportCookies} label="Include cookies in the export (DPAPI-encrypted, this PC only)" />
          <div className="row"><Btn onClick={() => setDlg("backup")}>Back up everything…</Btn><Btn onClick={() => setDlg("restore")}>Restore from a backup…</Btn></div>
          <div className="hint">A backup is one file with your accounts, settings, cookies and saved passwords, encrypted with a password you choose. It works on any PC.</div>
          <div className="row"><Btn kind="ghost" onClick={() => api.openDataFolder().catch((e) => toast(String(e), "bad"))}>Open data folder</Btn><span className="hint ellipsis">{snap.data_dir}</span></div>
        </div>
      </section>
      </Sec>

      <Sec id="about">
      <section className="card">
        <div className="card-h">Updates and about</div>
        <div className="card-b">
          <div>RAM {snap.version}{update && update.state !== "dismissed" ? <> — <a href="#" onClick={(e) => { e.preventDefault(); onShowUpdate(); }}>{update.version} is available</a></> : null}</div>
          <Toggle checked={settings.check_updates} onChange={(c) => saveSettings({ check_updates: c })} label="Check for RAM updates" hint="Asks GitHub Releases after start and every 6 hours. A new version is announced when RAM starts and stays in the sidebar; it is never installed without your click, and its installer must carry RAM's release signature." />
          <div className="row"><Btn sm onClick={async () => { setCheckMsg("Checking…"); setCheckMsg(await checkForUpdate(true)); }}>Check now</Btn><span className="hint">{checkMsg}</span></div>
          <div className="row"><Btn sm kind="ghost" onClick={() => api.openUrl(`https://github.com/${snap.github_repo}/releases`).catch(() => {})}>Release notes on GitHub</Btn></div>
          <div className="hint">A rewrite of <b>Roblox Account Manager</b> by ic3w0lf22 (GPL‑3.0). Cookie check and performance model from RoALT (MIT); embedded-browser ideas from alyae (GPL‑3.0); layout cues from niccs' RAM v4 (GPL‑3.0). Not affiliated with Roblox Corporation. See NOTICE.md.</div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">Tutorial</div>
        <div className="card-b">
          <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
            <Btn onClick={onShowTour}><GraduationCap />Repeat the tutorial</Btn>
            <span className="hint">A one-minute tour of what RAM can do and where to find it. It changes nothing.</span>
          </div>
        </div>
      </section>
      </Sec>

      {dlg === "setup" && <VaultSetupDialog onClose={() => { setDlg(null); void refresh(); }} />}
      {dlg === "change" && <ChangePasswordDialog onClose={() => setDlg(null)} />}
      {dlg === "import" && <ImportDialog onClose={() => setDlg(null)} />}
      {dlg === "backup" && <BackupDialog onClose={() => setDlg(null)} />}
      {dlg === "hello" && <HelloSwitchDialog onClose={() => { setDlg(null); void refresh(); }} />}
      {exportPwDir && <MasterPasswordDialog title="Export cookies" onSubmit={async (pw) => { toast(await api.exportAccounts(exportPwDir, exportCookies, pw), "good"); }} onClose={() => setExportPwDir(null)} />}
      {dlg === "restore" && <RestoreDialog onClose={() => { setDlg(null); void refresh(); }} />}
      {dlg === "removeVault" && <ConfirmDialog danger title="Remove vault" text={`Delete the vault and all ${v.cookies} stored cookie(s) from this PC? This cannot be undone. Accounts stay in the list.`} onYes={async () => { await api.vaultRemove(); await refresh(); }} onClose={() => setDlg(null)} />}
    </div>
  );
}
