//! Which running programs may be holding Roblox's single-instance lock, so
//! the warning that multi-instance is not working can name them.

/// (part of the image name, lowercase; what to call it). Bootstrappers only
/// hold the lock when their own multi-instance option is on, so these are
/// "may hold it", never "holds it".
const KNOWN: &[(&str, &str)] = &[
    ("robloxplayerbeta", "Roblox (a client that was already open when RAM started)"),
    ("roblox account manager", "Roblox Account Manager"),
    ("bloxstrap", "Bloxstrap"),
    ("fishstrap", "Fishstrap"),
    ("froststrap", "Froststrap"),
    ("voidstrap", "Voidstrap"),
    ("multibloxy", "MultiBloxy"),
    ("multiroblox", "a multi-Roblox tool"),
    ("roalt", "RoALT"),
];

/// The known lock holders among running image names (any case), each once,
/// in the order of [`KNOWN`].
pub fn suspects(image_names: &[String]) -> Vec<&'static str> {
    let lower: Vec<String> = image_names.iter().map(|n| n.to_ascii_lowercase()).collect();
    KNOWN
        .iter()
        .filter(|(part, _)| lower.iter().any(|n| n.contains(part)))
        .map(|(_, name)| *name)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_known_holders_once_and_ignores_the_rest() {
        let running: Vec<String> = ["explorer.exe", "RobloxPlayerBeta.exe", "RobloxPlayerBeta.exe", "Bloxstrap.exe", "RAM.exe", "Roblox Account Manager.exe"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(suspects(&running), vec!["Roblox (a client that was already open when RAM started)", "Roblox Account Manager", "Bloxstrap"]);
        assert!(suspects(&["RAM.exe".to_string(), "msedgewebview2.exe".to_string()]).is_empty());
    }
}
