//! Which language Moonwalk talks in. The words themselves are in ui/words.js.
//! Building with MOONWALK_SPEAKS set to "pt" or "en" makes an edition that starts in that language on any computer.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang { #[default] #[serde(alias = "windows")] System, En, Pt }

static PORTUGUESE: AtomicBool = AtomicBool::new(false);

pub fn choose(lang: Lang) {
    let yes = match lang {
        Lang::System => match option_env!("MOONWALK_SPEAKS") {
            Some(language) => language == "pt",
            None => cfg!(feature = "driven") && gift() || crate::os::portuguese(),
        },
        Lang::En => false,
        Lang::Pt => true,
    };
    PORTUGUESE.store(yes, Ordering::Relaxed);
}

/// Whether this is the edition for friends. The test version can be told to be one.
pub fn gift() -> bool { cfg!(feature = "gift") || cfg!(feature = "driven") && std::env::var_os("MOONWALK_GIFT").is_some() }

pub fn portuguese() -> bool { PORTUGUESE.load(Ordering::Relaxed) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_your_choice() {
        choose(Lang::Pt);
        assert!(portuguese());
        choose(Lang::En);
        assert!(!portuguese());
        assert_eq!(serde_json::from_str::<Lang>("\"windows\"").unwrap(), Lang::System); // from before there was more than one
        assert_eq!(serde_json::from_str::<Lang>("\"pt\"").unwrap(), Lang::Pt);
    }
}
