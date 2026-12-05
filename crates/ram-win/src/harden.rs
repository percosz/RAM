//! Keeps other programs out of RAM's own process.
//!
//! While the vault is unlocked its key is in RAM's memory. By default any
//! program running as the same Windows user may open RAM.exe with full
//! access and read that memory. [`restrict_own_process`] replaces the
//! process object's access list so that, for the user's own programs, only
//! these remain:
//!
//! - `PROCESS_QUERY_LIMITED_INFORMATION`: name, path and times, for Task
//!   Manager and the taskbar;
//! - `SYNCHRONIZE`: waiting for RAM to exit (installers, the updater);
//! - `PROCESS_TERMINATE`: ending RAM (Task Manager, the installer).
//!
//! SYSTEM and the Administrators group keep full access. The "owner rights"
//! entry also takes away the owner's implicit right to rewrite this list.
//! RAM itself is unaffected: it works on itself through the
//! `GetCurrentProcess()` pseudo-handle, which always has full access.
//!
//! This is not a defence against software running as administrator, which
//! can read any process.

use ram_core::platform::{PlatformError, PlatformResult};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{LocalFree, ERROR_SUCCESS, HANDLE, HLOCAL};
use windows::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
    ConvertStringSecurityDescriptorToSecurityDescriptorW, GetSecurityInfo, SetSecurityInfo, SDDL_REVISION_1,
    SE_KERNEL_OBJECT,
};
use windows::Win32::Security::{
    GetSecurityDescriptorDacl, GetTokenInformation, TokenUser, ACL, DACL_SECURITY_INFORMATION,
    PROTECTED_DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, TOKEN_QUERY, TOKEN_USER,
};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

use crate::util::{from_wide, map_err, other, wide, Handle};

/// What the user's own programs may still do to RAM.exe:
/// `PROCESS_TERMINATE | PROCESS_QUERY_INFORMATION |
/// PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE`: Task Manager, taskkill
/// and installers can see and end it; nothing can read or write its memory.
pub const USER_ACCESS: u32 = 0x0001 | 0x0400 | 0x1000 | 0x0010_0000;

/// The access list, in SDDL, for a user whose SID is `user_sid`.
pub fn own_process_sddl_for(user_sid: &str) -> String {
    format!("D:P(A;;0x{USER_ACCESS:x};;;OW)(A;;0x{USER_ACCESS:x};;;{user_sid})(A;;GA;;;SY)(A;;GA;;;BA)")
}

/// The SID of the user this process runs as, as a string ("S-1-5-21-…").
pub fn current_user_sid() -> PlatformResult<String> {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }
        .map_err(|e| map_err(&e, "OpenProcessToken"))?;
    let token = Handle(token);
    let mut len = 0u32;
    let _ = unsafe { GetTokenInformation(token.raw(), TokenUser, None, 0, &mut len) };
    if len == 0 {
        return Err(other("GetTokenInformation returned no size"));
    }
    // u64 elements keep the buffer aligned for TOKEN_USER.
    let mut buf = vec![0u64; (len as usize).div_ceil(8)];
    unsafe { GetTokenInformation(token.raw(), TokenUser, Some(buf.as_mut_ptr().cast()), len, &mut len) }
        .map_err(|e| map_err(&e, "GetTokenInformation"))?;
    let user = unsafe { &*(buf.as_ptr() as *const TOKEN_USER) };
    let mut text = PWSTR::null();
    unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) }.map_err(|e| map_err(&e, "ConvertSidToStringSid"))?;
    let sid = unsafe { text.to_string() }.map_err(|_| other("the SID is not text"));
    unsafe {
        let _ = LocalFree(Some(HLOCAL(text.0.cast())));
    }
    sid
}

/// Replaces RAM.exe's own access list (see the module comment). Call once,
/// early at start.
pub fn restrict_own_process() -> PlatformResult<()> {
    let sddl = wide(&own_process_sddl_for(&current_user_sid()?));
    let mut sd = PSECURITY_DESCRIPTOR::default();
    unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(PCWSTR(sddl.as_ptr()), SDDL_REVISION_1, &mut sd, None) }
        .map_err(|e| map_err(&e, "ConvertStringSecurityDescriptorToSecurityDescriptor"))?;
    let result = (|| {
        let mut present = windows::core::BOOL(0);
        let mut defaulted = windows::core::BOOL(0);
        let mut dacl: *mut ACL = std::ptr::null_mut();
        unsafe { GetSecurityDescriptorDacl(sd, &mut present, &mut dacl, &mut defaulted) }
            .map_err(|e| map_err(&e, "GetSecurityDescriptorDacl"))?;
        if !present.as_bool() || dacl.is_null() {
            return Err(other("the access list did not parse"));
        }
        let rc = unsafe {
            SetSecurityInfo(
                GetCurrentProcess(),
                SE_KERNEL_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                None,
                None,
                Some(dacl),
                None,
            )
        };
        if rc != ERROR_SUCCESS {
            return Err(PlatformError::Other { code: rc.0, message: "SetSecurityInfo".into() });
        }
        Ok(())
    })();
    unsafe {
        let _ = LocalFree(Some(HLOCAL(sd.0)));
    }
    result
}

/// RAM.exe's current access list in SDDL, for the log.
pub fn own_process_sddl() -> PlatformResult<String> {
    let mut sd = PSECURITY_DESCRIPTOR::default();
    let rc = unsafe {
        GetSecurityInfo(GetCurrentProcess(), SE_KERNEL_OBJECT, DACL_SECURITY_INFORMATION, None, None, None, None, Some(&mut sd))
    };
    if rc != ERROR_SUCCESS {
        return Err(PlatformError::Other { code: rc.0, message: "GetSecurityInfo".into() });
    }
    let mut text = PWSTR::null();
    let converted = unsafe {
        ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &mut text, None)
    };
    let out = converted
        .map_err(|e| map_err(&e, "ConvertSecurityDescriptorToStringSecurityDescriptor"))
        .and_then(|_| {
            let len = (0..).take_while(|&i| unsafe { *text.0.add(i) } != 0).count();
            Ok(from_wide(unsafe { std::slice::from_raw_parts(text.0, len) }))
        });
    unsafe {
        if !text.0.is_null() {
            let _ = LocalFree(Some(HLOCAL(text.0.cast())));
        }
        let _ = LocalFree(Some(HLOCAL(sd.0)));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_access_list_keeps_terminate_query_and_wait_only() {
        assert_eq!(USER_ACCESS, 0x0010_1401);
        let s = own_process_sddl_for("S-1-5-21-1-2-3-1001");
        assert_eq!(s, "D:P(A;;0x101401;;;OW)(A;;0x101401;;;S-1-5-21-1-2-3-1001)(A;;GA;;;SY)(A;;GA;;;BA)");
    }

    #[test]
    fn the_current_user_has_a_sid() {
        let sid = current_user_sid().unwrap();
        assert!(sid.starts_with("S-1-5-"), "{sid}");
    }

    // Applying the list to this test process is in tests/harden.rs, its own
    // process, so it cannot affect the other tests here.
}
