//! Manilla, DotMoon's file manager, when it is on this computer and its person said that their AI can open their folders.
//! Moonwalk tells it what to do and Manilla does it, in its own window and only in their own places. Nothing leaves the computer on the way.

use serde_json::{json, Value};
use std::{fs, io::{BufReader, Read, Write}, net::TcpStream, path::{Path, PathBuf}, process::{Command, Stdio}, time::{Duration, Instant}};

const DOES: [&str; 10] = ["look", "find", "read", "make_folder", "move", "copy", "rename", "throw_away", "dress", "undo"];
/// Enough to tidy a very full folder by, and not so much that a conversation drowns in it.
const MOST: usize = 14_000;
const LOST: &str = "Manilla stopped answering. Look again before you go on.";
const CLOSED: &str = "Manilla isn't open to you. They can change that in Manilla: a click on the M at the top right.";

fn home() -> Option<PathBuf> {
    #[cfg(windows)]
    let data = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(not(windows))]
    let data = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")));
    Some(data?.join("com.dotmoon.manilla"))
}
fn open_at(home: &Path) -> bool { fs::read(home.join("settings.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).is_some_and(|s| s["drawer"] == true) }
/// Whether it is here, and they let their AI in.
pub fn open() -> bool { home().is_some_and(|h| open_at(&h)) }

/// `move {"paths": ["Downloads/a.pdf"], "to": "Documents/Taxes"}`: what to do, and with what.
fn wish(text: &str) -> Option<(&str, Value)> {
    let text = text.trim();
    let (what, with) = text.split_at(text.find(|c: char| c.is_whitespace() || c == '{').unwrap_or(text.len()));
    let with: Value = if with.trim().is_empty() { json!({}) } else { serde_json::from_str(with.trim()).ok()? };
    (DOES.contains(&what) && with.is_object()).then_some((what, with))
}

/// What to ask them before it happens. Looking, making a folder, dressing one and undoing change nothing that is theirs.
pub fn question(text: &str) -> Option<String> {
    let (what, with) = wish(text)?;
    let name = |v: &Value| { let v = v.as_str().unwrap_or("").trim_end_matches(['/', '\\']); let name: String = v.rsplit(['/', '\\']).next().unwrap_or("").chars().filter(|c| !c.is_control()).collect(); if name.chars().count() > 32 { name.chars().take(31).collect::<String>() + "…" } else { name } };
    let all = || { let all = with["paths"].as_array().cloned().unwrap_or_default(); let some = all.iter().take(2).map(name).collect::<Vec<_>>().join(", "); if all.len() > 2 { format!("{some} +{}", all.len() - 2) } else { some } };
    Some(match what {
        "move" => format!("Move {} → {}?", all(), name(&with["to"])),
        "copy" => format!("Copy {} → {}?", all(), name(&with["to"])),
        "rename" => format!("Rename {} → {}?", name(&with["path"]), name(&with["name"])),
        "throw_away" => format!("Throw away {}?", all()),
        _ => return None,
    })
}

/// A few words for the notch while it happens.
pub fn label(text: &str) -> &'static str {
    match wish(text).map(|w| w.0) { Some("move" | "copy" | "rename" | "throw_away" | "make_folder") => "Tidying up", Some("dress") => "Dressing a folder", Some("undo") => "Putting it back", _ => "Looking through your files" }
}

pub fn act(text: &str) -> Result<String, String> { act_at(&home().ok_or(CLOSED)?, text) }
fn act_at(home: &Path, text: &str) -> Result<String, String> {
    let (what, with) = wish(text).ok_or_else(|| format!("write one of {}, and then its JSON", DOES.join(", ")))?;
    if !open_at(home) { return Err(CLOSED.into()) }
    let (from, mut started) = (Instant::now(), false);
    loop {
        // The note says where it listens, and what only this account can know.
        let line = fs::read_to_string(home.join("drawer.json")).ok().and_then(|token| { let port: u16 = token.split(' ').next()?.parse().ok()?; Some((TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(2)).ok()?, token)) });
        if let Some((line, token)) = line { return hand(line, &token, what, &with) }
        if !started {
            started = true;
            // It wrote down where it lives the last time it was open.
            let app = fs::read_to_string(home.join("home.txt")).ok().map(PathBuf::from).filter(|p| p.is_file()).ok_or("Manilla is closed. Open it first.")?;
            Command::new(app).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| "Manilla is closed. Open it first.")?;
        }
        if from.elapsed() > Duration::from_secs(20) { return Err("Manilla didn't open. Open it first.".into()) }
        std::thread::sleep(Duration::from_millis(150));
    }
}
fn hand(mut line: TcpStream, token: &str, what: &str, with: &Value) -> Result<String, String> {
    let _ = line.set_read_timeout(Some(Duration::from_secs(120)));
    writeln!(line, "{}", json!({ "token": token, "tool": what, "args": with })).map_err(|_| LOST)?;
    let mut said = String::new();
    BufReader::new(line.take(4 << 20)).read_to_string(&mut said).map_err(|_| LOST)?;
    let answer: Value = serde_json::from_str(&said).map_err(|_| LOST)?;
    match (answer["ok"].as_str(), answer["error"].as_str()) {
        (Some(ok), _) if ok.len() > MOST => Ok(format!("{}\n(there is more: look into one folder, or use find)", ok.char_indices().take_while(|(i, _)| *i < MOST).map(|(_, c)| c).collect::<String>())),
        (Some(ok), _) => Ok(ok.into()),
        (_, Some(error)) => Err(error.into()),
        _ => Err(LOST.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::BufRead, net::TcpListener};

    #[test]
    fn asks_before_it_touches_what_is_theirs() {
        assert_eq!(question(r#"move {"paths":["Downloads/a.pdf"],"to":"Documents/Taxes/"}"#).unwrap(), "Move a.pdf → Taxes?");
        assert_eq!(question(r#"move {"paths":["C:\\x\\a.pdf","b.pdf","c","d"],"to":"D"}"#).unwrap(), "Move a.pdf, b.pdf +2 → D?");
        assert_eq!(question(r#"rename {"path":"Desktop/IMG_1.jpg","name":"Sea.jpg"}"#).unwrap(), "Rename IMG_1.jpg → Sea.jpg?");
        assert_eq!(question(r#"throw_away {"paths":["Downloads/old.zip"]}"#).unwrap(), "Throw away old.zip?");
        for fine in ["look", r#"look {"path":"Downloads"}"#, r#"find{"text":"tax"}"#, r#"make_folder {"path":"Downloads/A"}"#, r#"dress {"path":"Downloads/A","icon":"sea"}"#, "undo"] { assert!(wish(fine).is_some(), "{fine}"); assert!(question(fine).is_none(), "{fine}"); }
        // What it can't read is never done either.
        for wrong in ["", "format {}", "move paths", r#"move ["a"]"#, "Move {}"] { assert!(wish(wrong).is_none(), "{wrong}"); }
    }

    #[test]
    fn hands_over_the_wish_and_brings_back_the_answer() {
        let home = std::env::temp_dir().join(format!("moonwalk-manilla-{}", std::process::id()));
        fs::create_dir_all(&home).unwrap();
        assert_eq!(act_at(&home, "look").unwrap_err(), CLOSED);
        fs::write(home.join("settings.json"), r#"{"drawer":false}"#).unwrap();
        assert_eq!(act_at(&home, "look").unwrap_err(), CLOSED);
        fs::write(home.join("settings.json"), r#"{"drawer":true}"#).unwrap();
        assert!(act_at(&home, "look").unwrap_err().contains("closed"));
        let door = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let token = format!("{} secret", door.local_addr().unwrap().port());
        fs::write(home.join("drawer.json"), &token).unwrap();
        let manilla = std::thread::spawn(move || for answer in [json!({ "ok": "Downloads" }), json!({ "error": "x is not a folder." }), json!({ "ok": "é".repeat(MOST) })] {
            let (mut line, _) = door.accept().unwrap();
            let mut said = String::new();
            std::io::BufReader::new(line.try_clone().unwrap()).read_line(&mut said).unwrap();
            let said: Value = serde_json::from_str(&said).unwrap();
            assert_eq!((said["token"].as_str(), said["tool"].as_str(), said["args"]["path"].as_str()), (Some(token.as_str()), Some("look"), Some("x")));
            line.write_all(answer.to_string().as_bytes()).unwrap();
        });
        let look = || act_at(&home, r#"look {"path":"x"}"#);
        assert_eq!(look().unwrap(), "Downloads");
        assert_eq!(look().unwrap_err(), "x is not a folder.");
        assert!(look().unwrap().ends_with("use find)"));
        manilla.join().unwrap();
        fs::remove_dir_all(home).unwrap();
    }

    /// With the real Manilla, in a home made for this: `HOME=… cargo test -- --ignored real_manilla`
    #[test]
    #[ignore]
    fn tidies_with_the_real_manilla() {
        let down = PathBuf::from(std::env::var_os("HOME").unwrap()).join("Downloads");
        assert!(open());
        let say = |text: &str| { let answer = act(text); println!("{text}\n  {answer:?}"); answer };
        assert!(say("look").unwrap().contains("Downloads"));
        assert!(say(r#"look {"path":"Downloads"}"#).unwrap().contains("bill.pdf"));
        say(r#"make_folder {"path":"Downloads/Taxes"}"#).unwrap();
        say(r#"move {"paths":["Downloads/bill.pdf","Downloads/receipt.pdf"],"to":"Downloads/Taxes"}"#).unwrap();
        assert!(down.join("Taxes/bill.pdf").is_file() && down.join("Taxes/receipt.pdf").is_file() && !down.join("bill.pdf").exists());
        say(r#"dress {"path":"Downloads/Taxes","icon":"money","color":"green"}"#).unwrap();
        say(r#"rename {"path":"Downloads/song.mp3","name":"Our song.mp3"}"#).unwrap();
        assert!(down.join("Our song.mp3").is_file());
        assert!(say(r#"look {"path":"../../etc"}"#).is_err());
        for _ in 0..4 { say("undo").unwrap(); }
        assert!(down.join("bill.pdf").is_file() && down.join("receipt.pdf").is_file() && down.join("song.mp3").is_file() && !down.join("Taxes").exists());
    }
}
