//! The Windows Hello side of the vault: the one unlock per session, the
//! one-time switch of an existing vault to the PC's Hello key, and the
//! fresh confirmation before any cookie or password leaves RAM.
//!
//! Hello prompts block until the user answers, so no state lock is held
//! while one is open: the challenge is read under the lock, signed without
//! it, and the result applied under the lock again.

use crate::state::{now, AppState, Shared};
use crate::svc::{self, WinEntropy, WinHello};
use ram_core::vault::{self, VaultError, VaultMode};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::MutexGuard;
use tauri::{AppHandle, Emitter, Manager};

fn lock(state: &Shared) -> Result<MutexGuard<'_, AppState>, String> {
    state.lock().map_err(|_| "application state is unavailable".to_string())
}

/// Marker beside the vault: the one-time offer to switch a DPAPI vault to
/// Windows Hello has been made (whatever the answer). The vault file itself
/// is left untouched until the user agrees.
const OFFERED_MARKER: &str = "vault.hello-offered";

fn hello_message(e: &VaultError) -> String {
    match e {
        VaultError::Cancelled => "Cancelled.".into(),
        other => {
            let t = other.to_string();
            let mut c = t.chars();
            match c.next() {
                Some(f) => f.to_uppercase().chain(c).collect::<String>() + if t.ends_with('.') { "" } else { "." },
                None => t,
            }
        }
    }
}

/// Unlocks a Hello vault: one prompt.
pub fn unlock(state: &Shared) -> Result<(), String> {
    let challenge = {
        let s = lock(state)?;
        if s.vault.is_unlocked() {
            return Ok(());
        }
        s.vault.hello_challenge().ok_or("This vault is not locked with Windows Hello.")?
    };
    let key = svc::one_prompt_at_a_time(|| vault::hello_key(&WinHello, &challenge, false).map_err(|e| hello_message(&e)))?;
    let mut s = lock(state)?;
    let r = s.vault.unlock_with_hello_key(&key, now()).map_err(|e| hello_message(&e));
    match &r {
        Ok(()) => s.log.info("vault: unlocked with Windows Hello"),
        Err(e) => s.log.warn(&format!("vault: Windows Hello unlock failed: {e}")),
    }
    r
}

/// Switches the unlocked DPAPI or master-password vault to the Hello key:
/// signs a new challenge twice (and creates the key if needed), then
/// converts (see `Vault::convert_to_hello`).
pub fn convert(state: &Shared) -> Result<(), String> {
    {
        let s = lock(state)?;
        match s.vault.mode() {
            None => return Err("No vault is set up.".into()),
            Some(VaultMode::Hello) => return Err("The vault is already locked to this PC with Windows Hello.".into()),
            Some(_) => {}
        }
        if !s.vault.is_unlocked() {
            return Err("Unlock the vault first.".into());
        }
    }
    if !svc::hello_key_supported() {
        return Err("Windows Hello is not set up on this PC (Windows Settings → Accounts → Sign-in options).".into());
    }
    let challenge = vault::new_hello_challenge(&WinEntropy);
    let key = svc::one_prompt_at_a_time(|| vault::hello_key_checked(&WinHello, &challenge, true).map_err(|e| hello_message(&e)))?;
    let mut s = lock(state)?;
    let before = s.vault.mode();
    match s.vault.convert_to_hello(&challenge, &key, &WinEntropy, now()) {
        Ok(()) => {
            s.log.info(&format!("vault: converted from {before:?} to Windows Hello ({} cookies)", s.vault.accounts_with_secret().len()));
            Ok(())
        }
        Err(e) => {
            s.log.error(&format!("vault: conversion to Windows Hello failed, left as {before:?}: {e}"));
            Err(hello_message(&e))
        }
    }
}

/// Sets up a new vault locked to the Hello key (two signatures).
pub fn setup(state: &Shared) -> Result<(), String> {
    if lock(state)?.vault.is_configured() {
        return Err("A vault is already set up.".into());
    }
    if !svc::hello_key_supported() {
        return Err("Windows Hello is not set up on this PC.".into());
    }
    let challenge = vault::new_hello_challenge(&WinEntropy);
    let key = svc::one_prompt_at_a_time(|| vault::hello_key_checked(&WinHello, &challenge, true).map_err(|e| hello_message(&e)))?;
    let mut s = lock(state)?;
    s.vault.setup_hello(&challenge, &key, &WinEntropy, 0).map_err(|e| hello_message(&e))?;
    s.log.info("vault: set up with Windows Hello");
    Ok(())
}

#[derive(Serialize, Clone, Default)]
pub struct SessionStart {
    /// A line for the user, or "" when nothing happened.
    pub message: String,
    /// "good", "warn", "bad" or "".
    pub tone: String,
}

static STARTED: AtomicBool = AtomicBool::new(false);

/// Called by the page once the window is up. Once per run of RAM:
/// - a Hello vault is unlocked (one prompt), so launches never ask again;
/// - a DPAPI vault is offered the switch to Windows Hello, once ever.
pub fn session_start(app: &AppHandle, state: &Shared) -> SessionStart {
    if STARTED.swap(true, Ordering::SeqCst) {
        return SessionStart::default();
    }
    let (mode, unlocked, marker, ask_now) = match lock(state) {
        Ok(s) => (s.vault.mode(), s.vault.is_unlocked(), s.data_dir.join(OFFERED_MARKER), s.store.settings.hello_on_start),
        Err(_) => return SessionStart::default(),
    };
    let say = |message: &str, tone: &str| SessionStart { message: message.into(), tone: tone.into() };
    match mode {
        Some(VaultMode::Hello) if !unlocked && !ask_now => {
            if let Ok(s) = lock(state) {
                s.log.info("vault: left locked at start (Settings → Security); Windows Hello asks when a cookie is first needed");
            }
            SessionStart::default()
        }
        Some(VaultMode::Hello) if !unlocked => match unlock(state) {
            Ok(()) => SessionStart::default(),
            Err(e) if e == "Cancelled." => say("The vault stays locked. Unlock it with Windows Hello when a launch needs it.", "warn"),
            Err(e) => say(&format!("The vault could not be unlocked: {e}"), "bad"),
        },
        Some(VaultMode::Dpapi) if unlocked && !marker.exists() => {
            let _ = std::fs::write(&marker, b"offered\n");
            if !svc::hello_key_supported() {
                if let Ok(s) = lock(state) {
                    s.log.info("vault: Windows Hello is not set up; the vault stays on Windows data protection");
                }
                return SessionStart::default();
            }
            // Say why Windows Hello is about to ask, before it does.
            let _ = app.emit("vault-note", "Locking the vault to this PC: Windows Hello asks a few times, this once.");
            match convert(state) {
                Ok(()) => say("The vault is now locked to this PC with Windows Hello. RAM asks for it once each time it starts.", "good"),
                Err(e) if e == "Cancelled." => say("The vault was left as it was. You can lock it to this PC with Windows Hello later in Settings → Security.", "warn"),
                Err(e) => say(&format!("The vault was left as it was: {e} You can try again in Settings → Security."), "warn"),
            }
        }
        _ => SessionStart::default(),
    }
}

/// A fresh confirmation before cookies or passwords leave RAM (copying one,
/// a backup, an export with cookies). Always asked when Windows Hello is
/// available, whatever the "require Windows Hello" setting says.
///
/// `PASSWORD_REQUIRED` asks the page for the master password, on a PC
/// without Windows Hello.
pub fn confirm_leaving(app: &AppHandle, state: &Shared, prompt: &str, master_password: Option<&str>) -> Result<(), String> {
    let mode = {
        let s = lock(state)?;
        if !s.vault.is_configured() {
            return Ok(());
        }
        s.vault.mode()
    };
    if svc::hello_available() {
        let hwnd = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize).unwrap_or(0);
        match svc::one_prompt_at_a_time(|| Ok(svc::hello_confirm(hwnd, prompt)))? {
            Ok(true) => return Ok(()),
            Ok(false) => return Err("Cancelled.".into()),
            Err(e) => {
                if let Ok(s) = lock(state) {
                    s.log.warn(&format!("Windows Hello prompt failed, falling back: {e}"));
                }
            }
        }
    }
    match mode {
        Some(VaultMode::Hello) => {
            // The vault's own key, when the consent prompt cannot be shown.
            let challenge = lock(state)?.vault.hello_challenge().ok_or("The vault has no Windows Hello key.")?;
            let key = svc::one_prompt_at_a_time(|| vault::hello_key(&WinHello, &challenge, false).map_err(|e| hello_message(&e)))?;
            if lock(state)?.vault.hello_key_opens(&key) {
                Ok(())
            } else {
                Err(hello_message(&VaultError::HelloWrongKey))
            }
        }
        Some(VaultMode::MasterPassword) => match master_password {
            Some(p) if lock(state)?.vault.verify_password(p) => Ok(()),
            Some(_) => Err("Incorrect master password.".into()),
            None => Err("PASSWORD_REQUIRED".into()),
        },
        // A DPAPI vault on a PC without Windows Hello: the Windows sign-in
        // is the gate, as before.
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_read_as_sentences() {
        assert_eq!(hello_message(&VaultError::Cancelled), "Cancelled.");
        assert_eq!(hello_message(&VaultError::HelloWrongKey), "This PC's Windows Hello key does not open the vault.");
        assert!(hello_message(&VaultError::HelloKeyMissing).starts_with("The vault's Windows Hello key"));
    }
}
