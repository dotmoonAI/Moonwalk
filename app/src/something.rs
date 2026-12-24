//! Something, DotMoon's notes app, when it is on this computer and its person said that their AI can read their notes.
//! Moonwalk can look things up in there and write things down. It can never change or throw away what they wrote.

use crate::manilla::{wish_of, Family};

const DOES: [&str; 5] = ["list_notes", "find_notes", "read_note", "new_note", "add_to_note"];
const SOMETHING: Family = Family {
    name: "Something", id: "com.dotmoon.something", switch: "chain", door: "chain.json", does: &DOES,
    closed: "Something isn't open to you. They can change that in Something: Ctrl and comma, and then the two links of a chain.", more: "use find_notes, or read one note",
};

/// Whether it is here, and they let their AI in.
pub fn open() -> bool { SOMETHING.open() }
pub fn act(text: &str) -> Result<String, String> { SOMETHING.act(text) }

/// A few words for the notch while it happens.
pub fn label(text: &str) -> &'static str {
    match wish_of(&DOES, text).map(|w| w.0) { Some("new_note" | "add_to_note") => "Writing it down", _ => "Looking through your notes" }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manilla::act_at;
    use serde_json::{json, Value};
    use std::{fs, io::{BufRead, Write}, net::TcpListener};

    #[test]
    fn says_what_it_is_doing() {
        assert_eq!(label(r#"new_note {"name":"Ideas","text":"A moon that sings"}"#), "Writing it down");
        for looks in ["list_notes", r#"find_notes {"text":"moon"}"#, "nonsense"] { assert_eq!(label(looks), "Looking through your notes"); }
    }

    #[test]
    fn writes_down_only_where_it_is_let_in() {
        let home = std::env::temp_dir().join(format!("moonwalk-something-{}", std::process::id()));
        fs::create_dir_all(&home).unwrap();
        let add = r#"add_to_note {"note":"Ideas","text":"One more"}"#;
        assert!(act_at(&SOMETHING, &home, add).unwrap_err().contains("isn't open to you"));
        fs::write(home.join("settings.json"), r#"{"chain":true}"#).unwrap();
        assert!(act_at(&SOMETHING, &home, "throw_away {}").unwrap_err().starts_with("write one of list_notes"));
        let door = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        fs::write(home.join("chain.json"), format!("{} secret", door.local_addr().unwrap().port())).unwrap();
        let app = std::thread::spawn(move || {
            let (mut line, _) = door.accept().unwrap();
            let mut said = String::new();
            std::io::BufReader::new(line.try_clone().unwrap()).read_line(&mut said).unwrap();
            let said: Value = serde_json::from_str(&said).unwrap();
            assert_eq!((said["tool"].as_str(), said["args"]["text"].as_str()), (Some("add_to_note"), Some("One more")));
            line.write_all(json!({ "ok": "Added to Ideas." }).to_string().as_bytes()).unwrap();
        });
        assert_eq!(act_at(&SOMETHING, &home, add).unwrap(), "Added to Ideas.");
        app.join().unwrap();
        fs::remove_dir_all(home).unwrap();
    }
}
