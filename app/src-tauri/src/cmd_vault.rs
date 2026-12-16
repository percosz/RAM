//! Vault and cookie commands. Reveal is the only path that hands a raw
//! cookie to the front-end; with "Ask before copying" on (Settings →
//! Security, off by default) it asks for a fresh Windows Hello check every
//! time (the master password on a PC without Windows Hello).

use crate::dto::{self, VaultStatus};
use crate::state::{now, Shared};
use ram_core::model::AccountId;
use ram_core::vault::VaultMode;
use tauri::{AppHandle, State};

fn lock<'a>(state: &'a State<'_, Shared>) -> Result<std::sync::MutexGuard<'a, crate::state::AppState>, String> {
    state.lock().map_err(|_| "application state is unavailable".to_string())
}

#[tauri::command(async)]
pub fn vault_status(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    let s = lock(&state)?;
    Ok(dto::vault_status(&s))
}

#[tauri::command(async)]
pub fn vault_setup_dpapi(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.setup_dpapi(&crate::svc::WinEntropy, &crate::svc::WinProtector, 0).map_err(|e| e.to_string())?;
    Ok(dto::vault_status(&s))
}

/// Sets up a vault with no protection: the person chose it, warned that
/// anything able to read RAM's folder can then read every cookie.
#[tauri::command(async)]
pub fn vault_setup_plain(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.setup_plain(&crate::svc::WinEntropy).map_err(|e| e.to_string())?;
    s.log.warn("vault: set up with no protection (chosen in the first-run setup)");
    Ok(dto::vault_status(&s))
}

/// Protects an unprotected vault with the Windows account ("dpapi") or a
/// master password ("password", returns the recovery code). Windows Hello
/// goes through `vault_lock_to_hello`. Every cookie is kept.
#[tauri::command(async)]
pub fn vault_protect(state: State<'_, Shared>, how: String, password: Option<String>) -> Result<String, String> {
    let mut s = lock(&state)?;
    if s.vault.mode() != Some(VaultMode::Plain) {
        return Err("The vault is already protected.".into());
    }
    match how.as_str() {
        "dpapi" => {
            s.vault.protect_plain_dpapi(&crate::svc::WinProtector).map_err(|e| e.to_string())?;
            s.log.info("vault: protected with the Windows account");
            Ok(String::new())
        }
        "password" => {
            let password = password.unwrap_or_default();
            if password.len() < 8 {
                return Err("Use at least 8 characters.".into());
            }
            let code = s.vault.protect_plain_password(&password, &crate::svc::WinEntropy).map_err(|e| e.to_string())?;
            s.log.info("vault: protected with a master password");
            Ok(code.display().to_string())
        }
        _ => Err("Unknown protection.".into()),
    }
}

/// Sets up a master-password vault and returns the one-time recovery code.
#[tauri::command(async)]
pub fn vault_setup_password(state: State<'_, Shared>, password: String) -> Result<String, String> {
    if password.len() < 8 {
        return Err("Use at least 8 characters.".into());
    }
    let mut s = lock(&state)?;
    let code = s.vault.setup_master_password(&password, &crate::svc::WinEntropy, 15 * 60).map_err(|e| e.to_string())?;
    Ok(code.display().to_string())
}

/// Sets up a new vault locked to this PC's Windows Hello key.
#[tauri::command(async)]
pub fn vault_setup_hello(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    crate::hello_flow::setup(&state)?;
    Ok(dto::vault_status(&*lock(&state)?))
}

/// Locks the unlocked DPAPI or master-password vault to this PC's Windows
/// Hello key (Settings → Security).
#[tauri::command(async)]
pub fn vault_lock_to_hello(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    crate::hello_flow::convert(&state)?;
    Ok(dto::vault_status(&*lock(&state)?))
}

/// The page calls this once the window is up: unlocks a Windows Hello
/// vault (the one prompt of the session) or makes the one-time offer to
/// switch a DPAPI vault to Windows Hello.
#[tauri::command(async)]
pub fn vault_session_start(app: AppHandle, state: State<'_, Shared>) -> crate::hello_flow::SessionStart {
    crate::hello_flow::session_start(&app, &state)
}

#[tauri::command(async)]
pub fn vault_unlock(state: State<'_, Shared>, password: String) -> Result<VaultStatus, String> {
    if lock(&state)?.vault.mode() == Some(VaultMode::Hello) {
        // No lock held while the prompt is up.
        crate::hello_flow::unlock(&state)?;
        return Ok(dto::vault_status(&*lock(&state)?));
    }
    let mut s = lock(&state)?;
    match s.vault.mode() {
        Some(VaultMode::Dpapi) => s.vault.unlock_dpapi(&crate::svc::WinProtector, now()).map_err(|e| e.to_string())?,
        Some(VaultMode::Plain) => s.vault.unlock_plain(now()).map_err(|e| e.to_string())?,
        Some(VaultMode::MasterPassword) => s.vault.unlock_password(&password, now()).map_err(|e| e.to_string())?,
        Some(VaultMode::Hello) => return Err("Unlock with Windows Hello.".into()),
        None => return Err("No vault is set up.".into()),
    }
    Ok(dto::vault_status(&s))
}

#[tauri::command(async)]
pub fn vault_unlock_recovery(state: State<'_, Shared>, code: String) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.unlock_recovery(&code, now()).map_err(|e| e.to_string())?;
    Ok(dto::vault_status(&s))
}

#[tauri::command(async)]
pub fn vault_lock(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.lock();
    Ok(dto::vault_status(&s))
}

#[tauri::command(async)]
pub fn vault_change_password(state: State<'_, Shared>, current: String, password: String) -> Result<String, String> {
    if password.len() < 8 {
        return Err("Use at least 8 characters.".into());
    }
    let mut s = lock(&state)?;
    if !s.vault.is_unlocked() {
        s.vault.unlock_password(&current, now()).map_err(|e| e.to_string())?;
    } else if !s.vault.verify_password(&current) {
        return Err("Incorrect current password.".into());
    }
    let code = s.vault.change_master_password(&password, &crate::svc::WinEntropy).map_err(|e| e.to_string())?;
    Ok(code.display().to_string())
}

#[tauri::command(async)]
pub fn vault_remove(state: State<'_, Shared>) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.destroy().map_err(|e| e.to_string())?;
    Ok(dto::vault_status(&s))
}

#[tauri::command(async)]
pub fn vault_options(state: State<'_, Shared>, auto_lock_secs: u32, require_hello: bool) -> Result<VaultStatus, String> {
    let mut s = lock(&state)?;
    s.vault.set_auto_lock_secs(auto_lock_secs.min(24 * 3600)).map_err(|e| e.to_string())?;
    s.vault.set_require_hello_reveal(require_hello).map_err(|e| e.to_string())?;
    Ok(dto::vault_status(&s))
}

/// Stores a cookie for an account, then starts a login check.
/// Stores a pasted cookie for an existing account, after asking Roblox
/// whose it is: a cookie that belongs to a different user is refused, so a
/// wrong paste cannot attach someone else's session to this row.
#[tauri::command(async)]
pub fn cookie_set(app: AppHandle, state: State<'_, Shared>, id: AccountId, cookie: String) -> Result<String, String> {
    use ram_core::cookies::{parse_line, PastedLine};
    let value = match parse_line(&cookie) {
        PastedLine::Cookie(c) => c,
        _ => return Err("The clipboard does not hold a .ROBLOSECURITY cookie.".into()),
    };
    let (expected_id, expected_name) = {
        let s = lock(&state)?;
        if !s.vault.is_unlocked() {
            return Err("Unlock the vault first.".into());
        }
        let a = s.store.account(id).ok_or("account not found")?;
        (a.roblox_user_id, a.username.clone())
    };
    let who = ram_core::roblox::whoami_full(&ram_win::WinHttp::new(), &value).map_err(|e| format!("Roblox did not accept that cookie ({e:?})."))?;
    let same = expected_id == Some(who.user.id) || who.user.name.eq_ignore_ascii_case(&expected_name);
    if !same {
        return Err(format!("That cookie belongs to {}, not {expected_name}. Use Add to add it as its own account.", who.user.name));
    }
    {
        let mut s = lock(&state)?;
        let stored = who.rotated_cookie.as_deref().unwrap_or(&value);
        s.vault.set_secret(id, stored, &crate::svc::WinEntropy, now()).map_err(|e| e.to_string())?;
        if let Some(a) = s.store.account_mut(id) {
            if a.method == ram_core::model::SignInMethod::Unknown {
                a.method = ram_core::model::SignInMethod::Cookie;
            }
        }
        s.save();
        s.log.info(&format!("account {id}: cookie pasted and confirmed"));
    }
    crate::cmd_launch::start_check(app, id);
    Ok(who.user.name)
}

#[tauri::command(async)]
pub fn cookie_remove(state: State<'_, Shared>, id: AccountId) -> Result<(), String> {
    let mut s = lock(&state)?;
    s.vault.remove_secret(id).map_err(|e| e.to_string())
}

/// Returns the raw cookie after a fresh Windows Hello confirmation (or the
/// master password on a PC without Windows Hello), every time.
///
/// Runs off the UI thread (`async`): the Hello prompt is modal and needs the
/// main window's message loop, so blocking the UI thread on it froze the app.
#[tauri::command(async)]
pub fn cookie_reveal(app: AppHandle, state: State<'_, Shared>, id: AccountId, password: Option<String>, what: Option<String>) -> Result<String, String> {
    let what = what.unwrap_or_else(|| "cookie".to_string());
    if !lock(&state)?.vault.is_unlocked() {
        return Err("Unlock the vault first.".into());
    }
    // Gate first (when the person asked for it, Settings → Security),
    // holding no lock while the Hello prompt is up.
    if lock(&state)?.store.settings.confirm_copy {
        let prompt = if what == "cookie" { "Confirm to copy a Roblox session cookie" } else { "Confirm to copy a Roblox password" };
        crate::hello_flow::confirm_leaving(&app, &state, prompt, password.as_deref())?;
    }
    let mut s = lock(&state)?;
    s.vault.touch(now());
    if what == "password" || what == "userpass" {
        let username = s.store.account(id).map(|a| a.username.clone()).unwrap_or_default();
        return match s.vault.password(id) {
            Ok(Some(p)) => Ok(if what == "userpass" { format!("{username}:{}", p.as_str()) } else { p.to_string() }),
            Ok(None) => Err("No password is stored for this account (it was added by cookie).".into()),
            Err(e) => Err(e.to_string()),
        };
    }
    match s.vault.secret(id) {
        Ok(Some(c)) => Ok(c.to_string()),
        Ok(None) => Err("No cookie is stored for this account.".into()),
        Err(e) => Err(e.to_string()),
    }
}
