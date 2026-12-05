//! The Windows Hello key that locks the cookie vault to this PC.
//!
//! `KeyCredentialManager` makes an RSA-2048 key in the user's Windows Hello
//! container. The private key lives in the TPM (or Windows' software key
//! store on a PC without one), cannot be exported, and every use of it asks
//! the user at the Windows Hello prompt. The vault never stores the key or a
//! signature: it keeps a random challenge, has it signed when it opens, and
//! derives its wrap key from the signature (`ram_core::vault`). Signing is
//! RSA PKCS#1 v1.5 with SHA-256, which is deterministic, so one challenge
//! always gives the same signature on this PC and a different one anywhere
//! else.
//!
//! Every function here blocks until the user answers the prompt: call it
//! from a worker thread, never from the UI thread.
//!
//! The prompt belongs to a system process and often opens behind the
//! window that asked for it, so while a request is pending the prompt's
//! window ("Credential Dialog Xaml Host") is looked for and brought to the
//! front, the same as Bitwarden does. No key presses are faked for that.

use ram_core::vault::HelloError;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{w, HSTRING};
use windows::Security::Credentials::{
    KeyCredential, KeyCredentialCreationOption, KeyCredentialManager, KeyCredentialStatus,
};
use windows::Security::Cryptography::CryptographicBuffer;

/// The name of RAM's key in the user's Windows Hello container.
pub const KEY_NAME: &str = "RAM vault";

static SUPPORTED: Mutex<Option<(bool, Instant)>> = Mutex::new(None);
const SUPPORTED_TTL: Duration = Duration::from_secs(120);

/// True when Windows Hello is set up for this user and can hold a key
/// (`KeyCredentialManager.IsSupportedAsync`). Shows nothing. Cached for two
/// minutes; any error counts as "not supported".
pub fn is_supported() -> bool {
    if let Ok(cache) = SUPPORTED.lock() {
        if let Some((v, at)) = *cache {
            if at.elapsed() < SUPPORTED_TTL {
                return v;
            }
        }
    }
    let v = KeyCredentialManager::IsSupportedAsync()
        .and_then(|op| op.join())
        .unwrap_or(false);
    if let Ok(mut cache) = SUPPORTED.lock() {
        *cache = Some((v, Instant::now()));
    }
    v
}

fn status_error(status: KeyCredentialStatus) -> HelloError {
    match status {
        KeyCredentialStatus::UserCanceled | KeyCredentialStatus::UserPrefersPassword => HelloError::Cancelled,
        KeyCredentialStatus::NotFound => HelloError::KeyMissing,
        KeyCredentialStatus::SecurityDeviceLocked => {
            HelloError::Unavailable("the security device is locked after too many tries".into())
        }
        other => HelloError::Failed(format!("Windows Hello answered {}", other.0)),
    }
}

fn failed(e: windows::core::Error, what: &str) -> HelloError {
    HelloError::Failed(format!("{what}: {}", e.message()))
}

/// Brings the Windows Hello prompt to the front while a request is
/// pending. Stops when dropped.
struct PromptToFront {
    stop: Arc<AtomicBool>,
}

impl PromptToFront {
    fn start() -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        std::thread::spawn(move || {
            let until = Instant::now() + Duration::from_secs(8);
            while !flag.load(Ordering::SeqCst) && Instant::now() < until {
                if bring_prompt_to_front() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(150));
            }
        });
        PromptToFront { stop }
    }
}

impl Drop for PromptToFront {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
    }
}

/// Finds the prompt's window and asks Windows to put it in front. True once
/// it is the foreground window.
fn bring_prompt_to_front() -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, FindWindowW, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
    };
    let Ok(hwnd) = (unsafe { FindWindowW(w!("Credential Dialog Xaml Host"), None) }) else {
        return false;
    };
    if hwnd.0.is_null() {
        return false;
    }
    if unsafe { GetForegroundWindow() } == hwnd {
        return true;
    }
    // While RAM is the foreground process it may hand the foreground to the
    // prompt's process, and put the prompt there itself.
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    if pid != 0 {
        let _ = unsafe { AllowSetForegroundWindow(pid) };
    }
    unsafe { SetForegroundWindow(hwnd) }.as_bool()
}

fn credential(name: &str, create: bool) -> Result<KeyCredential, HelloError> {
    let name = HSTRING::from(name);
    if create {
        let op = KeyCredentialManager::RequestCreateAsync(&name, KeyCredentialCreationOption::FailIfExists)
            .map_err(|e| failed(e, "RequestCreateAsync"))?;
        let _front = PromptToFront::start();
        let made = op.join().map_err(|e| failed(e, "RequestCreateAsync"))?;
        match made.Status().map_err(|e| failed(e, "RequestCreateAsync"))? {
            KeyCredentialStatus::Success => return made.Credential().map_err(|e| failed(e, "Credential")),
            KeyCredentialStatus::CredentialAlreadyExists => {}
            other => return Err(status_error(other)),
        }
    }
    let opened = KeyCredentialManager::OpenAsync(&name)
        .and_then(|op| op.join())
        .map_err(|e| failed(e, "OpenAsync"))?;
    match opened.Status().map_err(|e| failed(e, "OpenAsync"))? {
        KeyCredentialStatus::Success => opened.Credential().map_err(|e| failed(e, "Credential")),
        other => Err(status_error(other)),
    }
}

/// Signs `challenge` with the key called `name` (one Windows Hello prompt;
/// a second one when `create` makes the key). Without `create` a missing
/// key is [`HelloError::KeyMissing`]: it is never silently replaced.
pub fn sign(name: &str, challenge: &[u8], create: bool) -> Result<Vec<u8>, HelloError> {
    if !is_supported() {
        return Err(HelloError::Unavailable("Windows Hello is not set up for this user".into()));
    }
    let key = credential(name, create)?;
    let data = CryptographicBuffer::CreateFromByteArray(challenge).map_err(|e| failed(e, "CreateFromByteArray"))?;
    let op = key.RequestSignAsync(&data).map_err(|e| failed(e, "RequestSignAsync"))?;
    let result = {
        let _front = PromptToFront::start();
        op.join().map_err(|e| failed(e, "RequestSignAsync"))?
    };
    match result.Status().map_err(|e| failed(e, "RequestSignAsync"))? {
        KeyCredentialStatus::Success => {}
        other => return Err(status_error(other)),
    }
    let buffer = result.Result().map_err(|e| failed(e, "signature"))?;
    let mut bytes = windows::core::Array::<u8>::new();
    CryptographicBuffer::CopyToByteArray(&buffer, &mut bytes).map_err(|e| failed(e, "CopyToByteArray"))?;
    let signature = bytes.to_vec();
    // The signature is key material: do not leave a second copy behind.
    for b in bytes.iter_mut() {
        *b = 0;
    }
    if signature.is_empty() {
        return Err(HelloError::Failed("empty signature".into()));
    }
    Ok(signature)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_supported_answers_without_a_prompt() {
        // Machine-dependent; only a clean, cached answer is required.
        let a = is_supported();
        let t = Instant::now();
        assert_eq!(a, is_supported());
        assert!(t.elapsed() < Duration::from_millis(5));
    }

    #[test]
    fn statuses_map_to_the_vault_errors() {
        assert_eq!(status_error(KeyCredentialStatus::UserCanceled), HelloError::Cancelled);
        assert_eq!(status_error(KeyCredentialStatus::UserPrefersPassword), HelloError::Cancelled);
        assert_eq!(status_error(KeyCredentialStatus::NotFound), HelloError::KeyMissing);
        assert!(matches!(status_error(KeyCredentialStatus::SecurityDeviceLocked), HelloError::Unavailable(_)));
        assert!(matches!(status_error(KeyCredentialStatus::UnknownError), HelloError::Failed(_)));
    }

    // `sign` shows the real Windows Hello prompt and needs a person at it.
    #[test]
    #[ignore = "shows interactive Windows Hello UI"]
    fn sign_is_deterministic() {
        let a = sign("RAM self-test", b"challenge", true).unwrap();
        let b = sign("RAM self-test", b"challenge", false).unwrap();
        assert_eq!(a, b);
    }
}
