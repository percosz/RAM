//! The font families installed on this PC, for Settings → Appearance → Font.
//!
//! Read from the registry lists Windows keeps of installed fonts (for every
//! user under HKLM, and fonts installed for this user only under HKCU), so
//! nothing is loaded or rendered here. Entries name font files ("Segoe UI
//! Semibold Italic (TrueType)"); they are reduced to the family names a page
//! can ask for ("Segoe UI").

use std::collections::BTreeMap;

use windows::core::{w, PCWSTR, PWSTR};
use windows::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE,
    KEY_READ,
};

const FONTS_KEY: PCWSTR = w!("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts");

/// Installed font families, sorted and without duplicates.
pub fn installed_families() -> Vec<String> {
    let mut entries = Vec::new();
    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        read_entries(root, &mut entries);
    }
    families(entries.iter().map(|(n, f)| (n.as_str(), f.as_str())))
}

/// (value name, file) pairs of one registry font list.
fn read_entries(root: HKEY, out: &mut Vec<(String, String)>) {
    let mut key = HKEY::default();
    if unsafe { RegOpenKeyExW(root, FONTS_KEY, Some(0), KEY_READ, &mut key) } != ERROR_SUCCESS {
        return;
    }
    let mut name = vec![0u16; 16384];
    let mut data = vec![0u16; 1024];
    for index in 0.. {
        let mut name_len = name.len() as u32;
        let mut data_len = (data.len() * 2) as u32;
        let status = unsafe {
            RegEnumValueW(
                key,
                index,
                Some(PWSTR(name.as_mut_ptr())),
                &mut name_len,
                None,
                None,
                Some(data.as_mut_ptr() as *mut u8),
                Some(&mut data_len),
            )
        };
        if status == ERROR_MORE_DATA {
            // A file path longer than the buffer: the name is still usable.
            continue;
        }
        if status != ERROR_SUCCESS {
            break;
        }
        let n = String::from_utf16_lossy(&name[..name_len as usize]);
        let d = (data_len as usize / 2).min(data.len());
        let f = String::from_utf16_lossy(&data[..d]).trim_end_matches('\0').to_string();
        out.push((n, f));
    }
    unsafe {
        let _ = RegCloseKey(key);
    }
}

/// Words that name a style of a family rather than the family itself.
/// These four are always part of the same family.
const STYLE: &[&str] = &["Italic", "Oblique", "Bold", "Regular"];
/// Weights, which are dropped only when the family without them is
/// installed too ("Segoe UI Semibold" is "Segoe UI"; "Franklin Gothic
/// Medium" has no plain "Franklin Gothic", so it stays).
const WEIGHTS: &[&str] = &[
    "Thin", "Hairline", "ExtraLight", "UltraLight", "Light", "SemiLight", "Semilight", "Book", "Medium", "SemiBold",
    "Semibold", "DemiBold", "Demibold", "ExtraBold", "UltraBold", "Black", "Heavy",
];
/// Icon and symbol fonts: picking one would turn every label into pictures.
const SKIP: &[&str] = &[
    "Webdings", "Wingdings", "Wingdings 2", "Wingdings 3", "Symbol", "Marlett", "Segoe MDL2 Assets",
    "Segoe Fluent Icons", "HoloLens MDL2 Assets",
];

fn strip_words(mut s: &str, words: &[&str]) -> String {
    loop {
        let before = s;
        for w in words {
            if let Some(rest) = s.strip_suffix(w) {
                if let Some(rest) = rest.strip_suffix(' ') {
                    s = rest.trim_end();
                }
            }
        }
        if s == before {
            return s.to_string();
        }
    }
}

/// Family names from registry font entries: `(value name, file)`.
pub fn families<'a>(entries: impl IntoIterator<Item = (&'a str, &'a str)>) -> Vec<String> {
    let mut basic: Vec<String> = Vec::new();
    for (name, file) in entries {
        let lower = file.to_ascii_lowercase();
        let name = name.trim();
        let name = if let Some(n) = name.strip_suffix("(TrueType)").or_else(|| name.strip_suffix("(OpenType)")) {
            n.trim_end()
        } else if [".ttf", ".otf", ".ttc", ".otc"].iter().any(|e| lower.ends_with(e)) {
            name
        } else {
            // Bitmap fonts ("Courier 10,12,15", "Modern (All res)"): the page
            // cannot draw with them.
            continue;
        };
        for part in name.split(" & ") {
            let f = strip_words(part.trim(), STYLE);
            if !f.is_empty() && !f.starts_with('@') {
                basic.push(f);
            }
        }
    }
    let known: std::collections::HashSet<String> = basic.iter().map(|f| f.to_lowercase()).collect();
    // Case-insensitive de-duplication, sorted by name; the first spelling wins.
    let mut out: BTreeMap<String, String> = BTreeMap::new();
    for f in basic {
        let base = strip_words(&strip_words(&f, WEIGHTS), STYLE);
        let fam = if base != f && !base.is_empty() && known.contains(&base.to_lowercase()) { base } else { f };
        if SKIP.iter().any(|s| s.eq_ignore_ascii_case(&fam)) {
            continue;
        }
        out.entry(fam.to_lowercase()).or_insert(fam);
    }
    out.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reduces_registry_names_to_families() {
        let entries = [
            ("Segoe UI (TrueType)", "segoeui.ttf"),
            ("Segoe UI Semibold Italic (TrueType)", "seguisbi.ttf"),
            ("Segoe UI Black (TrueType)", "seguibl.ttf"),
            ("Cambria & Cambria Math (TrueType)", "cambria.ttc"),
            ("Cascadia Code Regular (TrueType)", "CascadiaCode.ttf"),
            ("Franklin Gothic Medium (TrueType)", "framd.ttf"),
            ("Franklin Gothic Medium Italic (TrueType)", "framdit.ttf"),
            ("Yu Gothic Medium & Yu Gothic UI Regular (TrueType)", "YuGothM.ttc"),
            ("Yu Gothic Regular & Yu Gothic UI Semilight (TrueType)", "YuGothR.ttc"),
            ("Courier 10,12,15", "COURE.FON"),
            ("Modern (All res)", "modern.fon"),
            ("Wingdings (TrueType)", "wingding.ttf"),
            ("arial (TrueType)", "arial.ttf"),
            ("Arial Bold (TrueType)", "arialbd.ttf"),
            ("Inter Variable", "C:\\Users\\x\\AppData\\Local\\Microsoft\\Windows\\Fonts\\Inter.ttf"),
        ];
        assert_eq!(
            families(entries.iter().copied()),
            vec![
                "arial",
                "Cambria",
                "Cambria Math",
                "Cascadia Code",
                "Franklin Gothic Medium",
                "Inter Variable",
                "Segoe UI",
                "Yu Gothic",
                "Yu Gothic UI",
            ]
        );
    }

    #[test]
    fn reads_this_pc() {
        let f = installed_families();
        // Every Windows 10 and 11 install has these.
        for want in ["Segoe UI", "Arial", "Consolas"] {
            assert!(f.iter().any(|x| x == want), "{want} missing from {f:?}");
        }
    }
}
