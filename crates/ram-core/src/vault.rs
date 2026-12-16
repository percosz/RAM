//! Encrypted secret vault for Roblox session cookies.
//!
//! Each cookie is encrypted with a random 256-bit data key (DEK) using
//! AES-256-GCM. The DEK itself is wrapped one of three ways:
//!
//! - **Windows Hello (this PC only).** The DEK is wrapped with a key derived
//!   (HKDF-SHA256) from a Windows Hello signature over a random challenge
//!   kept in the vault file. The signing key is made by Windows Hello
//!   (`KeyCredentialManager`), lives in the TPM and cannot be exported, and
//!   every signature needs the user at the Hello prompt. RSA PKCS#1 v1.5
//!   signing is deterministic, so the same challenge always gives the same
//!   wrap key. A copy of the file is useless anywhere else, and no password
//!   opens it. Existing vaults are converted to this once (see
//!   [`Vault::convert_to_hello`]).
//! - **Windows data protection (DPAPI).** The DEK is protected with the
//!   signed-in Windows account, so the vault unlocks automatically for that
//!   user on that machine and is unreadable anywhere else. No password.
//! - **Master password.** The DEK is wrapped with a key derived from a
//!   password through Argon2id (memory-hard). The vault locks itself after a
//!   period of inactivity and must be unlocked with the password. A one-time
//!   recovery code can also unwrap the DEK, in case the password is lost.
//! - **No protection.** The DEK is kept in the vault file as it is, for
//!   people who chose not to protect their cookies. Anyone who can read the
//!   file can read the cookies; it opens by itself and can be protected
//!   later without losing anything (see [`Vault::protect_plain_dpapi`],
//!   [`Vault::protect_plain_password`] and [`Vault::convert_to_hello`]).
//!
//! The DEK lives in memory only while unlocked and is zeroized on lock. The
//! raw cookies never touch the plaintext store or the log. Revealing or
//! copying a cookie is gated in the user interface behind Windows Hello or
//! the master password; this module only decrypts once the vault is
//! unlocked.
//!
//! Platform services are injected so the core stays testable: `Entropy`
//! supplies operating-system randomness, `Protector` performs DPAPI and
//! `HelloSigner` signs with the Windows Hello key.

#![allow(clippy::type_complexity)]

use crate::model::AccountId;
use aes_gcm::aead::{Aead, KeyInit, Nonce};
use aes_gcm::Aes256Gcm;
use argon2::{Algorithm, Argon2, Params, Version};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt;
use std::path::PathBuf;
use zeroize::Zeroizing;

/// Operating-system randomness.
pub trait Entropy {
    fn fill(&self, buf: &mut [u8]);
}

/// Windows data protection (DPAPI). Each call binds to the current Windows
/// user; the entropy value is the implementor's concern.
pub trait Protector {
    fn protect(&self, data: &[u8]) -> std::result::Result<Vec<u8>, String>;
    fn unprotect(&self, data: &[u8]) -> std::result::Result<Vec<u8>, String>;
}

/// Signs with this PC's Windows Hello key. Every call shows the Windows
/// Hello prompt and blocks until the user answers.
pub trait HelloSigner {
    /// Signs `challenge`. With `create` the key is made first when it does
    /// not exist yet (setting up or converting a vault); unlocking only
    /// opens the existing key, so a lost key is reported, never replaced.
    fn sign(&self, challenge: &[u8], create: bool) -> std::result::Result<Vec<u8>, HelloError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HelloError {
    /// The user closed the prompt.
    Cancelled,
    /// The key does not exist (Windows reinstalled, TPM cleared, PIN reset).
    KeyMissing,
    /// Windows Hello is not set up, not supported or turned off.
    Unavailable(String),
    Failed(String),
}

impl From<HelloError> for VaultError {
    fn from(e: HelloError) -> Self {
        match e {
            HelloError::Cancelled => VaultError::Cancelled,
            HelloError::KeyMissing => VaultError::HelloKeyMissing,
            HelloError::Unavailable(m) => VaultError::HelloUnavailable(m),
            HelloError::Failed(m) => VaultError::HelloFailed(m),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VaultError {
    /// The vault is locked; unlock it first.
    Locked,
    NotConfigured,
    AlreadyConfigured,
    /// The master password did not unwrap the key.
    WrongPassword,
    /// The recovery code did not unwrap the key.
    WrongRecoveryCode,
    /// This vault uses a different unlock method.
    WrongMode,
    Crypto(String),
    Protector(String),
    Io(String),
    /// The vault file is from a newer version.
    NewerVersion(u32),
    Corrupt(String),
    /// The Windows Hello prompt was closed.
    Cancelled,
    /// The vault's Windows Hello key is gone from this PC.
    HelloKeyMissing,
    HelloUnavailable(String),
    HelloFailed(String),
    /// The Windows Hello signature did not open the vault: the key is not
    /// the one the vault was locked with (another PC, or a new key).
    HelloWrongKey,
    /// Two signatures of the same challenge differed, so the key cannot be
    /// trusted to open the vault again; nothing was changed.
    HelloUnstable,
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VaultError::Locked => write!(f, "the vault is locked"),
            VaultError::NotConfigured => write!(f, "no vault has been set up"),
            VaultError::AlreadyConfigured => write!(f, "a vault is already set up"),
            VaultError::WrongPassword => write!(f, "incorrect master password"),
            VaultError::WrongRecoveryCode => write!(f, "incorrect recovery code"),
            VaultError::WrongMode => write!(f, "this vault uses a different unlock method"),
            VaultError::Crypto(e) => write!(f, "the vault could not be decrypted ({e})"),
            VaultError::Protector(e) => write!(f, "Windows data protection failed ({e})"),
            VaultError::Io(e) => write!(f, "the vault file could not be read or written ({e})"),
            VaultError::NewerVersion(v) => write!(f, "the vault file is version {v}, newer than this build"),
            VaultError::Corrupt(e) => write!(f, "the vault file is damaged ({e})"),
            VaultError::Cancelled => write!(f, "Cancelled."),
            VaultError::HelloKeyMissing => write!(
                f,
                "the vault's Windows Hello key is no longer on this PC (Windows was reinstalled, the TPM was cleared or the PIN was reset); restore a backup"
            ),
            VaultError::HelloUnavailable(e) => write!(f, "Windows Hello is not available ({e})"),
            VaultError::HelloFailed(e) => write!(f, "Windows Hello failed ({e})"),
            VaultError::HelloWrongKey => write!(f, "this PC's Windows Hello key does not open the vault"),
            VaultError::HelloUnstable => write!(
                f,
                "Windows Hello gave two different signatures for the same data, so the vault was left as it was"
            ),
        }
    }
}

impl std::error::Error for VaultError {}

pub type Result<T> = std::result::Result<T, VaultError>;

/// The newest vault file format this build reads. A Windows Hello vault is
/// written as version 2 and an unprotected one as version 3 (older builds
/// then say "newer version" instead of "damaged"); DPAPI and
/// master-password vaults stay version 1, so an older build still opens
/// them.
pub const VAULT_VERSION: u32 = 3;
const HELLO_VERSION: u32 = 2;
const PLAIN_VERSION: u32 = 3;
const CLASSIC_VERSION: u32 = 1;
/// Bytes of the random challenge the Windows Hello key signs.
pub const HELLO_CHALLENGE_LEN: usize = 32;
/// HKDF "info" for the Windows Hello wrap key.
const HELLO_INFO: &[u8] = b"RAM vault: Windows Hello wrap key v1";
const DEK_LEN: usize = 32;
const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;
const SALT_LEN: usize = 16;

/// Argon2id cost. Memory 64 MiB, 3 passes: a desktop-appropriate balance.
const ARGON_M_COST: u32 = 65_536;
const ARGON_T_COST: u32 = 3;
const ARGON_P_COST: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VaultMode {
    Dpapi,
    MasterPassword,
    /// Locked to this PC's Windows Hello key.
    Hello,
    /// Not protected: the key sits in the file as it is.
    Plain,
}

fn version_for(mode: VaultMode) -> u32 {
    match mode {
        VaultMode::Hello => HELLO_VERSION,
        VaultMode::Plain => PLAIN_VERSION,
        VaultMode::Dpapi | VaultMode::MasterPassword => CLASSIC_VERSION,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Kdf {
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
}

impl Default for Kdf {
    fn default() -> Self {
        Kdf { m_cost: ARGON_M_COST, t_cost: ARGON_T_COST, p_cost: ARGON_P_COST }
    }
}

/// A DEK wrapped by a password- or recovery-derived key.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Wrapped {
    salt: String,
    /// nonce(12) followed by the AES-256-GCM ciphertext of the DEK.
    blob: String,
}

/// A DEK wrapped by the Windows Hello key (Hello mode).
#[derive(Debug, Clone, Serialize, Deserialize)]
struct HelloWrapped {
    /// The random challenge the Hello key signs. The signature itself is
    /// never stored.
    challenge: String,
    /// nonce(12) followed by the AES-256-GCM ciphertext of the DEK, under
    /// HKDF-SHA256(signature).
    blob: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultFile {
    version: u32,
    mode: VaultMode,
    #[serde(default)]
    kdf: Kdf,
    /// DPAPI-protected DEK (DPAPI mode).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dek_dpapi: Option<String>,
    /// Password-wrapped DEK (master-password mode).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dek_password: Option<Wrapped>,
    /// Recovery-code-wrapped DEK (master-password mode, optional).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dek_recovery: Option<Wrapped>,
    /// Windows-Hello-wrapped DEK (Hello mode; briefly also beside the old
    /// key while a vault is being converted).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dek_hello: Option<HelloWrapped>,
    /// The DEK itself, hex (no-protection mode only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dek_plain: Option<String>,
    /// Seconds of inactivity before auto-lock. 0 never locks.
    #[serde(default)]
    auto_lock_secs: u32,
    /// Require Windows Hello (or the password) to reveal or copy a secret.
    #[serde(default = "yes")]
    require_hello_reveal: bool,
    /// Per-account encrypted cookie: nonce(12) + AES-256-GCM ciphertext.
    #[serde(default)]
    secrets: BTreeMap<AccountId, String>,
    /// Per-account encrypted Roblox password, kept only for accounts added
    /// by username and password. Same sealing as the cookies.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    passwords: BTreeMap<AccountId, String>,
}

fn yes() -> bool {
    true
}

/// The runtime vault. Holds the decrypted DEK only while unlocked.
pub struct Vault {
    path: PathBuf,
    file: Option<VaultFile>,
    dek: Option<Zeroizing<[u8; DEK_LEN]>>,
    last_activity: Option<i64>,
}

impl Vault {
    /// Loads the vault file if it exists. A missing file means "not set up".
    pub fn open(path: impl Into<PathBuf>) -> Result<Self> {
        let path = path.into();
        let file = match std::fs::read(&path) {
            Ok(bytes) => {
                let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&bytes).to_vec();
                let value: serde_json::Value =
                    serde_json::from_slice(&bytes).map_err(|e| VaultError::Corrupt(e.to_string()))?;
                let version = value.get("version").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                if version > VAULT_VERSION {
                    return Err(VaultError::NewerVersion(version));
                }
                let file: VaultFile =
                    serde_json::from_value(value).map_err(|e| VaultError::Corrupt(e.to_string()))?;
                Some(file)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(VaultError::Io(e.to_string())),
        };
        Ok(Vault { path, file, dek: None, last_activity: None })
    }

    /// An unconfigured vault at a path, for when a file could not be read.
    pub fn new_unconfigured(path: impl Into<PathBuf>) -> Self {
        Vault { path: path.into(), file: None, dek: None, last_activity: None }
    }

    pub fn is_configured(&self) -> bool {
        self.file.is_some()
    }

    /// A vault file is on disk but was not loaded (damaged, or made by a
    /// newer RAM). Setting up a new vault over it is refused, so its
    /// cookies are never overwritten.
    pub fn is_unreadable(&self) -> bool {
        self.file.is_none() && self.path.exists()
    }

    /// Refuses to set up when a vault exists, loaded or not.
    fn ensure_new(&self) -> Result<()> {
        if self.is_configured() {
            return Err(VaultError::AlreadyConfigured);
        }
        if self.is_unreadable() {
            return Err(VaultError::Io(format!(
                "{} is already there but could not be read, so it was left alone. Move it away first if you want a new vault",
                self.path.display()
            )));
        }
        Ok(())
    }

    pub fn mode(&self) -> Option<VaultMode> {
        self.file.as_ref().map(|f| f.mode)
    }

    pub fn is_unlocked(&self) -> bool {
        self.dek.is_some()
    }

    pub fn auto_lock_secs(&self) -> u32 {
        self.file.as_ref().map(|f| f.auto_lock_secs).unwrap_or(0)
    }

    pub fn require_hello_reveal(&self) -> bool {
        self.file.as_ref().map(|f| f.require_hello_reveal).unwrap_or(true)
    }

    pub fn set_require_hello_reveal(&mut self, on: bool) -> Result<()> {
        if let Some(f) = self.file.as_mut() {
            f.require_hello_reveal = on;
            self.save()?;
        }
        Ok(())
    }

    pub fn set_auto_lock_secs(&mut self, secs: u32) -> Result<()> {
        if let Some(f) = self.file.as_mut() {
            f.auto_lock_secs = secs;
            self.save()?;
        }
        Ok(())
    }

    /// Account ids that have a stored cookie. Needs no unlock.
    pub fn accounts_with_secret(&self) -> Vec<AccountId> {
        self.file.as_ref().map(|f| f.secrets.keys().copied().collect()).unwrap_or_default()
    }

    pub fn has_secret(&self, account: AccountId) -> bool {
        self.file.as_ref().is_some_and(|f| f.secrets.contains_key(&account))
    }

    // ---- setup -----------------------------------------------------------

    /// Creates a DPAPI-protected vault and leaves it unlocked.
    pub fn setup_dpapi(&mut self, entropy: &dyn Entropy, protector: &dyn Protector, auto_lock_secs: u32) -> Result<()> {
        self.ensure_new()?;
        let dek = random_key(entropy);
        let protected = protector.protect(&dek).map_err(VaultError::Protector)?;
        self.file = Some(VaultFile {
            version: version_for(VaultMode::Dpapi),
            mode: VaultMode::Dpapi,
            kdf: Kdf::default(),
            dek_dpapi: Some(to_hex(&protected)),
            dek_password: None,
            dek_recovery: None,
            dek_hello: None,
            dek_plain: None,
            auto_lock_secs,
            require_hello_reveal: true,
            secrets: BTreeMap::new(),
            passwords: BTreeMap::new(),
        });
        self.dek = Some(Zeroizing::new(dek));
        self.save()?;
        Ok(())
    }

    /// Creates a password-protected vault, leaves it unlocked, and returns a
    /// one-time recovery code to show the user once.
    pub fn setup_master_password(
        &mut self,
        password: &str,
        entropy: &dyn Entropy,
        auto_lock_secs: u32,
    ) -> Result<RecoveryCode> {
        self.ensure_new()?;
        let dek = random_key(entropy);
        let kdf = Kdf::default();
        let dek_password = wrap(&dek, password.as_bytes(), &kdf, entropy)?;
        let recovery = RecoveryCode::generate(entropy);
        let dek_recovery = wrap(&dek, recovery.canonical().as_bytes(), &kdf, entropy)?;
        self.file = Some(VaultFile {
            version: version_for(VaultMode::MasterPassword),
            mode: VaultMode::MasterPassword,
            kdf,
            dek_dpapi: None,
            dek_password: Some(dek_password),
            dek_recovery: Some(dek_recovery),
            dek_hello: None,
            dek_plain: None,
            auto_lock_secs,
            require_hello_reveal: true,
            secrets: BTreeMap::new(),
            passwords: BTreeMap::new(),
        });
        self.dek = Some(Zeroizing::new(dek));
        self.save()?;
        Ok(recovery)
    }

    /// Creates a vault locked to this PC's Windows Hello key and leaves it
    /// unlocked. `challenge` and `key` come from [`new_hello_challenge`] and
    /// [`hello_key_checked`] (signed twice, outside any lock).
    pub fn setup_hello(&mut self, challenge: &[u8], key: &[u8; KEY_LEN], entropy: &dyn Entropy, auto_lock_secs: u32) -> Result<()> {
        self.ensure_new()?;
        let dek = random_key(entropy);
        let dek_hello = hello_wrap(&dek, challenge, key, entropy)?;
        self.file = Some(VaultFile {
            version: version_for(VaultMode::Hello),
            mode: VaultMode::Hello,
            kdf: Kdf::default(),
            dek_dpapi: None,
            dek_password: None,
            dek_recovery: None,
            dek_hello: Some(dek_hello),
            dek_plain: None,
            auto_lock_secs,
            require_hello_reveal: true,
            secrets: BTreeMap::new(),
            passwords: BTreeMap::new(),
        });
        self.dek = Some(Zeroizing::new(dek));
        self.save()?;
        Ok(())
    }

    /// Creates an unprotected vault and leaves it unlocked: the cookies are
    /// still sealed, but with a key kept beside them in the same file.
    pub fn setup_plain(&mut self, entropy: &dyn Entropy) -> Result<()> {
        self.ensure_new()?;
        let dek = random_key(entropy);
        self.file = Some(VaultFile {
            version: version_for(VaultMode::Plain),
            mode: VaultMode::Plain,
            kdf: Kdf::default(),
            dek_dpapi: None,
            dek_password: None,
            dek_recovery: None,
            dek_hello: None,
            dek_plain: Some(to_hex(&dek)),
            auto_lock_secs: 0,
            require_hello_reveal: true,
            secrets: BTreeMap::new(),
            passwords: BTreeMap::new(),
        });
        self.dek = Some(Zeroizing::new(dek));
        self.save()?;
        Ok(())
    }

    /// Protects an unprotected vault with the Windows account (DPAPI),
    /// keeping every cookie (the DEK does not change). The new key is
    /// checked before the file is rewritten; a failure leaves it as it was.
    pub fn protect_plain_dpapi(&mut self, protector: &dyn Protector) -> Result<()> {
        let dek = self.plain_dek()?;
        let protected = protector.protect(dek.as_slice()).map_err(VaultError::Protector)?;
        let back = protector.unprotect(&protected).map_err(VaultError::Protector)?;
        if back.as_slice() != dek.as_slice() {
            return Err(VaultError::Protector("the protected key did not read back".into()));
        }
        self.replace_plain(VaultMode::Dpapi, |f| f.dek_dpapi = Some(to_hex(&protected)))
    }

    /// Protects an unprotected vault with a master password and returns the
    /// one-time recovery code. Every cookie is kept.
    pub fn protect_plain_password(&mut self, password: &str, entropy: &dyn Entropy) -> Result<RecoveryCode> {
        let dek = self.plain_dek()?;
        let kdf = Kdf::default();
        let dek_password = wrap(&dek, password.as_bytes(), &kdf, entropy)?;
        let recovery = RecoveryCode::generate(entropy);
        let dek_recovery = wrap(&dek, recovery.canonical().as_bytes(), &kdf, entropy)?;
        self.replace_plain(VaultMode::MasterPassword, |f| {
            f.kdf = kdf;
            f.dek_password = Some(dek_password);
            f.dek_recovery = Some(dek_recovery);
            f.auto_lock_secs = 15 * 60;
        })?;
        Ok(recovery)
    }

    /// The open DEK of an unprotected vault.
    fn plain_dek(&self) -> Result<Zeroizing<[u8; DEK_LEN]>> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::Plain {
            return Err(VaultError::WrongMode);
        }
        self.dek.clone().ok_or(VaultError::Locked)
    }

    /// Rewrites an unprotected vault in `mode`, without its open key. The
    /// file is written atomically, so it is either the old one or the new.
    fn replace_plain(&mut self, mode: VaultMode, set: impl FnOnce(&mut VaultFile)) -> Result<()> {
        let original = self.file.clone().ok_or(VaultError::NotConfigured)?;
        let mut next = original.clone();
        set(&mut next);
        next.mode = mode;
        next.version = version_for(mode);
        next.dek_plain = None;
        self.file = Some(next);
        if let Err(e) = self.save() {
            self.file = Some(original);
            return Err(e);
        }
        Ok(())
    }

    // ---- Windows Hello ---------------------------------------------------

    /// The challenge a Hello vault's key signs to unlock it.
    pub fn hello_challenge(&self) -> Option<Vec<u8>> {
        let file = self.file.as_ref()?;
        if file.mode != VaultMode::Hello {
            return None;
        }
        from_hex(&file.dek_hello.as_ref()?.challenge).ok()
    }

    /// Unlocks a Hello vault with a wrap key from [`hello_key`] over
    /// [`Vault::hello_challenge`].
    pub fn unlock_with_hello_key(&mut self, key: &[u8; KEY_LEN], now: i64) -> Result<()> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::Hello {
            return Err(VaultError::WrongMode);
        }
        let wrapped = file.dek_hello.as_ref().ok_or(VaultError::Corrupt("missing Windows Hello key".into()))?;
        let dek = hello_unwrap(wrapped, key)?;
        self.set_dek(dek.to_vec(), now)
    }

    /// Signs the vault's challenge (one Windows Hello prompt) and unlocks.
    /// The key is only opened, never created.
    pub fn unlock_hello(&mut self, signer: &dyn HelloSigner, now: i64) -> Result<()> {
        let challenge = match self.mode() {
            None => return Err(VaultError::NotConfigured),
            Some(VaultMode::Hello) => self.hello_challenge().ok_or(VaultError::Corrupt("missing Windows Hello challenge".into()))?,
            Some(_) => return Err(VaultError::WrongMode),
        };
        let key = hello_key(signer, &challenge, false)?;
        self.unlock_with_hello_key(&key, now)
    }

    /// True when `key` opens this Hello vault (a fresh signature, used to
    /// confirm the user without changing the lock state).
    pub fn hello_key_opens(&self, key: &[u8; KEY_LEN]) -> bool {
        let Some(file) = self.file.as_ref() else { return false };
        match (&file.dek_hello, file.mode) {
            (Some(w), VaultMode::Hello) => hello_unwrap(w, key).is_ok(),
            _ => false,
        }
    }

    /// Converts an unlocked DPAPI, master-password or unprotected vault to a
    /// Windows Hello vault, keeping every cookie and password (the DEK does
    /// not change).
    ///
    /// `key` must come from [`hello_key_checked`] over `challenge`: two
    /// signatures that agreed. In order:
    /// 1. the Hello-wrapped DEK is written beside the old key, atomically
    ///    (temporary file and rename), with the mode unchanged;
    /// 2. the written file is read back and must open with `key`; otherwise
    ///    the original file is put back;
    /// 3. only then is the file rewritten in Hello mode without the DPAPI
    ///    key, the password key or the recovery key, and read back again.
    ///
    /// A failure at any step leaves a vault that opens the old way.
    pub fn convert_to_hello(&mut self, challenge: &[u8], key: &[u8; KEY_LEN], entropy: &dyn Entropy, now: i64) -> Result<()> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?.clone();
        let original = self.file.clone().ok_or(VaultError::NotConfigured)?;
        if original.mode == VaultMode::Hello {
            return Err(VaultError::WrongMode);
        }
        if challenge.len() != HELLO_CHALLENGE_LEN {
            return Err(VaultError::Crypto("challenge length".into()));
        }
        // 1. Hello key beside the old one; still opens the old way.
        let mut staged = original.clone();
        staged.dek_hello = Some(hello_wrap(&dek, challenge, key, entropy)?);
        self.file = Some(staged.clone());
        if let Err(e) = self.save() {
            self.file = Some(original);
            let _ = self.save();
            return Err(e);
        }
        // 2. It must open from what is on disk.
        if let Err(e) = self.check_on_disk(&staged.mode, &dek, key) {
            self.file = Some(original);
            let _ = self.save();
            return Err(e);
        }
        // 3. Drop the old ways in.
        let mut done = staged.clone();
        done.mode = VaultMode::Hello;
        done.version = version_for(VaultMode::Hello);
        done.dek_dpapi = None;
        done.dek_password = None;
        done.dek_recovery = None;
        done.dek_plain = None;
        self.file = Some(done);
        let finished = self.save().and_then(|_| self.check_on_disk(&VaultMode::Hello, &dek, key));
        if let Err(e) = finished {
            // Back to the staged file, which still opens the old way.
            self.file = Some(staged);
            let _ = self.save();
            return Err(e);
        }
        self.last_activity = Some(now);
        Ok(())
    }

    /// Signs a fresh challenge twice (two Windows Hello prompts, creating the
    /// key if needed) and converts; see [`Vault::convert_to_hello`]. Nothing
    /// is written unless both signatures agree.
    pub fn convert_to_hello_with(&mut self, signer: &dyn HelloSigner, entropy: &dyn Entropy, now: i64) -> Result<()> {
        if !self.is_unlocked() {
            return Err(VaultError::Locked);
        }
        match self.mode() {
            None => return Err(VaultError::NotConfigured),
            Some(VaultMode::Hello) => return Err(VaultError::WrongMode),
            Some(_) => {}
        }
        let challenge = new_hello_challenge(entropy);
        let key = hello_key_checked(signer, &challenge, true)?;
        self.convert_to_hello(&challenge, &key, entropy, now)
    }

    /// Reads the vault file back and checks that its Hello-wrapped key opens
    /// with `key` to `dek`, in the expected mode, and that a stored secret
    /// decrypts.
    fn check_on_disk(&self, mode: &VaultMode, dek: &[u8; DEK_LEN], key: &[u8; KEY_LEN]) -> Result<()> {
        let back = Vault::open(&self.path)?;
        let file = back.file.as_ref().ok_or(VaultError::Io("the vault file was not written".into()))?;
        if file.mode != *mode {
            return Err(VaultError::Corrupt("unexpected mode after writing".into()));
        }
        let wrapped = file.dek_hello.as_ref().ok_or(VaultError::Corrupt("Windows Hello key not written".into()))?;
        let opened = hello_unwrap(wrapped, key)?;
        if opened.as_slice() != dek.as_slice() {
            return Err(VaultError::Corrupt("Windows Hello key opens to a different key".into()));
        }
        if let Some(hex) = file.secrets.values().next().or_else(|| file.passwords.values().next()) {
            open(dek, &from_hex(hex)?)?;
        }
        Ok(())
    }

    // ---- unlock ----------------------------------------------------------

    pub fn unlock_dpapi(&mut self, protector: &dyn Protector, now: i64) -> Result<()> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::Dpapi {
            return Err(VaultError::WrongMode);
        }
        let hex = file.dek_dpapi.as_ref().ok_or(VaultError::Corrupt("missing DPAPI key".into()))?;
        let protected = from_hex(hex)?;
        let dek = protector.unprotect(&protected).map_err(VaultError::Protector)?;
        self.set_dek(dek, now)
    }

    /// Opens an unprotected vault (no prompt, nothing to check).
    pub fn unlock_plain(&mut self, now: i64) -> Result<()> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::Plain {
            return Err(VaultError::WrongMode);
        }
        let hex = file.dek_plain.as_ref().ok_or(VaultError::Corrupt("missing key".into()))?;
        let dek = from_hex(hex)?;
        self.set_dek(dek, now)
    }

    pub fn unlock_password(&mut self, password: &str, now: i64) -> Result<()> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::MasterPassword {
            return Err(VaultError::WrongMode);
        }
        let wrapped = file.dek_password.as_ref().ok_or(VaultError::Corrupt("missing password key".into()))?;
        let dek = unwrap(wrapped, password.as_bytes(), &file.kdf).map_err(|_| VaultError::WrongPassword)?;
        self.set_dek(dek, now)
    }

    pub fn unlock_recovery(&mut self, code: &str, now: i64) -> Result<()> {
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        if matches!(file.mode, VaultMode::Hello | VaultMode::Plain) {
            return Err(VaultError::WrongMode);
        }
        let wrapped = file.dek_recovery.as_ref().ok_or(VaultError::WrongRecoveryCode)?;
        let canonical = RecoveryCode::canonicalize(code);
        let dek = unwrap(wrapped, canonical.as_bytes(), &file.kdf).map_err(|_| VaultError::WrongRecoveryCode)?;
        self.set_dek(dek, now)
    }

    fn set_dek(&mut self, dek: Vec<u8>, now: i64) -> Result<()> {
        if dek.len() != DEK_LEN {
            return Err(VaultError::Corrupt("key length".into()));
        }
        let mut k = [0u8; DEK_LEN];
        k.copy_from_slice(&dek);
        self.dek = Some(Zeroizing::new(k));
        self.last_activity = Some(now);
        Ok(())
    }

    /// Checks a master password without changing the lock state, for
    /// re-confirming before a reveal or copy.
    pub fn verify_password(&self, password: &str) -> bool {
        let Some(file) = self.file.as_ref() else { return false };
        let Some(wrapped) = file.dek_password.as_ref() else { return false };
        unwrap(wrapped, password.as_bytes(), &file.kdf).is_ok()
    }

    pub fn lock(&mut self) {
        self.dek = None;
        self.last_activity = None;
    }

    /// Records activity, delaying auto-lock.
    pub fn touch(&mut self, now: i64) {
        if self.is_unlocked() {
            self.last_activity = Some(now);
        }
    }

    /// Locks the vault if it has been idle past the timeout. Returns true if
    /// it locked just now.
    pub fn tick(&mut self, now: i64) -> bool {
        let timeout = self.auto_lock_secs();
        if self.is_unlocked() && timeout > 0 {
            if let Some(last) = self.last_activity {
                if now.saturating_sub(last) >= timeout as i64 {
                    self.lock();
                    return true;
                }
            }
        }
        false
    }

    /// Seconds until auto-lock, when unlocked with a timeout set.
    pub fn locks_in(&self, now: i64) -> Option<i64> {
        let timeout = self.auto_lock_secs();
        if self.is_unlocked() && timeout > 0 {
            self.last_activity.map(|last| (timeout as i64 - (now - last)).max(0))
        } else {
            None
        }
    }

    // ---- secrets ---------------------------------------------------------

    /// Encrypts and stores a cookie for an account. Requires an unlocked
    /// vault.
    pub fn set_secret(&mut self, account: AccountId, cookie: &str, entropy: &dyn Entropy, now: i64) -> Result<()> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?.clone();
        let blob = seal(&dek, cookie.as_bytes(), entropy)?;
        let file = self.file.as_mut().ok_or(VaultError::NotConfigured)?;
        file.secrets.insert(account, to_hex(&blob));
        self.last_activity = Some(now);
        self.save()
    }

    /// Decrypts the stored cookie for an account. Requires an unlocked
    /// vault. The caller gates reveal and copy behind Windows Hello or the
    /// password; launching uses this directly while unlocked.
    pub fn secret(&self, account: AccountId) -> Result<Option<Zeroizing<String>>> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?;
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        let Some(hex) = file.secrets.get(&account) else {
            return Ok(None);
        };
        let blob = from_hex(hex)?;
        let plain = open(dek, &blob)?;
        let text = String::from_utf8(plain.to_vec()).map_err(|_| VaultError::Crypto("not text".into()))?;
        Ok(Some(Zeroizing::new(text)))
    }

    pub fn remove_secret(&mut self, account: AccountId) -> Result<()> {
        if let Some(file) = self.file.as_mut() {
            if file.secrets.remove(&account).is_some() {
                self.save()?;
            }
        }
        Ok(())
    }

    /// Encrypts and stores a Roblox password for an account. Requires an
    /// unlocked vault.
    pub fn set_password(&mut self, account: AccountId, password: &str, entropy: &dyn Entropy, now: i64) -> Result<()> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?.clone();
        let blob = seal(&dek, password.as_bytes(), entropy)?;
        let file = self.file.as_mut().ok_or(VaultError::NotConfigured)?;
        file.passwords.insert(account, to_hex(&blob));
        self.last_activity = Some(now);
        self.save()
    }

    /// Decrypts the stored password for an account. Requires an unlocked
    /// vault; the caller gates it like a cookie reveal.
    pub fn password(&self, account: AccountId) -> Result<Option<Zeroizing<String>>> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?;
        let file = self.file.as_ref().ok_or(VaultError::NotConfigured)?;
        let Some(hex) = file.passwords.get(&account) else {
            return Ok(None);
        };
        let blob = from_hex(hex)?;
        let plain = open(dek, &blob)?;
        let text = String::from_utf8(plain.to_vec()).map_err(|_| VaultError::Crypto("not text".into()))?;
        Ok(Some(Zeroizing::new(text)))
    }

    pub fn has_password(&self, account: AccountId) -> bool {
        self.file.as_ref().map(|f| f.passwords.contains_key(&account)).unwrap_or(false)
    }

    pub fn remove_password(&mut self, account: AccountId) -> Result<()> {
        if let Some(file) = self.file.as_mut() {
            if file.passwords.remove(&account).is_some() {
                self.save()?;
            }
        }
        Ok(())
    }

    /// Changes the master password, re-wrapping the existing key, and issues
    /// a fresh recovery code. Requires an unlocked vault.
    pub fn change_master_password(&mut self, new_password: &str, entropy: &dyn Entropy) -> Result<RecoveryCode> {
        let dek = self.dek.as_ref().ok_or(VaultError::Locked)?.clone();
        let file = self.file.as_mut().ok_or(VaultError::NotConfigured)?;
        if file.mode != VaultMode::MasterPassword {
            return Err(VaultError::WrongMode);
        }
        file.dek_password = Some(wrap(&dek, new_password.as_bytes(), &file.kdf, entropy)?);
        let recovery = RecoveryCode::generate(entropy);
        file.dek_recovery = Some(wrap(&dek, recovery.canonical().as_bytes(), &file.kdf, entropy)?);
        self.save()?;
        Ok(recovery)
    }

    /// Deletes the vault entirely, with every stored cookie. Not reversible.
    pub fn destroy(&mut self) -> Result<()> {
        self.lock();
        self.file = None;
        match std::fs::remove_file(&self.path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(VaultError::Io(e.to_string())),
        }
    }

    fn save(&self) -> Result<()> {
        let Some(file) = self.file.as_ref() else { return Ok(()) };
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| VaultError::Io(e.to_string()))?;
        }
        let json = serde_json::to_vec_pretty(file).map_err(|e| VaultError::Crypto(e.to_string()))?;
        let tmp = self.path.with_extension("tmp");
        std::fs::write(&tmp, &json).map_err(|e| VaultError::Io(e.to_string()))?;
        std::fs::rename(&tmp, &self.path).map_err(|e| VaultError::Io(e.to_string()))?;
        Ok(())
    }
}

// ---- password sealing for the backup file -----------------------------------

/// Seals `plain` with a key derived from `password` (Argon2id at the vault's
/// cost): salt(16) || nonce(12) || ciphertext.
pub(crate) fn password_seal(password: &str, plain: &[u8], entropy: &dyn Entropy) -> Result<Vec<u8>> {
    let mut salt = [0u8; SALT_LEN];
    entropy.fill(&mut salt);
    let key = derive_key(password.as_bytes(), &salt, &Kdf::default())?;
    let sealed = seal(&key, plain, entropy)?;
    let mut out = Vec::with_capacity(SALT_LEN + sealed.len());
    out.extend_from_slice(&salt);
    out.extend_from_slice(&sealed);
    Ok(out)
}

/// Opens a [`password_seal`] blob; a wrong password or a changed byte is a
/// crypto error.
pub(crate) fn password_open(password: &str, blob: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < SALT_LEN + NONCE_LEN + 16 {
        return Err(VaultError::Crypto("short ciphertext".into()));
    }
    let (salt, sealed) = blob.split_at(SALT_LEN);
    let key = derive_key(password.as_bytes(), salt, &Kdf::default())?;
    open(&key, sealed)
}

// ---- Windows Hello key derivation -------------------------------------------

/// A fresh random challenge for a new Hello vault.
pub fn new_hello_challenge(entropy: &dyn Entropy) -> Vec<u8> {
    let mut c = vec![0u8; HELLO_CHALLENGE_LEN];
    entropy.fill(&mut c);
    c
}

/// The wrap key from a signature: HKDF-SHA256 with the challenge as salt.
fn hello_derive(signature: &[u8], challenge: &[u8]) -> Result<Zeroizing<[u8; KEY_LEN]>> {
    // An RSA-2048 signature is 256 bytes; anything short is not one.
    if signature.len() < 64 {
        return Err(VaultError::HelloFailed("the signature is too short".into()));
    }
    Ok(hkdf_sha256(challenge, signature, HELLO_INFO))
}

/// Signs `challenge` once (one Windows Hello prompt) and derives the wrap
/// key. The signature is dropped as soon as the key is derived.
pub fn hello_key(signer: &dyn HelloSigner, challenge: &[u8], create: bool) -> Result<Zeroizing<[u8; KEY_LEN]>> {
    let signature = Zeroizing::new(signer.sign(challenge, create)?);
    hello_derive(&signature, challenge)
}

/// Signs `challenge` twice (two Windows Hello prompts) and returns the wrap
/// key only when both signatures give the same one. A key that does not
/// sign the same way twice would lock the vault for good, so it is refused
/// with [`VaultError::HelloUnstable`].
pub fn hello_key_checked(signer: &dyn HelloSigner, challenge: &[u8], create: bool) -> Result<Zeroizing<[u8; KEY_LEN]>> {
    let first = hello_key(signer, challenge, create)?;
    let second = hello_key(signer, challenge, false)?;
    if first.as_slice() != second.as_slice() {
        return Err(VaultError::HelloUnstable);
    }
    Ok(first)
}

fn hello_wrap(dek: &[u8; DEK_LEN], challenge: &[u8], key: &[u8; KEY_LEN], entropy: &dyn Entropy) -> Result<HelloWrapped> {
    let blob = seal(key, dek, entropy)?;
    Ok(HelloWrapped { challenge: to_hex(challenge), blob: to_hex(&blob) })
}

fn hello_unwrap(wrapped: &HelloWrapped, key: &[u8; KEY_LEN]) -> Result<Zeroizing<[u8; DEK_LEN]>> {
    let blob = from_hex(&wrapped.blob)?;
    let plain = open(key, &blob).map_err(|_| VaultError::HelloWrongKey)?;
    if plain.len() != DEK_LEN {
        return Err(VaultError::Corrupt("key length".into()));
    }
    let mut dek = Zeroizing::new([0u8; DEK_LEN]);
    dek.copy_from_slice(&plain);
    Ok(dek)
}

fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> Zeroizing<[u8; 32]> {
    use sha2::{Digest, Sha256};
    const BLOCK: usize = 64;
    let mut k = Zeroizing::new([0u8; BLOCK]);
    if key.len() > BLOCK {
        let h: [u8; 32] = Sha256::digest(key).into();
        k[..32].copy_from_slice(&h);
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut ipad = Zeroizing::new([0x36u8; BLOCK]);
    let mut opad = Zeroizing::new([0x5cu8; BLOCK]);
    for i in 0..BLOCK {
        ipad[i] ^= k[i];
        opad[i] ^= k[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad.as_slice());
    for p in parts {
        inner.update(p);
    }
    let inner: Zeroizing<[u8; 32]> = Zeroizing::new(inner.finalize().into());
    let mut outer = Sha256::new();
    outer.update(opad.as_slice());
    outer.update(inner.as_slice());
    Zeroizing::new(outer.finalize().into())
}

/// HKDF-SHA256 (RFC 5869) for one 32-byte output block.
fn hkdf_sha256(salt: &[u8], ikm: &[u8], info: &[u8]) -> Zeroizing<[u8; 32]> {
    let prk = hmac_sha256(salt, &[ikm]);
    hmac_sha256(prk.as_slice(), &[info, &[1u8]])
}

// ---- crypto helpers --------------------------------------------------------

fn random_key(entropy: &dyn Entropy) -> [u8; DEK_LEN] {
    let mut k = [0u8; DEK_LEN];
    entropy.fill(&mut k);
    k
}

fn derive_key(password: &[u8], salt: &[u8], kdf: &Kdf) -> Result<Zeroizing<[u8; KEY_LEN]>> {
    let params = Params::new(kdf.m_cost, kdf.t_cost, kdf.p_cost, Some(KEY_LEN))
        .map_err(|e| VaultError::Crypto(format!("argon2 params: {e}")))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    argon
        .hash_password_into(password, salt, key.as_mut())
        .map_err(|e| VaultError::Crypto(format!("argon2: {e}")))?;
    Ok(key)
}

/// Encrypts `plain` with a 256-bit key; output is nonce(12) || ciphertext.
fn seal(key: &[u8; KEY_LEN], plain: &[u8], entropy: &dyn Entropy) -> Result<Vec<u8>> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| VaultError::Crypto("key length".into()))?;
    let mut nonce_bytes = [0u8; NONCE_LEN];
    entropy.fill(&mut nonce_bytes);
    let nonce = Nonce::<Aes256Gcm>::try_from(&nonce_bytes[..]).map_err(|_| VaultError::Crypto("nonce".into()))?;
    let ct = cipher.encrypt(&nonce, plain).map_err(|_| VaultError::Crypto("encrypt".into()))?;
    let mut out = Vec::with_capacity(NONCE_LEN + ct.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Decrypts a nonce(12) || ciphertext blob. A GCM tag mismatch (wrong key or
/// tampering) returns a crypto error.
fn open(key: &[u8; KEY_LEN], blob: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < NONCE_LEN + 16 {
        return Err(VaultError::Crypto("short ciphertext".into()));
    }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| VaultError::Crypto("key length".into()))?;
    let (nonce_bytes, ct) = blob.split_at(NONCE_LEN);
    let nonce = Nonce::<Aes256Gcm>::try_from(nonce_bytes).map_err(|_| VaultError::Crypto("nonce".into()))?;
    let plain = cipher
        .decrypt(&nonce, ct)
        .map_err(|_| VaultError::Crypto("authentication failed".into()))?;
    Ok(Zeroizing::new(plain))
}

/// Wraps the DEK with a password-derived key and a fresh salt.
fn wrap(dek: &[u8; DEK_LEN], password: &[u8], kdf: &Kdf, entropy: &dyn Entropy) -> Result<Wrapped> {
    let mut salt = [0u8; SALT_LEN];
    entropy.fill(&mut salt);
    let key = derive_key(password, &salt, kdf)?;
    let blob = seal(&key, dek, entropy)?;
    Ok(Wrapped { salt: to_hex(&salt), blob: to_hex(&blob) })
}

fn unwrap(wrapped: &Wrapped, password: &[u8], kdf: &Kdf) -> Result<Vec<u8>> {
    let salt = from_hex(&wrapped.salt)?;
    let blob = from_hex(&wrapped.blob)?;
    let key = derive_key(password, &salt, kdf)?;
    let dek = open(&key, &blob)?;
    Ok(dek.to_vec())
}

// ---- recovery code ---------------------------------------------------------

/// A one-time code that can unwrap the vault key if the password is lost.
/// Shown once at setup; the vault keeps only a wrapped key, never the code.
#[derive(Clone, PartialEq, Eq)]
pub struct RecoveryCode(String);

impl RecoveryCode {
    /// Crockford base32, without the ambiguous I, L, O, U.
    const ALPHABET: &'static [u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

    /// 130 bits of entropy as five groups of five characters.
    fn generate(entropy: &dyn Entropy) -> RecoveryCode {
        let mut bytes = [0u8; 17];
        entropy.fill(&mut bytes);
        let mut chars = String::new();
        for (i, chunk) in bytes[..15].chunks(5).enumerate() {
            if i > 0 {
                chars.push('-');
            }
            // 5 bytes = 40 bits = 8 base32 symbols.
            let mut acc = 0u64;
            for b in chunk {
                acc = (acc << 8) | *b as u64;
            }
            for shift in (0..8).rev() {
                chars.push(Self::ALPHABET[((acc >> (shift * 5)) & 31) as usize] as char);
            }
        }
        RecoveryCode(chars)
    }

    /// The code as shown to the user, grouped with dashes.
    pub fn display(&self) -> &str {
        &self.0
    }

    /// The canonical form used for key derivation (upper-case, no
    /// separators, ambiguous characters folded).
    pub fn canonical(&self) -> String {
        Self::canonicalize(&self.0)
    }

    pub fn canonicalize(input: &str) -> String {
        input
            .chars()
            .filter_map(|c| {
                let c = c.to_ascii_uppercase();
                match c {
                    'I' | 'L' => Some('1'),
                    'O' => Some('0'),
                    'U' => Some('V'),
                    '0'..='9' | 'A'..='Z' => Some(c),
                    _ => None,
                }
            })
            .collect()
    }
}

impl fmt::Debug for RecoveryCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        // Never print the code in logs or diagnostics.
        write!(f, "RecoveryCode(<redacted>)")
    }
}

// ---- hex -------------------------------------------------------------------

fn to_hex(bytes: &[u8]) -> String {
    const H: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(H[(b >> 4) as usize] as char);
        s.push(H[(b & 0xf) as usize] as char);
    }
    s
}

fn from_hex(s: &str) -> Result<Vec<u8>> {
    if s.len() % 2 != 0 {
        return Err(VaultError::Corrupt("odd hex length".into()));
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).map_err(|_| VaultError::Corrupt("bad hex".into())))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Counter-based "entropy": deterministic, for tests only.
    struct SeqEntropy {
        next: Cell<u8>,
    }
    impl SeqEntropy {
        fn new() -> Self {
            SeqEntropy { next: Cell::new(1) }
        }
    }
    impl Entropy for SeqEntropy {
        fn fill(&self, buf: &mut [u8]) {
            for b in buf.iter_mut() {
                let v = self.next.get();
                *b = v;
                self.next.set(v.wrapping_add(1));
            }
        }
    }

    /// A reversible stand-in for DPAPI that XORs with a fixed key.
    struct XorProtector;
    impl Protector for XorProtector {
        fn protect(&self, data: &[u8]) -> std::result::Result<Vec<u8>, String> {
            Ok(data.iter().map(|b| b ^ 0x5a).collect())
        }
        fn unprotect(&self, data: &[u8]) -> std::result::Result<Vec<u8>, String> {
            Ok(data.iter().map(|b| b ^ 0x5a).collect())
        }
    }

    fn temp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("ram-vault-{name}-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&p);
        p
    }

    const COOKIE: &str = "_|WARNING:-DO-NOT-SHARE-THIS...|_SECRETCOOKIEVALUE";

    #[test]
    fn passwords_are_sealed_beside_cookies_and_never_in_clear() {
        let (e, p) = (SeqEntropy::new(), XorProtector);
        let path = temp("passwords");
        let mut v = Vault::open(&path).unwrap();
        v.setup_dpapi(&e, &p, 0).unwrap();
        assert!(!v.has_password(3));
        assert_eq!(v.password(3).unwrap(), None);
        v.set_secret(3, COOKIE, &e, 0).unwrap();
        v.set_password(3, "hunter2-PLAINTEXT", &e, 0).unwrap();
        assert!(v.has_password(3) && v.has_secret(3));
        assert_eq!(v.password(3).unwrap().unwrap().as_str(), "hunter2-PLAINTEXT");
        // Nothing readable on disk.
        let disk = std::fs::read_to_string(&path).unwrap();
        assert!(!disk.contains("hunter2-PLAINTEXT") && !disk.contains("SECRETCOOKIEVALUE"));
        // Survives a reopen; locked means unreadable.
        let mut v2 = Vault::open(&path).unwrap();
        assert!(v2.has_password(3));
        assert_eq!(v2.password(3), Err(VaultError::Locked));
        v2.unlock_dpapi(&p, 0).unwrap();
        assert_eq!(v2.password(3).unwrap().unwrap().as_str(), "hunter2-PLAINTEXT");
        // Removing the password leaves the cookie, and an old vault file
        // without the map still loads (serde default).
        v2.remove_password(3).unwrap();
        assert!(!v2.has_password(3) && v2.has_secret(3));
        assert!(!std::fs::read_to_string(&path).unwrap().contains("\"passwords\""));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn dpapi_setup_store_reopen_and_read() {
        let (e, p) = (SeqEntropy::new(), XorProtector);
        let path = temp("dpapi");
        let mut v = Vault::open(&path).unwrap();
        assert!(!v.is_configured());
        v.setup_dpapi(&e, &p, 0).unwrap();
        assert!(v.is_unlocked());
        v.set_secret(7, COOKIE, &e, 0).unwrap();
        assert_eq!(v.secret(7).unwrap().unwrap().as_str(), COOKIE);

        // Reopen from disk: locked until DPAPI unlock.
        let mut v2 = Vault::open(&path).unwrap();
        assert!(v2.is_configured());
        assert_eq!(v2.mode(), Some(VaultMode::Dpapi));
        assert!(!v2.is_unlocked());
        assert!(v2.has_secret(7));
        assert_eq!(v2.secret(7), Err(VaultError::Locked));
        v2.unlock_dpapi(&p, 0).unwrap();
        assert_eq!(v2.secret(7).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn master_password_unlock_and_wrong_password() {
        let e = SeqEntropy::new();
        let path = temp("pw");
        let mut v = Vault::open(&path).unwrap();
        let recovery = v.setup_master_password("hunter2", &e, 300).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();

        let mut v2 = Vault::open(&path).unwrap();
        assert_eq!(v2.unlock_password("wrong", 0), Err(VaultError::WrongPassword));
        assert!(!v2.is_unlocked());
        v2.unlock_password("hunter2", 0).unwrap();
        assert_eq!(v2.secret(1).unwrap().unwrap().as_str(), COOKIE);

        // Recovery code unlocks a fresh handle too.
        let mut v3 = Vault::open(&path).unwrap();
        v3.unlock_recovery(recovery.display(), 0).unwrap();
        assert_eq!(v3.secret(1).unwrap().unwrap().as_str(), COOKIE);
        assert_eq!(v3.unlock_recovery("WRONG-CODE", 0), Err(VaultError::WrongRecoveryCode));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn recovery_code_is_normalised() {
        let e = SeqEntropy::new();
        let path = temp("rc");
        let mut v = Vault::open(&path).unwrap();
        let recovery = v.setup_master_password("pw", &e, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        // Lower-case, spaces, and an ambiguous O/l instead of 0/1.
        let messy = recovery.display().to_lowercase().replace('-', "  ");
        let mut v2 = Vault::open(&path).unwrap();
        v2.unlock_recovery(&messy, 0).unwrap();
        assert!(v2.is_unlocked());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn auto_lock_after_timeout() {
        let e = SeqEntropy::new();
        let path = temp("lock");
        let mut v = Vault::open(&path).unwrap();
        v.setup_master_password("pw", &e, 60).unwrap();
        v.unlock_password("pw", 1000).unwrap();
        assert!(!v.tick(1059));
        assert!(v.is_unlocked());
        v.touch(1059);
        assert!(!v.tick(1100));
        assert_eq!(v.locks_in(1100), Some(19));
        assert!(v.tick(1119));
        assert!(!v.is_unlocked());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn change_password_keeps_secrets_and_rerolls_recovery() {
        let e = SeqEntropy::new();
        let path = temp("chpw");
        let mut v = Vault::open(&path).unwrap();
        let first = v.setup_master_password("old", &e, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        let second = v.change_master_password("new", &e).unwrap();
        assert_ne!(first.canonical(), second.canonical());

        let mut v2 = Vault::open(&path).unwrap();
        assert_eq!(v2.unlock_password("old", 0), Err(VaultError::WrongPassword));
        v2.unlock_password("new", 0).unwrap();
        assert_eq!(v2.secret(1).unwrap().unwrap().as_str(), COOKIE);
        // The old recovery code no longer works; the new one does.
        let mut v3 = Vault::open(&path).unwrap();
        assert_eq!(v3.unlock_recovery(first.display(), 0), Err(VaultError::WrongRecoveryCode));
        v3.unlock_recovery(second.display(), 0).unwrap();
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn locked_vault_cannot_read_and_wrong_mode_is_reported() {
        let (e, p) = (SeqEntropy::new(), XorProtector);
        let path = temp("mode");
        let mut v = Vault::open(&path).unwrap();
        v.setup_master_password("pw", &e, 0).unwrap();
        v.lock();
        assert_eq!(v.secret(1), Err(VaultError::Locked));
        assert_eq!(v.unlock_dpapi(&p, 0), Err(VaultError::WrongMode));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn tampered_ciphertext_fails_authentication() {
        let e = SeqEntropy::new();
        let path = temp("tamper");
        let mut v = Vault::open(&path).unwrap();
        v.setup_master_password("pw", &e, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        // Flip a bit in the stored ciphertext.
        let file = v.file.as_mut().unwrap();
        let hex = file.secrets.get(&1).unwrap().clone();
        let mut bytes = from_hex(&hex).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        file.secrets.insert(1, to_hex(&bytes));
        assert!(matches!(v.secret(1), Err(VaultError::Crypto(_))));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn secrets_and_recovery_never_appear_in_debug_or_file() {
        let e = SeqEntropy::new();
        let path = temp("leak");
        let mut v = Vault::open(&path).unwrap();
        let recovery = v.setup_master_password("pw", &e, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        assert!(!format!("{recovery:?}").contains(recovery.display()));
        let on_disk = std::fs::read_to_string(&path).unwrap();
        assert!(!on_disk.contains("SECRETCOOKIEVALUE"));
        assert!(!on_disk.contains(&recovery.canonical()));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn remove_and_destroy() {
        let (e, p) = (SeqEntropy::new(), XorProtector);
        let path = temp("destroy");
        let mut v = Vault::open(&path).unwrap();
        v.setup_dpapi(&e, &p, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        v.set_secret(2, COOKIE, &e, 0).unwrap();
        v.remove_secret(1).unwrap();
        assert!(!v.has_secret(1));
        assert!(v.has_secret(2));
        v.destroy().unwrap();
        assert!(!path.exists());
        assert!(!v.is_configured());
    }

    // ---- Windows Hello ----------------------------------------------------

    /// A deterministic stand-in for the TPM key: "signs" with SHA-256 over a
    /// per-PC secret and the challenge, padded to RSA-2048 size. Counts the
    /// prompts it would have shown.
    struct FakeHello {
        pc_secret: u8,
        prompts: Cell<u32>,
        key_exists: Cell<bool>,
        cancel_at: Option<u32>,
        /// Changes the output on every call, like a non-deterministic scheme.
        unstable: bool,
    }
    impl FakeHello {
        fn new(pc_secret: u8) -> Self {
            FakeHello { pc_secret, prompts: Cell::new(0), key_exists: Cell::new(false), cancel_at: None, unstable: false }
        }
        fn with_key(pc_secret: u8) -> Self {
            let f = Self::new(pc_secret);
            f.key_exists.set(true);
            f
        }
    }
    impl HelloSigner for FakeHello {
        fn sign(&self, challenge: &[u8], create: bool) -> std::result::Result<Vec<u8>, HelloError> {
            let n = self.prompts.get() + 1;
            self.prompts.set(n);
            if self.cancel_at == Some(n) {
                return Err(HelloError::Cancelled);
            }
            if !self.key_exists.get() {
                if !create {
                    return Err(HelloError::KeyMissing);
                }
                self.key_exists.set(true);
            }
            use sha2::{Digest, Sha256};
            let mut out = Vec::new();
            for block in 0u8..8 {
                let mut h = Sha256::new();
                h.update([self.pc_secret, block, if self.unstable { n as u8 } else { 0 }]);
                h.update(challenge);
                out.extend_from_slice(&h.finalize());
            }
            Ok(out)
        }
    }

    fn dpapi_vault_with_secrets(path: &PathBuf, e: &SeqEntropy) -> Vault {
        let mut v = Vault::open(path).unwrap();
        v.setup_dpapi(e, &XorProtector, 0).unwrap();
        v.set_secret(1, COOKIE, e, 0).unwrap();
        v.set_secret(2, "second-cookie", e, 0).unwrap();
        v.set_password(1, "hunter2-PLAINTEXT", e, 0).unwrap();
        v
    }

    #[test]
    fn hkdf_matches_rfc5869_test_case_1() {
        let ikm = [0x0bu8; 22];
        let salt: Vec<u8> = (0u8..=0x0c).collect();
        let info: Vec<u8> = (0xf0u8..=0xf9).collect();
        let okm = hkdf_sha256(&salt, &ikm, &info);
        assert_eq!(to_hex(okm.as_slice()), "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf");
    }

    #[test]
    fn dpapi_vault_converts_with_two_prompts_and_keeps_every_secret() {
        let e = SeqEntropy::new();
        let path = temp("hello-convert");
        let mut v = dpapi_vault_with_secrets(&path, &e);
        let hello = FakeHello::new(7);
        v.convert_to_hello_with(&hello, &e, 5).unwrap();
        assert_eq!(hello.prompts.get(), 2, "signed twice, once each");
        assert_eq!(v.mode(), Some(VaultMode::Hello));
        assert!(v.is_unlocked(), "stays unlocked for the session");
        assert_eq!(v.secret(1).unwrap().unwrap().as_str(), COOKIE);

        // On disk: Hello mode, version 2, no DPAPI key, nothing readable.
        let disk = std::fs::read_to_string(&path).unwrap();
        let json: serde_json::Value = serde_json::from_str(&disk).unwrap();
        assert_eq!(json["mode"], "hello");
        assert_eq!(json["version"], 2);
        assert!(json.get("dek_dpapi").is_none() && json.get("dek_password").is_none() && json.get("dek_recovery").is_none());
        assert!(json["dek_hello"]["challenge"].as_str().unwrap().len() == HELLO_CHALLENGE_LEN * 2);
        assert!(!disk.contains("SECRETCOOKIEVALUE") && !disk.contains("hunter2"));
        assert!(!path.with_extension("tmp").exists());

        // Next session: one prompt unlocks everything.
        let mut v2 = Vault::open(&path).unwrap();
        assert!(!v2.is_unlocked());
        let again = FakeHello::with_key(7);
        v2.unlock_hello(&again, 9).unwrap();
        assert_eq!(again.prompts.get(), 1);
        assert_eq!(v2.secret(1).unwrap().unwrap().as_str(), COOKIE);
        assert_eq!(v2.secret(2).unwrap().unwrap().as_str(), "second-cookie");
        assert_eq!(v2.password(1).unwrap().unwrap().as_str(), "hunter2-PLAINTEXT");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn differing_signatures_refuse_the_conversion_and_change_nothing() {
        let e = SeqEntropy::new();
        let path = temp("hello-unstable");
        let mut v = dpapi_vault_with_secrets(&path, &e);
        let before = std::fs::read(&path).unwrap();
        let mut hello = FakeHello::new(7);
        hello.unstable = true;
        assert_eq!(v.convert_to_hello_with(&hello, &e, 5), Err(VaultError::HelloUnstable));
        assert_eq!(hello.prompts.get(), 2);
        assert_eq!(std::fs::read(&path).unwrap(), before, "the DPAPI vault is untouched");
        assert_eq!(v.mode(), Some(VaultMode::Dpapi));
        assert!(v.is_unlocked());
        let mut v2 = Vault::open(&path).unwrap();
        v2.unlock_dpapi(&XorProtector, 0).unwrap();
        assert_eq!(v2.secret(1).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn cancelling_either_prompt_keeps_the_dpapi_vault_intact() {
        for cancel_at in [1, 2] {
            let e = SeqEntropy::new();
            let path = temp(&format!("hello-cancel{cancel_at}"));
            let mut v = dpapi_vault_with_secrets(&path, &e);
            let before = std::fs::read(&path).unwrap();
            let mut hello = FakeHello::new(7);
            hello.cancel_at = Some(cancel_at);
            assert_eq!(v.convert_to_hello_with(&hello, &e, 5), Err(VaultError::Cancelled));
            assert_eq!(std::fs::read(&path).unwrap(), before);
            assert_eq!(v.mode(), Some(VaultMode::Dpapi));
            let mut v2 = Vault::open(&path).unwrap();
            v2.unlock_dpapi(&XorProtector, 0).unwrap();
            assert_eq!(v2.secret(2).unwrap().unwrap().as_str(), "second-cookie");
            let _ = std::fs::remove_file(&path);
        }
    }

    #[test]
    fn a_locked_or_already_hello_vault_is_not_converted() {
        let e = SeqEntropy::new();
        let path = temp("hello-locked");
        let mut v = dpapi_vault_with_secrets(&path, &e);
        v.lock();
        let hello = FakeHello::new(7);
        assert_eq!(v.convert_to_hello_with(&hello, &e, 0), Err(VaultError::Locked));
        assert_eq!(hello.prompts.get(), 0, "no prompt for a vault that cannot convert");
        v.unlock_dpapi(&XorProtector, 0).unwrap();
        v.convert_to_hello_with(&hello, &e, 0).unwrap();
        assert_eq!(v.convert_to_hello_with(&hello, &e, 0), Err(VaultError::WrongMode));
        assert_eq!(hello.prompts.get(), 2);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_copied_hello_vault_does_not_open_elsewhere_or_with_any_password() {
        let e = SeqEntropy::new();
        let path = temp("hello-copy");
        let mut v = Vault::open(&path).unwrap();
        v.setup_master_password("pw-123456", &e, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        // A master-password vault converts the same way.
        v.convert_to_hello_with(&FakeHello::new(7), &e, 0).unwrap();

        let mut copy = Vault::open(&path).unwrap();
        // Another PC: its own Hello key signs differently.
        assert_eq!(copy.unlock_hello(&FakeHello::with_key(8), 0), Err(VaultError::HelloWrongKey));
        // No Hello key at all (Windows reinstalled): reported, not created.
        let fresh = FakeHello::new(7);
        assert_eq!(copy.unlock_hello(&fresh, 0), Err(VaultError::HelloKeyMissing));
        assert!(!fresh.key_exists.get());
        // The old ways in are gone.
        assert_eq!(copy.unlock_password("pw-123456", 0), Err(VaultError::WrongMode));
        assert_eq!(copy.unlock_dpapi(&XorProtector, 0), Err(VaultError::WrongMode));
        assert_eq!(copy.unlock_recovery("anything", 0), Err(VaultError::WrongMode));
        assert!(!copy.verify_password("pw-123456"));
        assert!(!copy.is_unlocked());
        // Cancelling the prompt leaves it locked; trying again works.
        let mut cancelling = FakeHello::with_key(7);
        cancelling.cancel_at = Some(1);
        assert_eq!(copy.unlock_hello(&cancelling, 0), Err(VaultError::Cancelled));
        assert!(!copy.is_unlocked());
        copy.unlock_hello(&cancelling, 0).unwrap();
        assert_eq!(copy.secret(1).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_fresh_key_confirms_without_changing_the_lock_state() {
        let e = SeqEntropy::new();
        let path = temp("hello-confirm");
        let challenge = new_hello_challenge(&e);
        let hello = FakeHello::new(3);
        let key = hello_key_checked(&hello, &challenge, true).unwrap();
        let mut v = Vault::open(&path).unwrap();
        v.setup_hello(&challenge, &key, &e, 0).unwrap();
        v.set_secret(4, COOKIE, &e, 0).unwrap();
        v.lock();
        let fresh = hello_key(&hello, &v.hello_challenge().unwrap(), false).unwrap();
        assert!(v.hello_key_opens(&fresh));
        assert!(!v.is_unlocked());
        let other = hello_key(&FakeHello::with_key(4), &v.hello_challenge().unwrap(), false).unwrap();
        assert!(!v.hello_key_opens(&other));
        v.unlock_with_hello_key(&fresh, 0).unwrap();
        assert_eq!(v.secret(4).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn older_vault_files_still_open_and_classic_vaults_stay_version_1() {
        let e = SeqEntropy::new();
        // A version 1 file as 0.7.2 wrote it (no dek_hello field).
        let path = temp("hello-v1");
        let mut v = Vault::open(&path).unwrap();
        v.setup_dpapi(&e, &XorProtector, 0).unwrap();
        v.set_secret(1, COOKIE, &e, 0).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(json["version"], 1, "a DPAPI vault is still written as version 1");
        assert!(json.get("dek_hello").is_none());
        let mut legacy = json.clone();
        legacy.as_object_mut().unwrap().remove("require_hello_reveal");
        std::fs::write(&path, serde_json::to_vec_pretty(&legacy).unwrap()).unwrap();
        let mut v1 = Vault::open(&path).unwrap();
        v1.unlock_dpapi(&XorProtector, 0).unwrap();
        assert_eq!(v1.secret(1).unwrap().unwrap().as_str(), COOKIE);

        // A file from a build newer than this one is refused, not misread.
        let mut newer = json.clone();
        newer["version"] = serde_json::json!(VAULT_VERSION + 1);
        std::fs::write(&path, serde_json::to_vec(&newer).unwrap()).unwrap();
        assert!(matches!(Vault::open(&path), Err(VaultError::NewerVersion(4))));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_conversion_cut_off_halfway_still_opens_the_old_way_and_can_run_again() {
        let e = SeqEntropy::new();
        let path = temp("hello-staged");
        let mut v = dpapi_vault_with_secrets(&path, &e);
        // What step 1 leaves on disk if RAM stops before step 3.
        let challenge = new_hello_challenge(&e);
        let key = hello_key_checked(&FakeHello::new(7), &challenge, true).unwrap();
        let dek = v.dek.clone().unwrap();
        v.file.as_mut().unwrap().dek_hello = Some(hello_wrap(&dek, &challenge, &key, &e).unwrap());
        v.save().unwrap();
        let json: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!((json["mode"].as_str(), json["version"].as_u64()), (Some("dpapi"), Some(1)));

        let mut v2 = Vault::open(&path).unwrap();
        assert_eq!(v2.mode(), Some(VaultMode::Dpapi));
        assert_eq!(v2.hello_challenge(), None, "a half-converted vault is not treated as a Hello vault");
        v2.unlock_dpapi(&XorProtector, 0).unwrap();
        v2.convert_to_hello_with(&FakeHello::with_key(7), &e, 0).unwrap();
        let mut v3 = Vault::open(&path).unwrap();
        v3.unlock_hello(&FakeHello::with_key(7), 0).unwrap();
        assert_eq!(v3.secret(1).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn hello_unlock_on_other_modes_is_wrong_mode_without_a_prompt() {
        let e = SeqEntropy::new();
        let path = temp("hello-wrongmode");
        let mut v = dpapi_vault_with_secrets(&path, &e);
        v.lock();
        let hello = FakeHello::with_key(7);
        assert_eq!(v.unlock_hello(&hello, 0), Err(VaultError::WrongMode));
        assert_eq!(hello.prompts.get(), 0);
        assert_eq!(v.hello_challenge(), None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn an_unprotected_vault_opens_by_itself_and_can_be_protected_later() {
        let (e, p) = (SeqEntropy::new(), XorProtector);
        // No protection: sealed cookies, open key beside them, newer format.
        let path = temp("plain");
        let mut v = Vault::open(&path).unwrap();
        v.setup_plain(&e).unwrap();
        assert_eq!(v.mode(), Some(VaultMode::Plain));
        assert!(v.is_unlocked());
        v.set_secret(4, COOKIE, &e, 0).unwrap();
        v.set_password(4, "pw-PLAINTEXT", &e, 0).unwrap();
        let disk = std::fs::read_to_string(&path).unwrap();
        assert!(!disk.contains("SECRETCOOKIEVALUE") && disk.contains("dek_plain") && disk.contains("\"version\": 3"));
        let mut v2 = Vault::open(&path).unwrap();
        assert!(!v2.is_unlocked());
        assert_eq!(v2.unlock_dpapi(&p, 0), Err(VaultError::WrongMode));
        assert_eq!(v2.unlock_recovery("AAAA", 0), Err(VaultError::WrongMode));
        v2.unlock_plain(0).unwrap();
        assert_eq!(v2.secret(4).unwrap().unwrap().as_str(), COOKIE);

        // Protecting it with the Windows account keeps every cookie and drops the open key.
        v2.protect_plain_dpapi(&p).unwrap();
        assert_eq!(v2.mode(), Some(VaultMode::Dpapi));
        let disk = std::fs::read_to_string(&path).unwrap();
        assert!(!disk.contains("dek_plain") && disk.contains("\"version\": 1"));
        let mut v3 = Vault::open(&path).unwrap();
        assert_eq!(v3.unlock_plain(0), Err(VaultError::WrongMode));
        v3.unlock_dpapi(&p, 0).unwrap();
        assert_eq!(v3.secret(4).unwrap().unwrap().as_str(), COOKIE);
        assert_eq!(v3.password(4).unwrap().unwrap().as_str(), "pw-PLAINTEXT");
        // Only an unprotected vault can be protected this way.
        assert_eq!(v3.protect_plain_dpapi(&p), Err(VaultError::WrongMode));
        let _ = std::fs::remove_file(&path);

        // Or with a master password, with a recovery code that works.
        let path = temp("plain-pw");
        let mut v = Vault::open(&path).unwrap();
        v.setup_plain(&e).unwrap();
        v.set_secret(5, COOKIE, &e, 0).unwrap();
        let code = v.protect_plain_password("correct horse", &e).unwrap();
        assert_eq!(v.mode(), Some(VaultMode::MasterPassword));
        assert_eq!(v.auto_lock_secs(), 15 * 60);
        assert!(!std::fs::read_to_string(&path).unwrap().contains("dek_plain"));
        let mut v2 = Vault::open(&path).unwrap();
        v2.unlock_password("correct horse", 0).unwrap();
        assert_eq!(v2.secret(5).unwrap().unwrap().as_str(), COOKIE);
        let mut v3 = Vault::open(&path).unwrap();
        v3.unlock_recovery(code.display(), 0).unwrap();
        assert_eq!(v3.secret(5).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);

        // Or locked to Windows Hello, which also drops the open key.
        let path = temp("plain-hello");
        let hello = FakeHello::new(7);
        let mut v = Vault::open(&path).unwrap();
        v.setup_plain(&e).unwrap();
        v.set_secret(6, COOKIE, &e, 0).unwrap();
        v.convert_to_hello_with(&hello, &e, 0).unwrap();
        assert_eq!(v.mode(), Some(VaultMode::Hello));
        assert!(!std::fs::read_to_string(&path).unwrap().contains("dek_plain"));
        let mut v2 = Vault::open(&path).unwrap();
        v2.unlock_hello(&hello, 0).unwrap();
        assert_eq!(v2.secret(6).unwrap().unwrap().as_str(), COOKIE);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn an_older_build_reads_the_unprotected_format_as_newer() {
        // VAULT_VERSION moved to 3 for it; versions above stay refused.
        let path = temp("plain-newer");
        std::fs::write(&path, br#"{"version":4,"mode":"plain"}"#).unwrap();
        assert!(matches!(Vault::open(&path), Err(VaultError::NewerVersion(4))));
        // The app then holds an empty vault at that path: setting one up
        // over the file is refused, and the file is left as it was.
        let mut empty = Vault::new_unconfigured(&path);
        assert!(empty.is_unreadable());
        assert!(matches!(empty.setup_plain(&SeqEntropy::new()), Err(VaultError::Io(_))));
        assert!(matches!(empty.setup_dpapi(&SeqEntropy::new(), &XorProtector, 0), Err(VaultError::Io(_))));
        assert_eq!(std::fs::read(&path).unwrap(), br#"{"version":4,"mode":"plain"}"#);
        let _ = std::fs::remove_file(&path);
        assert!(!empty.is_unreadable());
    }
}
