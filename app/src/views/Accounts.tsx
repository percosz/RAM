// The main screen: toolbar, account list, details pane, launch bar.

import { useEffect, useMemo, useRef, useState } from "react";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Plus, RefreshCw, Trash2, Globe, KeyRound, Star, Crown, Play, UserPlus, Search, Gauge, Copy, ClipboardPaste, FolderInput, ArrowDownAZ, Eye, EyeOff, MoreHorizontal, Square, XCircle, Bookmark, BookmarkPlus, BookmarkMinus, Check, CookingPot, Download, Users, Hash } from "lucide-react";
import { api, ago, signInLabel, type Account, type FollowPlan, type Game } from "../api";
import { Avatar, Btn, Field, Modal, Toggle, tone } from "../components";
import { ContextMenu, type MenuItem } from "../menu";
import { maskName, useApp } from "../store";
import { Splitter } from "../splitter";
import { AddAccountDialog, ConfirmDialog, ImportDialog, RevealCookieDialog } from "../dialogs";

const ROGUE_LINEAGE = 3016661674;

function matches(a: Account, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return [a.username, a.alias, a.display_name, a.group, a.notes, ...a.tags].some((v) => v.toLowerCase().includes(s));
}

/** Second line of a row: launch progress, else alias and description. */
function subtitle(a: Account, hide: boolean, ls?: { state: string; message: string }): string {
  if (ls && ls.state !== "Running" && ls.message) return ls.message;
  const parts = [maskName(a.alias.trim(), hide), a.notes.split(/\r?\n/)[0] ?? ""].map((s) => s.trim()).filter(Boolean);
  if (parts.length) return parts.join(" · ");
  if (!hide && a.display_name && a.display_name !== a.username) return a.display_name;
  return "";
}

/** Place-name lookup for the launch bar, debounced; the cache lives in the store. */
function usePlaceInfo(placeId: string): { state: "idle" | "loading" | "ok" | "unknown" | "error"; game: Game | null; error: string } {
  const [r, setR] = useState<{ state: "idle" | "loading" | "ok" | "unknown" | "error"; game: Game | null; error: string }>({ state: "idle", game: null, error: "" });
  useEffect(() => {
    const pid = Number(placeId.trim().match(/\d{3,}/)?.[0] ?? 0);
    if (!pid) { setR({ state: "idle", game: null, error: "" }); return; }
    let alive = true;
    setR((p) => ({ ...p, state: "loading" }));
    const t = window.setTimeout(async () => {
      try {
        const g = await api.placeInfo(pid);
        if (alive) setR(g ? { state: "ok", game: g, error: "" } : { state: "unknown", game: null, error: "" });
      } catch (e) {
        if (alive) setR({ state: "error", game: null, error: String(e) });
      }
    }, 450);
    return () => { alive = false; window.clearTimeout(t); };
  }, [placeId]);
  return r;
}

type Dialog =
  | null | { kind: "add" } | { kind: "import" }
  | { kind: "copyCookie"; id: number; what: "cookie" | "password" | "userpass" } | { kind: "remove"; ids: number[] } | { kind: "removeCookie"; id: number }
  | { kind: "newGroup"; ids: number[] }
  | { kind: "busy"; ids: number[]; busy: Array<{ id: number; where: string }>; go: (ids: number[]) => Promise<void> };

/** A launch-bar field as it was left (this PC only). */
function recall(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function keep(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* not remembered */ }
}

/** A small sign-in mark for the row: Valid, Invalid, or what Roblox wants. */
function SignInMark({ a }: { a: Account }) {
  if (a.checking) return <span className="mark muted" title="Checking the sign-in now"><i />Checking</span>;
  const t = tone(a.sign_in.state);
  const label = a.sign_in.state === "Verified" ? "Valid" : a.sign_in.state === "SignedOut" ? "Invalid" : signInLabel(a.sign_in.state);
  const title = a.sign_in.state === "Verified"
    ? `Signed in: the stored cookie works.${a.sign_in.last_check ? ` Checked ${ago(a.sign_in.last_check)}.` : ""}`
    : a.sign_in.detail || label;
  return <span className={`mark ${t}`} title={title}><i />{label}</span>;
}

/** The row's last column: in game, in Studio or online right now; empty otherwise (the details say when it was last online). */
function seen(a: Account): { text: string; cls: "" | "accent" | "warn" | "good"; title: string } {
  const p = a.presence;
  if (a.client === "Running") return { text: "in game", cls: "good", title: "In a game on this PC, in a client RAM is tracking." };
  if (p?.kind === "InGame") return { text: "in game", cls: "warn", title: `In a game right now${p.location ? ` (${p.location})` : ""}, but not in a client RAM is tracking: another device, or started outside RAM.` };
  if (p?.kind === "InStudio") return { text: "studio", cls: "warn", title: "In Roblox Studio right now." };
  if (p?.kind === "Online" || p?.kind === "Invisible") return { text: "online", cls: "accent", title: "Online on the website or in the app right now, not in a game." };
  const when = a.last_online ?? a.last_used;
  return {
    text: "", cls: "",
    title: when
      ? `Last seen online ${new Date(when * 1000).toLocaleString()}. Roblox no longer reports this, so RAM records it itself while it is running.`
      : "RAM has not seen this account online yet.",
  };
}

interface DragState { ids: number[]; startX: number; startY: number; active: boolean; over: number | null; after: boolean; }

/** Letters typed in the Username box before an account name is suggested. */
const FOLLOW_HINT_AFTER = 3;

export function AccountsView({ onNeedUnlock }: { onNeedUnlock: () => void }) {
  const { snap, accounts, selected, setSelected, toast, refresh, launchStatus, queue, nameOf, saveSettings } = useApp();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  // Kept across tab switches and restarts (this view is rebuilt each time
  // you come back to it).
  const [placeId, setPlaceId] = useState(() => recall("ram.place", String(ROGUE_LINEAGE)));
  const [jobId, setJobId] = useState(() => recall("ram.job", ""));
  const [follow, setFollow] = useState(() => recall("ram.follow", ""));
  // The Job ID box is hidden until wanted: most launches only need a place.
  const [jobOpen, setJobOpen] = useState(false);
  const showJob = jobOpen || !!jobId.trim();
  useEffect(() => { keep("ram.place", placeId); }, [placeId]);
  useEffect(() => { keep("ram.job", jobId); }, [jobId]);
  useEffect(() => { keep("ram.follow", follow); }, [follow]);
  const [menu, setMenu] = useState<null | { x: number; y: number; ids: number[] }>(null);
  const [moreMenu, setMoreMenu] = useState<null | { x: number; y: number }>(null);
  const [placesMenu, setPlacesMenu] = useState<null | { x: number; y: number }>(null);
  const [asking, setAsking] = useState(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const anchor = useRef<number | null>(null);
  const place = usePlaceInfo(placeId);
  const hide = !!snap?.settings.hide_usernames;

  const groups = useMemo(() => Array.from(new Set(accounts.map((a) => a.group).filter(Boolean))).sort((x, y) => x.localeCompare(y)), [accounts]);
  const visible = useMemo(() => accounts.filter((a) => matches(a, q) && (!group || a.group === group)), [accounts, q, group]);
  const grouped = useMemo(() => {
    const m = new Map<string, Account[]>();
    for (const a of visible) { const k = a.group || ""; if (!m.has(k)) m.set(k, []); m.get(k)!.push(a); }
    return [...m.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  }, [visible]);
  const one = selected.length === 1 ? accounts.find((a) => a.id === selected[0]) ?? null : null;
  const vaultUnlocked = !!snap?.vault.unlocked;
  const vaultConfigured = !!snap?.vault.configured;
  const includeMain = !!snap?.settings.include_main_in_batch;
  const selectable = useMemo(() => visible.filter((a) => includeMain || !a.is_main).map((a) => a.id), [visible, includeMain]);
  const allOn = selectable.length > 0 && selectable.every((id) => selected.includes(id));
  const someOn = selected.length > 0 && !allOn;

  // Dev hook for screenshots: RAM_START_DIALOG=add|import opens a dialog.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (d === "add" || d === "import") setDialog({ kind: d });
      if (d === "places") setPlacesMenu({ x: 212, y: 640 });
      if (d === "menu") { const first = document.querySelector<HTMLElement>(".acct"); if (first) { const id = Number(first.dataset.id); setSelected([id]); setMenu({ x: 430, y: 150, ids: [id] }); } }
    };
    window.addEventListener("ram-start-dialog", on);
    return () => window.removeEventListener("ram-start-dialog", on);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
      if (e.ctrlKey && e.key.toLowerCase() === "a") { e.preventDefault(); setSelected(selectable); }
      if (e.key === "Delete" && selected.length) setDialog({ kind: "remove", ids: selected });
      if (e.key === "Enter" && selected.length) void join();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectable, selected, placeId, jobId]);

  const select = (a: Account, e: React.MouseEvent) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const ids = visible.map((x) => x.id);
    if (e.shiftKey && anchor.current != null) {
      const i = ids.indexOf(anchor.current), j = ids.indexOf(a.id);
      if (i >= 0 && j >= 0) { const [s, t] = i < j ? [i, j] : [j, i]; setSelected(ids.slice(s, t + 1)); return; }
    }
    if (e.ctrlKey) { setSelected(selected.includes(a.id) ? selected.filter((x) => x !== a.id) : [...selected, a.id]); }
    else setSelected([a.id]);
    anchor.current = a.id;
  };
  const toggle = (a: Account) => {
    setSelected(selected.includes(a.id) ? selected.filter((x) => x !== a.id) : [...selected, a.id]);
    anchor.current = a.id;
  };
  const toggleAll = () => setSelected(allOn ? [] : selectable);
  const toggleGroup = (list: Account[]) => {
    const ids = list.filter((a) => includeMain || !a.is_main).map((a) => a.id);
    const on = ids.length > 0 && ids.every((id) => selected.includes(id));
    setSelected(on ? selected.filter((id) => !ids.includes(id)) : Array.from(new Set([...selected, ...ids])));
  };

  const needCookieVault = (): boolean => {
    if (!vaultConfigured) { toast("Set up the cookie vault in Settings → Security first.", "warn"); return true; }
    if (!vaultUnlocked) { onNeedUnlock(); return true; }
    return false;
  };

  // Before a launch: ask Roblox, right now, whether any of these accounts is
  // already in a game (here or anywhere else), and let the user decide.
  // Launching signs the account in again and ends the other session.
  const guarded = async (ids: number[], go: (ids: number[]) => Promise<void>) => {
    if (asking) return;
    const here = accounts.filter((a) => ids.includes(a.id) && a.client === "Running").map((a) => ({ id: a.id, where: "on this PC" }));
    let elsewhere: Array<{ id: number; where: string }> = [];
    setAsking(true);
    try {
      elsewhere = (await api.presenceCheck(ids))
        .filter((p) => p.kind === "InGame" && !here.some((h) => h.id === p.id))
        .map((p) => ({ id: p.id, where: p.location ? `${p.location}, on another device or outside RAM` : "on another device or outside RAM" }));
    } catch { /* no answer from Roblox: do not hold the launch up */ }
    finally { setAsking(false); }
    const busy = [...here, ...elsewhere];
    if (!busy.length) { await go(ids); return; }
    setDialog({ kind: "busy", ids, busy, go });
  };
  const join = async (ids: number[] = selected) => {
    if (!ids.length) { toast("Select an account to launch.", "warn"); return; }
    const pid = Number(placeId.trim().match(/\d{3,}/)?.[0] ?? 0);
    if (!pid) { toast("Enter a place ID.", "warn"); return; }
    if (needCookieVault()) return;
    const job = jobId.trim() || null;
    await guarded(ids, async (list) => { try { await api.launch(list, pid, job); } catch (e) { toast(String(e), "bad"); } });
  };
  // Follow asks Roblox first (as each selected account) whether the user is
  // in a game that account may join, so Roblox never opens just to say the
  // user has left.
  const doFollow = async () => {
    if (asking) return;
    if (!selected.length) { toast("Select an account to launch.", "warn"); return; }
    if (!follow.trim()) { toast("Enter a username or user ID to follow.", "warn"); return; }
    if (needCookieVault()) return;
    setAsking(true);
    let plan: FollowPlan;
    try { plan = await api.followCheck(selected, follow); }
    catch (e) { toast(String(e), "bad"); return; }
    finally { setAsking(false); }
    if (plan.skipped.length) {
      const names = plan.skipped.map((id) => accounts.find((a) => a.id === id)).filter(Boolean).map((a) => nameOf(a!.username));
      const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
      toast(`${nameOf(plan.name)}'s joins are off for ${list}, so ${plan.skipped.length === 1 ? "it was" : "they were"} not launched.`, "warn");
    }
    if (!plan.ok.length) return;
    await guarded(plan.ok, async (list) => { try { await api.follow(list, plan.user_id, plan.name); } catch (e) { toast(String(e), "bad"); } });
  };

  // Tab completes the Username box with one of your own accounts: the rest
  // of the name shows faintly after what you typed. Accounts in a game come
  // first (only those can be followed). Off while names are hidden.
  const [hintOff, setHintOff] = useState("");
  const followHint = useMemo(() => {
    const t = follow;
    if (hide || t.length < FOLLOW_HINT_AFTER || t !== t.trim() || hintOff === t) return "";
    const low = t.toLowerCase();
    if (accounts.some((a) => a.username.toLowerCase() === low)) return "";
    const playing = (a: Account) => a.client === "Running" || a.presence?.kind === "InGame";
    const hit = accounts
      .filter((a) => a.username.toLowerCase().startsWith(low))
      .sort((x, y) => Number(selected.includes(x.id)) - Number(selected.includes(y.id)) || Number(playing(y)) - Number(playing(x)) || x.username.length - y.username.length || x.username.localeCompare(y.username))[0];
    return hit ? hit.username : "";
  }, [follow, accounts, hide, hintOff, selected]);
  const followKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    if (followHint && (e.key === "Tab" || (e.key === "ArrowRight" && atEnd))) { e.preventDefault(); setFollow(followHint); return; }
    if (followHint && e.key === "Escape") { e.preventDefault(); setHintOff(follow); return; }
    if (e.key === "Enter") void doFollow();
  };
  const openBrowser = async (id: number) => {
    try { const note = await api.openBrowser(id); if (note) toast(note); } catch (e) { toast(String(e), "bad"); }
  };
  const check = async (ids: number[]) => {
    if (!ids.length) return;
    if (!vaultUnlocked && vaultConfigured) { onNeedUnlock(); return; }
    try { await api.checkAccounts(ids); } catch (e) { toast(String(e), "bad"); }
  };
  const remove = async (ids: number[]) => {
    try { await api.removeAccounts(ids); setSelected([]); await refresh(); toast(`Removed ${ids.length} account${ids.length === 1 ? "" : "s"}.`); } catch (e) { toast(String(e), "bad"); }
  };
  const copy = async (text: string, what: string) => {
    try { await writeText(text); toast(`${what} copied.`, "good"); } catch (e) { toast(String(e), "bad"); }
  };
  const copyCookie = async (id: number, what: "cookie" | "password" | "userpass" = "cookie") => {
    if (needCookieVault()) return;
    try {
      const c = await api.cookieReveal(id, undefined, what);
      await writeText(c);
      toast(what === "cookie" ? "Cookie copied. Anyone with it can sign in as this account; clear your clipboard when done." : what === "password" ? "Password copied. Clear your clipboard when done." : "username:password copied. Clear your clipboard when done.", "warn");
    } catch (e) {
      const t = String(e);
      if (t.includes("PASSWORD_REQUIRED")) setDialog({ kind: "copyCookie", id, what });
      else if (!t.includes("Cancelled")) toast(t, "bad");
    }
  };
  const pasteCookie = async (id: number) => {
    if (needCookieVault()) return;
    try {
      const text = await readText();
      const who = await api.cookieSet(id, text ?? "");
      toast(`Cookie stored for ${nameOf(who)}. Checking…`, "good");
    } catch (e) { toast(String(e), "bad"); }
  };
  const setGroupOf = async (ids: number[], g: string) => {
    try { for (const id of ids) await api.updateAccount({ id, group: g }); await refresh(); } catch (e) { toast(String(e), "bad"); }
  };
  const sortAlpha = async () => {
    const ids = [...accounts].sort((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: "base" })).map((a) => a.id);
    try { await api.reorderAccounts(ids); await refresh(); toast("Sorted by username."); } catch (e) { toast(String(e), "bad"); }
  };

  // ---- drag to reorder -----------------------------------------------------
  const applyDrop = async (d: DragState) => {
    if (d.over == null || d.ids.includes(d.over)) return;
    const order = accounts.map((a) => a.id);
    const moving = order.filter((id) => d.ids.includes(id));
    const rest = order.filter((id) => !d.ids.includes(id));
    const at = rest.indexOf(d.over) + (d.after ? 1 : 0);
    const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
    const target = accounts.find((a) => a.id === d.over);
    try {
      await api.reorderAccounts(next);
      // Dropping into another group moves the accounts there too.
      if (target) for (const id of moving) { const a = accounts.find((x) => x.id === id); if (a && a.group !== target.group) await api.updateAccount({ id, group: target.group }); }
      await refresh();
    } catch (e) { toast(String(e), "bad"); }
  };
  const onRowPointerDown = (a: Account, e: React.PointerEvent) => {
    if (e.button !== 0 || q || (e.target as HTMLElement).closest(".check")) return;
    const ids = selected.includes(a.id) && selected.length > 1 ? selected : [a.id];
    dragRef.current = { ids, startX: e.clientX, startY: e.clientY, active: false, over: null, after: false };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      if (!d.active && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < 7) return;
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>(".acct");
      const over = el ? Number(el.dataset.id) : null;
      const after = el ? ev.clientY > el.getBoundingClientRect().top + el.offsetHeight / 2 : false;
      dragRef.current = { ...d, active: true, over, after };
      setDrag(dragRef.current);
      // Scroll the list when the pointer nears its edges.
      const list = document.querySelector<HTMLElement>(".accounts .list");
      if (list) { const r = list.getBoundingClientRect(); if (ev.clientY < r.top + 28) list.scrollTop -= 14; else if (ev.clientY > r.bottom - 28) list.scrollTop += 14; }
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      const d = dragRef.current; dragRef.current = null; setDrag(null);
      if (d?.active) { suppressClick.current = true; window.setTimeout(() => { suppressClick.current = false; }, 0); void applyDrop(d); }
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };

  // ---- right-click menu ------------------------------------------------------
  const openMenu = (a: Account, e: React.MouseEvent) => {
    e.preventDefault();
    const ids = selected.includes(a.id) ? selected : [a.id];
    if (!selected.includes(a.id)) setSelected([a.id]);
    setMenu({ x: e.clientX, y: e.clientY, ids });
  };
  const closeClients = async (ids: number[]) => {
    try { const n = await api.clientsClose(ids); toast(n ? `Asked ${n} client${n === 1 ? "" : "s"} to close.` : "No client of these accounts is open."); }
    catch (e) { toast(String(e), "bad"); }
  };
  const stopAll = async () => { try { await api.launchStop(); } catch (e) { toast(String(e), "bad"); } };
  const menuItems = (ids: number[]): MenuItem[] => {
    const list = accounts.filter((a) => ids.includes(a.id));
    const a = list.length === 1 ? list[0]! : null;
    const n = list.length;
    const copySub: MenuItem[] = a ? [
      { label: "Username", onClick: () => copy(a.username, "Username") },
      ...(a.alias ? [{ label: "Alias", onClick: () => copy(a.alias, "Alias") }] : []),
      { label: "User ID", disabled: !a.roblox_user_id, onClick: () => copy(String(a.roblox_user_id), "User ID") },
      { label: "Profile link", disabled: !a.roblox_user_id, onClick: () => copy(`https://www.roblox.com/users/${a.roblox_user_id}/profile`, "Profile link") },
      { sep: true },
      { label: "Cookie", icon: <KeyRound />, disabled: !a.has_cookie, onClick: () => copyCookie(a.id) },
      { label: "Password", icon: <KeyRound />, disabled: !a.has_password, hint: a.has_password ? undefined : "added by cookie", onClick: () => copyCookie(a.id, "password") },
      { label: "username:password", icon: <KeyRound />, disabled: !a.has_password, onClick: () => copyCookie(a.id, "userpass") },
    ] : [
      { label: "Usernames", onClick: () => copy(list.map((x) => x.username).join("\n"), `${n} usernames`) },
      { label: "User IDs", onClick: () => copy(list.map((x) => x.roblox_user_id ?? "").filter(Boolean).join("\n"), "User IDs") },
    ];
    return [
      { label: n > 1 ? `Join Server (${n})` : "Join Server", icon: <Play />, onClick: () => join(ids) },
      { label: "Open Browser", icon: <Globe />, disabled: !a, onClick: () => a && openBrowser(a.id) },
      { label: n > 1 ? `Check sign-in (${n})` : "Check sign-in", icon: <RefreshCw />, onClick: () => check(ids) },
      ...(list.some((x) => x.client === "Running") ? [{ label: n > 1 ? "Close their clients" : "Close client", icon: <XCircle />, onClick: () => void closeClients(ids) }] : []),
      { sep: true },
      { label: "Copy", icon: <Copy />, sub: copySub },
      { label: "Paste cookie", icon: <ClipboardPaste />, disabled: !a, hint: a ? undefined : "one account", onClick: () => a && pasteCookie(a.id) },
      { sep: true },
      ...(a ? [
        { label: a.is_main ? "Unset Main" : "Set as Main", icon: <Crown />, onClick: async () => { await api.setMain(a.is_main ? null : a.id); await refresh(); } },
        { label: a.favorite ? "Remove favorite" : "Favorite", icon: <Star />, onClick: async () => { await api.updateAccount({ id: a.id, favorite: !a.favorite }); await refresh(); } },
        { label: a.full_quality ? "Use performance settings" : "Full quality", icon: <Gauge />, disabled: a.is_main, onClick: async () => { await api.updateAccount({ id: a.id, full_quality: !a.full_quality }); await refresh(); } },
      ] as MenuItem[] : []),
      { label: "Groups", icon: <FolderInput />, sub: [
        { label: "New group…", onClick: () => setDialog({ kind: "newGroup", ids }) },
        ...(groups.length ? [{ sep: true }] : []),
        ...groups.map((g) => ({ label: `Move to ${g}`, onClick: () => setGroupOf(ids, g) })),
        { sep: true },
        { label: "No group", onClick: () => setGroupOf(ids, "") },
      ] },
      { label: "Sort all by username", icon: <ArrowDownAZ />, onClick: sortAlpha },
      { sep: true },
      { label: "Remove cookie", icon: <CookingPot />, disabled: !a || !a.has_cookie, onClick: () => a && setDialog({ kind: "removeCookie", id: a.id }) },
      { label: n > 1 ? `Remove ${n} accounts` : "Remove account", icon: <Trash2 />, danger: true, onClick: () => setDialog({ kind: "remove", ids }) },
    ];
  };

  // Saved places: the pinned entries of the place list, picked from a menu.
  const currentPlace = Number(placeId.trim().match(/\d{3,}/)?.[0] ?? 0);
  const savedPlaces = (snap?.games ?? []).filter((g) => g.pinned);
  const savedHere = savedPlaces.find((g) => g.place_id === currentPlace);
  const pinPlace = async (id: number, on: boolean) => {
    try { await api.placePin(id, on); await refresh(); toast(on ? "Place saved." : "Place removed from the list.", "good"); }
    catch (e) { toast(String(e), "bad"); }
  };
  const placeItems: MenuItem[] = [
    ...savedPlaces.map((g): MenuItem => ({ label: g.name || `Place ${g.place_id}`, hint: String(g.place_id), icon: g.place_id === currentPlace ? <Check /> : undefined, onClick: () => setPlaceId(String(g.place_id)) })),
    { sep: true },
    savedHere
      ? { label: "Remove this place from the list", icon: <BookmarkMinus />, disabled: savedHere.builtin, onClick: () => pinPlace(currentPlace, false) }
      : { label: place.state === "ok" ? `Save "${place.game!.name}"` : "Save this place", icon: <BookmarkPlus />, disabled: !currentPlace || place.state !== "ok", onClick: () => pinPlace(currentPlace, true) },
  ];

  const placeHint = (() => {
    switch (place.state) {
      case "loading": return <span className="muted">Looking up the place…</span>;
      case "ok": return <span><b>{place.game!.name}</b>{place.game!.creator ? <span className="muted"> · by {place.game!.creator}</span> : null}</span>;
      case "unknown": return <span className="bad">No Roblox place has that ID.</span>;
      case "error": return <span className="warn" title={place.error}>Could not look up the place right now.</span>;
      default: return <span className="muted">Type a place ID or paste a game link.</span>;
    }
  })();

  // Menus and dialogs.
  const overlays = (
    <>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.ids)} onClose={() => setMenu(null)} />}
      {dialog?.kind === "busy" && (() => {
        const d = dialog;
        const rest = d.ids.filter((id) => !d.busy.some((b) => b.id === id));
        const one = d.busy.length === 1;
        return (
          <Modal title={one ? "This account is in a game" : `${d.busy.length} accounts are in a game`} onClose={() => setDialog(null)}
            footer={<>
              <Btn onClick={() => setDialog(null)}>Cancel</Btn>
              {rest.length > 0 && <Btn onClick={() => { setDialog(null); void d.go(rest); }}>Skip {one ? "it" : "them"}, launch the other {rest.length}</Btn>}
              <Btn kind="primary" onClick={() => { setDialog(null); void d.go(d.ids); }}>Launch anyway</Btn>
            </>}>
            <p style={{ margin: 0 }}>{one ? "This account is" : "These accounts are"} being played right now:</p>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>
              {d.busy.map((b) => <li key={b.id}><b>{nameOf(accounts.find((a) => a.id === b.id)?.username ?? "")}</b> <span className="muted">· {b.where}</span></li>)}
            </ul>
            <p className="muted" style={{ margin: 0 }}>Launching {one ? "it" : "them"} here signs the account in again, and Roblox disconnects the session that is already playing.</p>
          </Modal>
        );
      })()}
      {placesMenu && <ContextMenu x={placesMenu.x} y={placesMenu.y} items={placeItems} onClose={() => setPlacesMenu(null)} />}
      {moreMenu && <ContextMenu x={moreMenu.x} y={moreMenu.y} onClose={() => setMoreMenu(null)} items={[
        { label: selected.length ? `Check sign-in (${selected.length} selected)` : "Check all sign-ins", icon: <RefreshCw />, onClick: () => check(selected.length ? selected : accounts.map((a) => a.id)) },
        { sep: true },
        { label: hide ? "Show names" : "Hide names", icon: hide ? <Eye /> : <EyeOff />, hint: "for screenshots", onClick: () => void saveSettings({ hide_usernames: !hide }) },
        { label: "Sort all by username", icon: <ArrowDownAZ />, onClick: sortAlpha },
      ]} />}
      {dialog?.kind === "add" && <AddAccountDialog onClose={() => setDialog(null)} onImport={() => setDialog({ kind: "import" })} />}
      {dialog?.kind === "import" && <ImportDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "copyCookie" && <RevealCookieDialog id={dialog.id} what={dialog.what} name={nameOf(accounts.find((a) => a.id === dialog.id)?.username ?? "")} needPassword onClose={() => setDialog(null)} />}
      {dialog?.kind === "newGroup" && <NewGroupDialog onClose={() => setDialog(null)} onCreate={(g) => setGroupOf(dialog.ids, g)} />}
      {dialog?.kind === "remove" && <ConfirmDialog danger title="Remove account" text={`Remove ${dialog.ids.length === 1 ? nameOf(accounts.find((a) => a.id === dialog.ids[0])?.username ?? "") : dialog.ids.length + " accounts"} from RAM? Any stored cookie is deleted from this PC; the Roblox account itself is not affected.`} onYes={() => remove(dialog.ids)} onClose={() => setDialog(null)} />}
      {dialog?.kind === "removeCookie" && <ConfirmDialog danger title="Remove cookie" text="Delete the stored cookie for this account? The account stays in the list." onYes={async () => { await api.cookieRemove(dialog.id); await refresh(); }} onClose={() => setDialog(null)} />}
    </>
  );

  return (
    <div className={`accounts ${drag?.active ? "dragging" : ""}`}>
      <div className="toolbar">
        <label className="check all" title={allOn ? "Clear selection" : "Select all shown accounts"}>
          <input type="checkbox" checked={allOn} ref={(el) => { if (el) el.indeterminate = someOn; }} onChange={toggleAll} />
          <span className="box" />
        </label>
        <div className="row grow" style={{ position: "relative" }}>
          <Search style={{ position: "absolute", left: 10, width: 15, height: 15, color: "var(--muted)", pointerEvents: "none" }} />
          <input className="input grow" style={{ paddingLeft: 32 }} placeholder="Filter accounts…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {groups.length > 0 && (
          <select className="select" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All groups ({accounts.length})</option>
            {groups.map((g) => <option key={g} value={g}>{g} ({accounts.filter((a) => a.group === g).length})</option>)}
          </select>
        )}
        <Btn icon data-tour="more" title="More: check sign-ins, import, hide names" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMoreMenu({ x: r.right - 220, y: r.bottom + 4 }); }}><MoreHorizontal /></Btn>
        <Btn data-tour="add" kind="primary" onClick={() => setDialog({ kind: "add" })}><Plus />Add</Btn>
      </div>

      <div className="list" data-tour="list">
        {accounts.length === 0 ? (
          <div className="empty"><div className="welcome">
            <span className="welcome-ic"><Users /></span>
            <b>No accounts yet</b>
            <span className="muted">Sign in with Roblox, paste a cookie, or bring everything over from Roblox Account Manager.</span>
            <div className="row" style={{ justifyContent: "center", gap: 8, marginTop: 6 }}>
              <Btn kind="primary" onClick={() => setDialog({ kind: "add" })}><Plus />Add an account</Btn>
              <Btn onClick={() => setDialog({ kind: "import" })}><Download />Import from Roblox Account Manager</Btn>
            </div>
          </div></div>
        ) : visible.length === 0 ? (
          <div className="empty"><div>No accounts match.</div></div>
        ) : grouped.map(([g, list]) => {
          const gIds = list.filter((a) => includeMain || !a.is_main).map((a) => a.id);
          const gOn = gIds.length > 0 && gIds.every((id) => selected.includes(id));
          return (
            <div key={g || "__none"}>
              {(groups.length > 0) && (
                <div className="group-h">
                  <label className="check" title={gOn ? "Deselect this group" : "Select this group"}>
                    <input type="checkbox" checked={gOn} onChange={() => toggleGroup(list)} />
                    <span className="box" />
                  </label>
                  {g || "No group"} <span className="count">{list.length}</span>
                </div>
              )}
              {list.map((a) => {
                const ls = launchStatus[a.id];
                const sub = subtitle(a, hide, ls);
                const on = selected.includes(a.id);
                const dropCls = drag?.active && drag.over === a.id && !drag.ids.includes(a.id) ? (drag.after ? "drop-after" : "drop-before") : "";
                const moving = drag?.active && drag.ids.includes(a.id);
                return (
                  <div key={a.id} data-id={a.id} className={`acct ${on ? "selected" : ""} ${dropCls} ${moving ? "moving" : ""}`}
                    onClick={(e) => select(a, e)} onDoubleClick={() => { setSelected([a.id]); void join([a.id]); }}
                    onContextMenu={(e) => openMenu(a, e)} onPointerDown={(e) => onRowPointerDown(a, e)}>
                    <label className="check" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={on} onChange={() => toggle(a)} />
                      <span className="box" />
                    </label>
                    <span className="av-wrap" title={seen(a).cls ? seen(a).title : undefined}>
                      <Avatar name={hide ? a.username.slice(0, 1) : a.username} seed={a.id} src={hide ? null : a.avatar_url} />
                      {seen(a).cls && <i className={`presence-dot ${seen(a).cls}`} />}
                    </span>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="name ellipsis">{nameOf(a.username)}{a.is_main && <span className="main-tag">MAIN</span>}{a.favorite && <Star style={{ width: 12, height: 12, marginLeft: 6, color: "var(--warn)", verticalAlign: "-1px" }} />}{a.full_quality && !a.is_main && <Gauge style={{ width: 12, height: 12, marginLeft: 6, color: "var(--muted)", verticalAlign: "-1px" }} />}</div>
                      <div className={`sub ellipsis ${ls?.state === "Failed" ? "bad" : ""}`} title={sub}>{sub}</div>
                    </div>
                    <div><SignInMark a={a} /></div>
                    <div className="right" title={seen(a).title}>{seen(a).cls ? <span className={seen(a).cls}>{seen(a).text}</span> : seen(a).text}</div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <Splitter kind="details" />
      <aside className="details" data-tour="details">
        {one ? (
          <Details a={one} onOpenBrowser={() => openBrowser(one.id)} onCheck={() => check([one.id])} onClose={() => void closeClients([one.id])} />
        ) : (
          <div className="empty"><div>{accounts.length === 0 ? <span className="muted">The account you select shows here.</span> : selected.length > 1 ? <><b>{selected.length} accounts selected</b><br /><span className="muted">Join Server launches them one by one{snap?.settings.launch_spacing_secs ? `, ${snap.settings.launch_spacing_secs}s apart` : ""}. Right-click for more.</span><br /><br /><Btn sm onClick={() => check(selected)}><RefreshCw />Check selected</Btn></> : <>Select an account to see its details.<br /><span className="muted">Tick boxes pick several; drag rows to reorder; right-click for actions.</span></>}</div></div>
        )}
      </aside>

      <div className="launchbar" data-tour="launch">
        <div className="lgroup">
          <div className="input igroup">
          <Btn icon title="Saved places" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPlacesMenu({ x: r.left, y: r.top - 6 }); }}><Bookmark /></Btn>
          <input className="input place mono" placeholder="Place ID" value={placeId} onChange={(e) => setPlaceId(e.target.value)} onKeyDown={(e) => e.key === "Enter" && join()} title="Place ID or game link" />
          {showJob
            ? <input className="input job mono" placeholder="Job ID" autoFocus={jobOpen && !jobId} value={jobId} onChange={(e) => setJobId(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void join(); if (e.key === "Escape") { setJobId(""); setJobOpen(false); } }} onBlur={() => { if (!jobId.trim() && document.hasFocus()) setJobOpen(false); }} title="Join this exact server. Leave empty for any server of the place." />
            : <Btn icon onClick={() => setJobOpen(true)} title="Join a specific server (Job ID)"><Hash /></Btn>}
          </div>
          <Btn kind="primary" onClick={() => join()} disabled={!selected.length || place.state === "unknown" || asking} title={selected.length ? `Launch ${selected.length} selected` : "Select accounts to launch"}><Play />Join Server</Btn>
        </div>
        <div className="lgroup">
          <span className="ac-wrap">
            <input className="input user" placeholder="Username or user ID" value={follow} onChange={(e) => setFollow(e.target.value)} onKeyDown={followKey} onBlur={() => setHintOff("")} spellCheck={false} autoComplete="off"
              title={followHint ? `Tab completes ${followHint}` : "A Roblox username, user ID or profile link. Tab completes one of your accounts."} />
            {followHint && <span className="ac-ghost" aria-hidden><span className="ac-typed">{follow}</span>{followHint.slice(follow.length)}<kbd>Tab</kbd></span>}
          </span>
          <Btn onClick={doFollow} disabled={!selected.length || asking} title="Join the game this user is in. RAM checks first that they are in a game your accounts may join."><UserPlus />Follow</Btn>
        </div>
        {queue ? (
          <div className="lqueue" data-tour="queue">
            <span className="lq-count"><b>{queue.done >= queue.total ? queue.total : Math.max(1, queue.started)}</b>/{queue.total}</span>
            <span className="lq-bar"><i style={{ width: `${Math.round((100 * (queue.done >= queue.total ? queue.total : queue.started)) / Math.max(1, queue.total))}%` }} /></span>
            <span className={`ellipsis ${queue.waiting ? "warn" : "muted"}`} title={queue.waiting || undefined}>
              {queue.done >= queue.total ? "All launched" : queue.waiting || (queue.current ? `Launching ${nameOf(queue.current)}…` : "Starting…")}
            </span>
            {queue.done < queue.total && <Btn sm kind="danger" onClick={() => void stopAll()} title="Stop every launch that has not started its client yet"><Square />Stop all</Btn>}
          </div>
        ) : (
          <div className="lhint">{placeHint}{selected.length > 0 && <span className="muted"> · {selected.length} selected</span>}</div>
        )}
      </div>

      {overlays}
    </div>
  );
}

function NewGroupDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState("");
  const go = () => { if (name.trim()) { onCreate(name.trim()); onClose(); } };
  return (
    <Modal title="New group" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={go} disabled={!name.trim()}>Move</Btn></>}>
      <Field label="Group name"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="e.g. Healers" /></Field>
    </Modal>
  );
}

function Details({ a, onOpenBrowser, onCheck, onClose }: { a: Account; onOpenBrowser: () => void; onCheck: () => void; onClose: () => void }) {
  const { refresh, toast, snap, nameOf } = useApp();
  const [alias, setAlias] = useState(a.alias);
  const [notes, setNotes] = useState(a.notes);
  const [grp, setGrp] = useState(a.group);
  const [fps, setFps] = useState(a.fps_cap == null ? "" : String(a.fps_cap));
  useEffect(() => { setAlias(a.alias); setNotes(a.notes); setGrp(a.group); setFps(a.fps_cap == null ? "" : String(a.fps_cap)); }, [a.id, a.alias, a.notes, a.group, a.fps_cap]);
  const save = async (patch: Parameters<typeof api.updateAccount>[0]) => { try { await api.updateAccount(patch); await refresh(); } catch (e) { toast(String(e), "bad"); } };
  const t = tone(a.sign_in.state);
  const perfOn = !!snap?.graphics.enabled;
  const hide = !!snap?.settings.hide_usernames;
  const browserName = snap?.browser_name || "browser";
  return (
    <>
      <div className="head">
        <Avatar lg name={hide ? a.username.slice(0, 1) : a.username} seed={a.id} src={hide ? null : a.avatar_url} />
        <div className="t grow">
          <b className="ellipsis">{nameOf(a.username)}</b>
          <span className="ellipsis">{!hide && a.display_name && a.display_name !== a.username ? `${a.display_name} · ` : ""}{hide ? "ID hidden" : a.roblox_user_id ? `ID ${a.roblox_user_id}` : "ID unknown"}</span>
        </div>
      </div>
      <div className="chips">
        <span className={`badge ${t}`} title={a.sign_in.detail}><span className="dot" />{a.checking ? "Checking…" : signInLabel(a.sign_in.state)}{a.sign_in.last_check && !a.checking ? ` · checked ${ago(a.sign_in.last_check)}${ago(a.sign_in.last_check) === "now" ? "" : " ago"}` : ""}</span>
        {a.robux != null && <span className="badge accent">R$ {hide ? "•••" : a.robux.toLocaleString()}</span>}
        {a.premium && <span className="badge warn">Premium</span>}
        {a.client === "Running" ? <span className="badge good" title={seen(a).title}>In game here</span>
          : a.presence?.kind === "InGame" ? <span className="badge warn" title={seen(a).title}>In game elsewhere{a.presence.location ? ` · ${a.presence.location}` : ""}</span>
          : a.presence?.kind === "InStudio" ? <span className="badge warn" title={seen(a).title}>In Studio</span>
          : a.presence?.kind === "Online" || a.presence?.kind === "Invisible" ? <span className="badge accent" title={seen(a).title}>Online</span>
          : (a.last_online ?? a.last_used) ? <span className="badge muted" title={seen(a).title}>last online {ago(a.last_online ?? a.last_used)}{ago(a.last_online ?? a.last_used) === "now" ? "" : " ago"}</span> : null}
        {!a.has_cookie ? <span className="badge muted">no cookie</span>
          : a.has_password ? <span className="badge muted" title="Signed in with username and password. The password is saved in the vault, so both it and the cookie can be copied (right-click → Copy)."><KeyRound style={{ width: 11, height: 11 }} />login + password</span>
          : a.method === "Login" ? <span className="badge muted" title="Signed in through the browser. Only the session cookie is stored; no password was saved."><KeyRound style={{ width: 11, height: 11 }} />browser sign-in</span>
          : <span className="badge muted" title="Added from a cookie. Only the session cookie is stored; there is no password to copy."><KeyRound style={{ width: 11, height: 11 }} />cookie only</span>}
      </div>

      <div className="actions">
        <Btn kind="primary" onClick={onOpenBrowser} title={`Open roblox.com in ${browserName}, signed in as this account (its own profile). A sign-in done there is saved automatically.`}><Globe />Open Browser</Btn>
        {a.client === "Running"
          ? <Btn onClick={onClose} title="Close this account's Roblox client (like clicking X). It is not rejoined."><XCircle />Close client</Btn>
          : <Btn onClick={onCheck} disabled={a.checking}><RefreshCw />Check</Btn>}
      </div>

      {/* Saved when the field loses focus, or on Enter. */}
      <Field label="Alias">
        <input className={`input ${hide ? "masked" : ""}`} value={alias} onChange={(e) => setAlias(e.target.value)} onBlur={() => alias !== a.alias && save({ id: a.id, alias })} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} placeholder="A name only you see" />
      </Field>
      <Field label="Description">
        <textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== a.notes && save({ id: a.id, notes })} placeholder="Notes…" />
      </Field>
      <Toggle checked={a.is_main} onChange={async (v) => { await api.setMain(v ? a.id : null); await refresh(); }} label="Main account" hint="Left out of Select All, and never given the performance settings." />
      <details className="more">
        <summary>More for this account</summary>
        <div>
      <Field label="Group">
        <input className="input" value={grp} onChange={(e) => setGrp(e.target.value)} onBlur={() => grp !== a.group && save({ id: a.id, group: grp })} onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} placeholder="e.g. Farm" />
      </Field>
      <Toggle checked={a.favorite} onChange={(v) => save({ id: a.id, favorite: v })} label="Favorite" />
      {!a.is_main && (
        <>
          <Toggle checked={a.full_quality} onChange={(v) => save({ id: a.id, full_quality: v })} label="Full quality" hint={perfOn ? "Keeps the user's own graphics for this account; the FPS cap still applies." : "Performance settings are off (Settings → Performance), so this changes nothing yet."} />
          <Field label="FPS cap for this account" hint={perfOn ? "Blank uses the global cap." : "Takes effect when performance settings are on."}>
            <input className="input" style={{ maxWidth: 110 }} type="number" min={5} max={360} placeholder="global" value={fps} onChange={(e) => setFps(e.target.value)}
              onBlur={() => (fps.trim() ? Number(fps) : null) !== a.fps_cap && save({ id: a.id, fps_cap: fps.trim() ? Math.max(5, Math.min(360, Number(fps))) : null, clear_fps_cap: !fps.trim() })}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()} />
          </Field>
        </>
      )}
        </div>
      </details>
    </>
  );
}
