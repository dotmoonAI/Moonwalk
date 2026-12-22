//! What Moonwalk remembers about you: two small files on this computer that it edits over time.
//! SOUL.md is how it is with you. MEMORY.md is what it knows about you. You can open, change or erase them.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

const MOST: usize = 40;
const LONGEST: usize = 200;

#[derive(Clone, Default, Debug, PartialEq, Serialize)]
pub struct Notes {
    pub soul: Vec<String>,
    pub memory: Vec<String>,
}

/// One edit: a new line, a line rewritten, or (without text) a line removed.
#[derive(Deserialize, Debug)]
pub struct Edit {
    file: String,
    line: Option<usize>,
    text: Option<String>,
}

pub struct Memory {
    folder: PathBuf,
    /// Goes up when the memory is erased, so a thought from before can't bring it back.
    erased: Mutex<u64>,
}

impl Memory {
    pub fn new(folder: PathBuf) -> Self { Self { folder, erased: Mutex::new(0) } }

    /// Everyone who signs in on this computer gets their own.
    pub fn folder(&self, who: &str) -> PathBuf {
        let name: String = Sha256::digest(who.to_lowercase()).iter().take(8).map(|b| format!("{b:02x}")).collect();
        self.folder.join(name)
    }

    pub fn read(&self, who: &str) -> (Notes, u64) {
        let erased = self.erased.lock().unwrap();
        let folder = self.folder(who);
        (Notes { soul: lines(&folder.join("SOUL.md")), memory: lines(&folder.join("MEMORY.md")) }, *erased)
    }

    pub fn edit(&self, who: &str, edits: Vec<Edit>, when: u64) -> Result<(), String> {
        let erased = self.erased.lock().unwrap();
        if *erased != when || edits.is_empty() {
            return Ok(());
        }
        let folder = self.folder(who);
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        for (key, name, title) in [("soul", "SOUL.md", "How I am with you"), ("memory", "MEMORY.md", "What I know about you")] {
            let file = folder.join(name);
            let before = lines(&file);
            let after = apply(before.clone(), edits.iter().filter(|e| e.file == key));
            if after != before {
                let text = after.iter().fold(format!("# {title}\n\n"), |all, line| all + "- " + line + "\n");
                fs::write(file, text).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn erase(&self, who: &str) -> Result<(), String> {
        let mut erased = self.erased.lock().unwrap();
        *erased += 1;
        for name in ["SOUL.md", "MEMORY.md"] {
            match fs::remove_file(self.folder(who).join(name)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err("I couldn’t erase it. Is the file open somewhere?".into()),
                _ => {}
            }
        }
        Ok(())
    }
}

/// Whether they just said something about themselves, in English or Portuguese.
pub fn worth_noting(said: &str) -> bool {
    let said = format!(" {} ", said.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '\'').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" "));
    ["remember", "forget", "call me", "my name", "i like", "i love", "i hate", "i prefer", "always", "never", "stop saying", "don't say",
     "lembra", "lembre", "esquece", "esqueça", "me chama", "me chame", "meu nome", "gosto", "odeio", "prefiro", "sempre", "nunca"]
        .iter().any(|w| said.contains(&format!(" {w} ")))
}

fn lines(file: &Path) -> Vec<String> {
    let text = fs::read_to_string(file).unwrap_or_default();
    text.lines().map(|l| l.trim().trim_start_matches("- ").trim()).filter(|l| !l.is_empty() && !l.starts_with('#')).map(String::from).take(MOST * 2).collect()
}

fn apply<'a>(lines: Vec<String>, edits: impl Iterator<Item = &'a Edit>) -> Vec<String> {
    let mut old: Vec<Option<String>> = lines.into_iter().map(Some).collect();
    let mut new = Vec::new();
    for edit in edits {
        let text = edit.text.as_deref().map(tidy).filter(|t| !t.is_empty());
        if text.as_deref().is_some_and(secret) {
            continue;
        }
        match (edit.line, text) {
            (Some(at), text) => if let Some(line) = old.get_mut(at) { *line = text },
            (None, Some(text)) => new.push(text),
            _ => {}
        }
    }
    let mut all: Vec<String> = Vec::new();
    for line in old.into_iter().flatten().chain(new) {
        if !all.iter().any(|l| l.eq_ignore_ascii_case(&line)) { all.push(line) }
    }
    // Full? The oldest goes first.
    let extra = all.len().saturating_sub(MOST);
    all.drain(..extra);
    all
}

fn tidy(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    text.trim_start_matches(['-', '#', ' ']).chars().take(LONGEST).collect()
}

/// Card numbers and the like are never written down, whatever the model says.
fn secret(text: &str) -> bool {
    let mut run = 0;
    for c in text.chars() {
        if c.is_ascii_digit() { run += 1 } else if !matches!(c, ' ' | '-' | '.') { run = 0 }
        if run >= 12 { return true }
    }
    let text = text.to_lowercase();
    ["password", "passcode", "senha", "api key", "sk-"].iter().any(|w| text.contains(w))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edit(file: &str, line: Option<usize>, text: Option<&str>) -> Edit {
        Edit { file: file.into(), line, text: text.map(String::from) }
    }

    #[test]
    fn remembers_changes_and_forgets() {
        let memory = Memory::new(std::env::temp_dir().join("moonwalk-memory-test"));
        memory.erase("a@b.c").unwrap();
        let (notes, when) = memory.read("a@b.c");
        assert_eq!(notes, Notes::default());
        memory.edit("a@b.c", vec![edit("memory", None, Some("Their dentist is\n Dr. Sousa")), edit("soul", None, Some("They swear, so swear back"))], when).unwrap();
        memory.edit("a@b.c", vec![edit("memory", Some(0), Some("Their dentist is Dr. Lima")), edit("memory", None, Some("Likes jazz"))], when).unwrap();
        // someone else on this computer sees none of it
        assert_eq!(memory.read("other@b.c").0, Notes::default());
        assert_eq!(memory.read("A@b.c").0, Notes { soul: vec!["They swear, so swear back".into()], memory: vec!["Their dentist is Dr. Lima".into(), "Likes jazz".into()] });
        memory.edit("a@b.c", vec![edit("memory", Some(1), None), edit("memory", Some(9), Some("nowhere"))], when).unwrap();
        assert_eq!(memory.read("a@b.c").0.memory, ["Their dentist is Dr. Lima"]);
        memory.erase("a@b.c").unwrap();
        memory.edit("a@b.c", vec![edit("memory", None, Some("too late"))], when).unwrap();
        assert_eq!(memory.read("a@b.c").0, Notes::default());
    }

    #[test]
    fn notices_when_you_talk_about_yourself() {
        assert!(worth_noting("Hey, call me Max.") && worth_noting("Lembra que eu gosto de jazz") && worth_noting("I hate popups"));
        assert!(!worth_noting("Open Spotify") && !worth_noting("Click the remembered one"));
    }

    #[test]
    fn never_writes_down_secrets_and_stays_small() {
        for text in ["Card 4111 1111 1111 1111", "My password is moon", "sk-abc123"] {
            assert!(apply(vec![], [edit("memory", None, Some(text))].iter()).is_empty(), "{text}");
        }
        assert_eq!(apply(vec![], [edit("memory", None, Some("Born on 12/04/2001"))].iter()).len(), 1);
        let many = apply((0..60).map(|i| format!("fact {i}")).collect(), [].iter());
        assert_eq!((many.len(), many[0].as_str()), (MOST, "fact 20"));
    }
}
