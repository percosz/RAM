//! Shapes sent to the front-end.

use crate::state::AppState;
use ram_core::model::{AccountId, Game, Settings, SignInRecord};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Clone)]
pub struct AccountView {
    pub id: AccountId,
    pub username: String,
    pub alias: String,
    pub display_name: String,
    pub group: String,
    pub tags: Vec<String>,
    pub notes: String,
    pub favorite: bool,
    pub is_main: bool,
    pub roblox_user_id: Option<u64>,
    pub user_id_confirmed: bool,
    pub sign_in: SignInRecord,
    pub has_cookie: bool,
    pub checking: bool,
    pub last_used: Option<i64>,
    /// When RAM last saw the account online (presence, or a client here).
    pub last_online: Option<i64>,
    /// Roblox's answer about the account right now, when there is one.
    pub presence: Option<crate::cmd_presence::PresenceView>,
    pub robux: Option<i64>,
    pub premium: Option<bool>,
    pub avatar_url: Option<String>,
    pub fps_cap: Option<u32>,
    pub full_quality: bool,
    /// A password is stored for this account (it was added by username and
    /// password, or imported with one).
    pub has_password: bool,
    /// "Cookie", "Login" or "Unknown": how the session was obtained.
    pub method: ram_core::model::SignInMethod,
    /// Client state label: "", Queued, Launching, Running, Unconfirmed, Exited, Failed, Paused.
    pub client: String,
    pub client_pid: Option<u32>,
}

#[derive(Serialize, Clone)]
pub struct VaultStatus {
    pub configured: bool,
    pub mode: Option<String>,
    pub unlocked: bool,
    pub cookies: usize,
    pub auto_lock_secs: u32,
    pub require_hello: bool,
    pub hello_available: bool,
    /// Windows Hello can hold a key on this PC, so the vault can be locked
    /// to it.
    pub hello_key_supported: bool,
    /// A vault file is there but could not be read (damaged, or from a
    /// newer RAM): no new vault is offered over it.
    pub unreadable: bool,
}

#[derive(Serialize, Clone)]
pub struct Snapshot {
    pub version: String,
    pub accounts: Vec<AccountView>,
    pub settings: Settings,
    pub graphics: ram_core::client_settings::GraphicsSettings,
    pub limits: ram_core::model::LimitSettings,
    pub games: Vec<Game>,
    pub vault: VaultStatus,
    pub main_account: Option<AccountId>,
    pub multi_instance_held: bool,
    pub startup_note: String,
    pub data_dir: String,
    pub browser_name: String,
    pub launcher_name: String,
    pub github_repo: String,
    /// The backdrop the window has right now ("", "mica" or "acrylic").
    pub backdrop: String,
    /// Windows build number (22000 and up is Windows 11), 0 when unknown.
    pub windows_build: u32,
    /// Windows' "Transparency effects" setting; Mica and Acrylic are solid
    /// colours without it.
    pub transparency_effects: bool,
}

#[derive(Deserialize)]
pub struct AccountPatch {
    pub id: AccountId,
    pub alias: Option<String>,
    pub group: Option<String>,
    pub tags: Option<Vec<String>>,
    pub notes: Option<String>,
    pub favorite: Option<bool>,
    pub full_quality: Option<bool>,
    pub fps_cap: Option<u32>,
    /// Set together with `fps_cap: None` to go back to the global cap.
    #[serde(default)]
    pub clear_fps_cap: bool,
}

#[derive(Serialize, Clone)]
pub struct LaunchEvent {
    pub account: AccountId,
    pub state: String,
    pub message: String,
}

pub fn vault_status(s: &AppState) -> VaultStatus {
    VaultStatus {
        configured: s.vault.is_configured(),
        mode: s.vault.mode().map(|m| match m {
            ram_core::vault::VaultMode::Dpapi => "dpapi".to_string(),
            ram_core::vault::VaultMode::MasterPassword => "password".to_string(),
            ram_core::vault::VaultMode::Hello => "hello".to_string(),
            ram_core::vault::VaultMode::Plain => "none".to_string(),
        }),
        unlocked: s.vault.is_unlocked(),
        cookies: s.vault.accounts_with_secret().len(),
        auto_lock_secs: s.vault.auto_lock_secs(),
        require_hello: s.vault.require_hello_reveal(),
        hello_available: crate::svc::hello_available(),
        hello_key_supported: crate::svc::hello_key_supported(),
        unreadable: s.vault.is_unreadable(),
    }
}

pub fn account_view(s: &AppState, id: AccountId) -> Option<AccountView> {
    let a = s.store.account(id)?;
    let state = s.clients.state(id);
    Some(AccountView {
        id: a.id,
        username: a.username.clone(),
        alias: a.alias.clone(),
        display_name: a.display_name.clone(),
        group: a.group.clone(),
        tags: a.tags.clone(),
        notes: a.notes.clone(),
        favorite: a.favorite,
        is_main: s.store.is_main(a.id),
        roblox_user_id: a.roblox_user_id,
        user_id_confirmed: a.user_id_confirmed,
        sign_in: a.sign_in.clone(),
        has_cookie: s.vault.has_secret(a.id),
        checking: s.checking.contains(&a.id),
        last_used: a.last_used,
        last_online: a.last_online,
        presence: s.presence.get(&a.id).map(|i| crate::cmd_presence::view(a.id, i)),
        robux: a.robux,
        premium: a.premium,
        avatar_url: a.avatar_url.clone(),
        fps_cap: a.fps_cap,
        full_quality: a.full_quality,
        has_password: s.vault.has_password(a.id),
        method: a.method,
        client: state.label().to_string(),
        client_pid: s.clients.link_for_account(a.id).map(|l| l.process.pid),
    })
}

pub fn snapshot(s: &AppState) -> Snapshot {
    Snapshot {
        version: env!("CARGO_PKG_VERSION").to_string(),
        accounts: s.store.accounts.iter().filter_map(|a| account_view(s, a.id)).collect(),
        settings: s.store.settings.clone(),
        graphics: s.store.graphics.clone(),
        limits: s.store.limits.clone(),
        games: s.store.games.clone(),
        vault: vault_status(s),
        main_account: s.store.main_account,
        multi_instance_held: s.singleton.as_ref().map(|h| h.is_held()).unwrap_or(false),
        startup_note: s.startup_note.clone(),
        data_dir: s.data_dir.display().to_string(),
        browser_name: environment(&s.store.settings.browser).0,
        launcher_name: environment(&s.store.settings.browser).1,
        github_repo: crate::cmd_update::GITHUB_REPO.to_string(),
        backdrop: s.backdrop.to_string(),
        windows_build: s.windows_build,
        transparency_effects: ram_win::launcher_info::transparency_effects(),
    }
}

/// Browser and launcher names for the snapshot. Looked up in the registry
/// at most once a minute: the snapshot is taken on every account event.
fn environment(choice: &str) -> (String, String) {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    static CACHE: Mutex<Option<(Instant, String, String)>> = Mutex::new(None);
    if let Ok(mut c) = CACHE.lock() {
        if let Some((at, b, l)) = c.as_ref() {
            // Short-lived: a new default browser shows up within seconds.
            if at.elapsed() < Duration::from_secs(5) {
                return (b.clone(), l.clone());
            }
        }
        let b = crate::cmd_browser::pick_browser_for(choice).map(|b| b.name).unwrap_or_default();
        let l = ram_win::launcher_info::detect().name;
        *c = Some((Instant::now(), b.clone(), l.clone()));
        return (b, l);
    }
    (String::new(), "Roblox".into())
}
