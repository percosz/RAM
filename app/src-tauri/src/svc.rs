//! Windows-backed services the core vault and the importer/exporter need.

use ram_core::vault::{Entropy, HelloError, HelloSigner, Protector};
use std::sync::atomic::{AtomicBool, Ordering};

pub struct WinEntropy;

impl Entropy for WinEntropy {
    fn fill(&self, buf: &mut [u8]) {
        let bytes = ram_win::crypto::random_bytes(buf.len());
        buf.copy_from_slice(&bytes);
    }
}

const VAULT_ENTROPY: &[u8] = b"RAM.vault.dpapi.v1";

pub struct WinProtector;

impl Protector for WinProtector {
    fn protect(&self, data: &[u8]) -> Result<Vec<u8>, String> {
        ram_win::dpapi::protect(data, VAULT_ENTROPY).map_err(|e| e.to_string())
    }
    fn unprotect(&self, data: &[u8]) -> Result<Vec<u8>, String> {
        ram_win::dpapi::unprotect(data, VAULT_ENTROPY).map_err(|e| e.to_string())
    }
}

/// DPAPI for the legacy AccountData.json format (its own entropy value).
pub struct LegacyDpapi;

impl ram_core::export::LegacyProtector for LegacyDpapi {
    fn protect(&self, data: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        ram_win::dpapi::protect(data, entropy).map_err(|e| e.to_string())
    }
}

impl ram_core::import::LegacyDecryptor for LegacyDpapi {
    fn unprotect(&self, data: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        ram_win::dpapi::unprotect(data, entropy).map_err(|e| e.to_string())
    }
}

/// Debug builds only: with `RAM_TEST_NO_HELLO` set, Windows Hello looks
/// absent, so a test run never puts a Hello prompt on the screen.
pub fn hello_off_for_tests() -> bool {
    cfg!(debug_assertions) && std::env::var_os("RAM_TEST_NO_HELLO").is_some()
}

/// Windows Hello can confirm the user (`UserConsentVerifier`).
pub fn hello_available() -> bool {
    !hello_off_for_tests() && ram_win::hello::is_available()
}

/// Windows Hello can hold the vault's key (`KeyCredentialManager`).
pub fn hello_key_supported() -> bool {
    !hello_off_for_tests() && ram_win::hello_key::is_supported()
}

/// The vault's Windows Hello key. Each signature shows the Hello prompt.
pub struct WinHello;

impl HelloSigner for WinHello {
    fn sign(&self, challenge: &[u8], create: bool) -> Result<Vec<u8>, HelloError> {
        if hello_off_for_tests() {
            return Err(HelloError::Unavailable("turned off for this test run".into()));
        }
        ram_win::hello_key::sign(ram_win::hello_key::KEY_NAME, challenge, create)
    }
}

static PROMPT_OPEN: AtomicBool = AtomicBool::new(false);

/// The app, so the page can be told when a Windows Hello prompt opens and
/// closes (it blurs everything meanwhile). Set once at start.
static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

pub fn set_app(app: tauri::AppHandle) {
    let _ = APP.set(app);
}

fn tell_page(open: bool) {
    if let Some(app) = APP.get() {
        use tauri::Emitter;
        let _ = app.emit("hello-prompt", open);
    }
}

/// Runs `f` (which shows Windows Hello prompts) unless a prompt from RAM is
/// already open: two at once would only confuse. The page is told while it
/// runs, so it can hide the accounts behind a blur.
pub fn one_prompt_at_a_time<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    if PROMPT_OPEN.swap(true, Ordering::SeqCst) {
        return Err("A Windows Hello prompt from RAM is already open.".into());
    }
    struct Release;
    impl Drop for Release {
        fn drop(&mut self) {
            PROMPT_OPEN.store(false, Ordering::SeqCst);
            tell_page(false);
        }
    }
    tell_page(true);
    let _release = Release;
    f()
}

/// Windows Hello confirmation attached to the main window; `Ok(true)` only
/// on a positive result. Blocks: call from a worker thread, never the UI
/// thread (the prompt needs the window's message loop).
pub fn hello_confirm(hwnd: isize, message: &str) -> Result<bool, String> {
    if !hello_available() {
        return Err("Windows Hello is not set up on this PC".to_string());
    }
    ram_win::hello::verify_for_window(hwnd, message).map_err(|e| e.to_string())
}
