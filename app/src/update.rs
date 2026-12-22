//! The update button. New versions come from Moonwalk's own releases on GitHub, over HTTPS, and have to be exactly the file that was announced.

use serde_json::Value;
use std::path::{Path, PathBuf};

const FROM: &str = "https://github.com/dotmoonAI/Moonwalk/releases/latest/download";

/// Only test builds can look somewhere else.
pub fn from() -> String {
    if cfg!(any(debug_assertions, feature = "driven")) { std::env::var("MOONWALK_UPDATES").unwrap_or(FROM.into()) } else { FROM.into() }
}

fn kind() -> &'static str {
    if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "mac" } else if std::env::var_os("APPIMAGE").is_some() { "appimage" } else { "linux" }
}

fn numbers(version: &str) -> Vec<u32> { version.split('.').map(|n| n.parse().unwrap_or(0)).collect() }

#[derive(Clone, Debug, PartialEq)]
pub struct Newer { pub version: String, pub file: String, pub sha256: String }

/// What is newer than `now` for this kind of computer, if anything is.
pub fn newer(list: &Value, now: &str) -> Option<Newer> {
    let one = &list[kind()];
    let text = |key: &str| one[key].as_str().map(String::from);
    let found = Newer { version: text("version")?, file: text("file")?, sha256: text("sha256")? };
    // The name goes into an address and nowhere else.
    let plain = found.file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    (plain && numbers(&found.version) > numbers(now)).then_some(found)
}

fn aside(exe: &Path) -> PathBuf { exe.with_extension("old") }

/// Puts the new app where the old one is. A running app can't be overwritten, but it can be renamed.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn swap(exe: &Path, new: &[u8]) -> Result<(), String> {
    const NO: &str = "I can’t change my own file here. Move me to another folder and try again.";
    let (fresh, old) = (exe.with_extension("new"), aside(exe));
    let _ = std::fs::remove_file(&old);
    std::fs::write(&fresh, new).map_err(|_| NO)?;
    if std::fs::rename(exe, &old).is_err() { let _ = std::fs::remove_file(&fresh); return Err(NO.into()) }
    if std::fs::rename(&fresh, exe).is_err() { let _ = std::fs::rename(&old, exe); let _ = std::fs::remove_file(&fresh); return Err(NO.into()) }
    Ok(())
}

/// Right after an update, waits until the old one is gone: its file can only be deleted then.
pub fn clean_up() {
    if !cfg!(windows) { return }
    let Ok(exe) = std::env::current_exe() else { return };
    let tries = if std::env::args().any(|a| a == "--updated") { 150 } else { 1 };
    for _ in 0..tries {
        if !aside(&exe).exists() || std::fs::remove_file(aside(&exe)).is_ok() { return }
        if tries > 1 { std::thread::sleep(std::time::Duration::from_millis(100)) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_goes_forward() {
        let list = |version: &str, file: &str| json!({ kind(): { "version": version, "file": file, "sha256": "aa" } });
        for (version, yes) in [("0.5.2", true), ("0.10.0", true), ("1.0.0", true), ("0.5.1", false), ("0.4.9", false), ("", false), ("soon", false)] {
            assert_eq!(newer(&list(version, "Moonwalk.exe"), "0.5.1").is_some(), yes, "{version}");
        }
        assert!(newer(&list("9.0.0", "../../else/where.exe"), "0.5.1").is_none());
        assert!(newer(&json!({}), "0.5.1").is_none() && newer(&json!(null), "0.5.1").is_none());
    }

    #[test]
    fn takes_the_old_ones_place() {
        let folder = std::env::temp_dir().join(format!("moonwalk-swap-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let exe = folder.join("Moonwalk.exe");
        std::fs::write(&exe, "one").unwrap();
        for new in ["two", "three"] {
            swap(&exe, new.as_bytes()).unwrap();
            assert_eq!(std::fs::read_to_string(&exe).unwrap(), new);
            assert!(!exe.with_extension("new").exists() && exe.with_extension("old").exists());
        }
        assert!(swap(&folder.join("nowhere/Moonwalk.exe"), b"x").is_err());
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
