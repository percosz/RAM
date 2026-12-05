//! `harden::restrict_own_process` on this test process (its own binary, so
//! no other test shares the restricted process).

use ram_win::harden;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetCurrentProcessId, OpenProcess, OpenProcessToken, SetPriorityClass, ABOVE_NORMAL_PRIORITY_CLASS,
    NORMAL_PRIORITY_CLASS, PROCESS_ACCESS_RIGHTS, PROCESS_DUP_HANDLE, PROCESS_QUERY_INFORMATION,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE, PROCESS_VM_READ, PROCESS_VM_WRITE,
};

fn elevated() -> bool {
    let mut token = HANDLE::default();
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.unwrap();
    let mut e = TOKEN_ELEVATION::default();
    let mut len = 0u32;
    let ok = unsafe {
        GetTokenInformation(token, TokenElevation, Some(&mut e as *mut _ as *mut _), std::mem::size_of::<TOKEN_ELEVATION>() as u32, &mut len)
    };
    unsafe {
        let _ = CloseHandle(token);
    }
    ok.is_ok() && e.TokenIsElevated != 0
}

fn can_open(access: PROCESS_ACCESS_RIGHTS) -> bool {
    match unsafe { OpenProcess(access, false, GetCurrentProcessId()) } {
        Ok(h) => {
            unsafe {
                let _ = CloseHandle(h);
            }
            true
        }
        Err(_) => false,
    }
}

#[test]
fn only_query_wait_and_terminate_are_left_for_the_user() {
    // Before: the user may read its own process's memory.
    assert!(can_open(PROCESS_VM_READ));
    harden::restrict_own_process().unwrap();

    let sddl = harden::own_process_sddl().unwrap();
    assert!(sddl.contains(";;;OW)") && sddl.contains(";;;SY)") && sddl.contains(";;;BA)"), "{sddl}");
    assert!(sddl.starts_with("D:P"), "inheritance is cut: {sddl}");

    // What Task Manager, installers and the updater need still works.
    assert!(can_open(PROCESS_QUERY_LIMITED_INFORMATION));
    assert!(can_open(PROCESS_SYNCHRONIZE));
    assert!(can_open(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE));
    // taskkill /F and Stop-Process also ask for full query rights; those
    // show no memory, so they are allowed and RAM can still be ended.
    assert!(can_open(PROCESS_TERMINATE | PROCESS_QUERY_INFORMATION));

    if elevated() {
        // An administrator keeps full access by design.
        eprintln!("running elevated: the deny checks are skipped");
    } else {
        for (what, access) in [
            ("read memory", PROCESS_VM_READ),
            ("write memory", PROCESS_VM_WRITE),
            ("duplicate handles", PROCESS_DUP_HANDLE),
            ("rewrite the access list (owner rights)", PROCESS_ACCESS_RIGHTS(0x0004_0000)),
            ("take ownership", PROCESS_ACCESS_RIGHTS(0x0008_0000)),
        ] {
            assert!(!can_open(access), "the user can still {what}");
        }
    }

    // The process still works on itself through the pseudo-handle.
    assert!(unsafe { SetPriorityClass(GetCurrentProcess(), ABOVE_NORMAL_PRIORITY_CLASS) }.is_ok());
    assert!(unsafe { SetPriorityClass(GetCurrentProcess(), NORMAL_PRIORITY_CLASS) }.is_ok());
    // Named kernel objects (the Roblox singleton hold) are unaffected.
    let name = format!("RAM_harden_test_{}", std::process::id());
    let hold = ram_win::multi_instance::hold_named(&format!("{name}_m"), &format!("{name}_e")).unwrap();
    assert!(hold.is_held());
    // Applying it twice is harmless.
    harden::restrict_own_process().unwrap();
}
