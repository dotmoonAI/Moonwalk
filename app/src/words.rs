//! Which language Moonwalk talks in. The words themselves are in ui/words.js.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use windows::Win32::Globalization::GetUserDefaultUILanguage;

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang { #[default] Windows, En, Pt }

static PORTUGUESE: AtomicBool = AtomicBool::new(false);

pub fn choose(lang: Lang) {
    let yes = match lang {
        Lang::Windows => gift() || is_portuguese(unsafe { GetUserDefaultUILanguage() }),
        Lang::En => false,
        Lang::Pt => true,
    };
    PORTUGUESE.store(yes, Ordering::Relaxed);
}

/// Whether this is the edition for friends. The test version can be told to be one.
pub fn gift() -> bool { cfg!(feature = "gift") || cfg!(feature = "driven") && std::env::var_os("MOONWALK_GIFT").is_some() }

pub fn portuguese() -> bool { PORTUGUESE.load(Ordering::Relaxed) }

/// The low ten bits are the language, and the rest say which country's.
fn is_portuguese(id: u16) -> bool { id & 0x3ff == 0x16 }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_windows_until_you_choose() {
        assert!(is_portuguese(0x0416) && is_portuguese(0x0816)); // Brazil, Portugal
        assert!(!is_portuguese(0x0409) && !is_portuguese(0x0c0a)); // the United States, Spain
        choose(Lang::Pt);
        assert!(portuguese());
        choose(Lang::En);
        assert!(!portuguese());
        assert_eq!(serde_json::from_str::<Lang>("\"pt\"").unwrap(), Lang::Pt);
    }
}
