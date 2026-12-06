//! Which process a file or a thread belongs to.
//!
//! Used to tie a Roblox client to its own log file. When several clients
//! start a few seconds apart, the log whose name is nearest in time to a
//! client's start can belong to the client before it (a log is created a
//! few seconds after its process), so time alone shifts every account by
//! one. These answer the question for certain:
//!
//! - [`holders`]: the processes that have the file open (Windows' Restart
//!   Manager, the same thing "file in use" dialogs ask). No special rights
//!   are needed for processes of the same user.
//! - [`thread_owner`]: the process a thread belongs to. Every line of a
//!   Roblox log carries the id of the thread that wrote it.

use std::collections::HashMap;
use std::path::Path;

use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_MORE_DATA, WIN32_ERROR};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
};
use windows::Win32::System::RestartManager::{
    RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY,
    RM_PROCESS_INFO,
};

use crate::util::{wide, Handle};

/// The ids of the processes that have `path` open, or None when Windows
/// could not say.
pub fn holders(path: &Path) -> Option<Vec<u32>> {
    let mut session = 0u32;
    let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
    if unsafe { RmStartSession(&mut session, None, PWSTR(key.as_mut_ptr())) } != WIN32_ERROR(0) {
        return None;
    }
    struct End(u32);
    impl Drop for End {
        fn drop(&mut self) {
            let _ = unsafe { RmEndSession(self.0) };
        }
    }
    let _end = End(session);

    let file = wide(&path.to_string_lossy());
    let files = [PCWSTR(file.as_ptr())];
    if unsafe { RmRegisterResources(session, Some(&files), None, None) } != WIN32_ERROR(0) {
        return None;
    }
    let mut infos: Vec<RM_PROCESS_INFO> = Vec::new();
    for _ in 0..4 {
        let mut needed = 0u32;
        let mut count = infos.len() as u32;
        let mut reasons = 0u32;
        let ptr = if infos.is_empty() { None } else { Some(infos.as_mut_ptr()) };
        let rc = unsafe { RmGetList(session, &mut needed, &mut count, ptr, &mut reasons) };
        if rc == WIN32_ERROR(0) {
            infos.truncate(count as usize);
            return Some(infos.iter().map(|i| i.Process.dwProcessId).collect());
        }
        if rc != ERROR_MORE_DATA {
            return None;
        }
        infos = vec![RM_PROCESS_INFO::default(); needed as usize + 2];
    }
    None
}

/// Every running thread and the process it belongs to.
pub fn thread_owners() -> HashMap<u32, u32> {
    let mut out = HashMap::new();
    let Ok(snap) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) }) else {
        return out;
    };
    let snap = Handle(snap);
    let mut e = THREADENTRY32 { dwSize: std::mem::size_of::<THREADENTRY32>() as u32, ..Default::default() };
    let mut more = unsafe { Thread32First(snap.raw(), &mut e) }.is_ok();
    while more {
        out.insert(e.th32ThreadID, e.th32OwnerProcessID);
        more = unsafe { Thread32Next(snap.raw(), &mut e) }.is_ok();
    }
    out
}

/// The process the thread belongs to, while the thread runs.
pub fn thread_owner(tid: u32) -> Option<u32> {
    thread_owners().get(&tid).copied()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn a_file_this_process_has_open_lists_it() {
        let p = std::env::temp_dir().join(format!("ram-file-owner-{}.log", std::process::id()));
        let mut f = std::fs::File::create(&p).unwrap();
        f.write_all(b"held").unwrap();
        let who = holders(&p).expect("Restart Manager answers");
        assert!(who.contains(&std::process::id()), "{who:?}");
        drop(f);
        let who = holders(&p).expect("Restart Manager answers");
        assert!(!who.contains(&std::process::id()), "closed, so not held: {who:?}");
        let _ = std::fs::remove_file(&p);
    }

    #[test]
    fn this_thread_belongs_to_this_process() {
        let tid = unsafe { windows::Win32::System::Threading::GetCurrentThreadId() };
        assert_eq!(thread_owner(tid), Some(std::process::id()));
    }
}

#[cfg(test)]
mod live {
    /// Prints who holds the file named by RAM_FILE_OWNER_PATH (a live
    /// check against a running Roblox client). Read-only.
    /// `RAM_FILE_OWNER_PATH=... cargo test -p ram-win --lib file_owner::live -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn print_holders() {
        let p = std::env::var("RAM_FILE_OWNER_PATH").expect("RAM_FILE_OWNER_PATH");
        eprintln!("holders: {:?}", super::holders(std::path::Path::new(&p)));
    }
}
