//! Working on a request. Over the live line when there is one, and otherwise in turns: look, think, act, look again.

use crate::{
    os,
    desktop::{self, Desktop, Shot, Snapshot, Step},
    live::{self, Hands, Lines, Talk},
    memory::Notes,
    net::Net,
    safety,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    fmt::Write,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex},
    time::Duration,
};
use tokio::sync::{oneshot, watch, Notify};

const MAX_TURNS: usize = 100;
/// How often it thinks before you finish talking. Each time uses up a request.
const EARLY_TURNS: usize = 3;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Why { Asked, Grabbed }

/// What the user wants, which can still be growing: work starts while they are talking.
#[derive(Clone, Default, Debug)]
pub struct Words {
    id: u64,
    pub text: String,
    pub done: bool,
}

/// Shared by the running task and the buttons that can stop or answer it.
#[derive(Default)]
pub struct Control {
    words: watch::Sender<Words>,
    stop: Mutex<Option<(Arc<Notify>, Arc<AtomicBool>, Arc<Mutex<Why>>)>>,
    answer: Mutex<Option<oneshot::Sender<bool>>>,
}

impl Default for Why {
    fn default() -> Self { Why::Asked }
}

impl Control {
    /// Takes the words so far. No words means never mind. Once a request is done, or replaced, it stays that way.
    pub fn hear(&self, id: u64, text: &str, done: bool) {
        self.words.send_if_modified(|w| {
            let newer = id > w.id || (id == w.id && !w.done);
            if newer { *w = Words { id, text: text.trim().chars().take(4000).collect(), done } }
            newer
        });
    }
    /// The first words of a request, unless newer ones got here before them.
    fn begin(&self, id: u64, text: &str, done: bool) -> watch::Receiver<Words> {
        if self.words.borrow().id < id { self.hear(id, text, done) }
        self.words.subscribe()
    }
    pub fn stop(&self, why: Why) {
        if let Some((wake, halted, reason)) = &*self.stop.lock().unwrap() {
            if !halted.swap(true, Ordering::Relaxed) {
                *reason.lock().unwrap() = why;
            }
            wake.notify_one();
        }
    }
    pub fn answer(&self, yes: bool) {
        if let Some(send) = self.answer.lock().unwrap().take() {
            let _ = send.send(yes);
        }
    }
}

#[derive(Deserialize, Debug)]
struct Plan {
    #[serde(default)]
    say: String,
    #[serde(default)]
    steps: Vec<Step>,
    #[serde(default)]
    finished: bool,
}

/// What the model reads. One short line per element keeps it quick and cheap.
pub fn describe(snap: &Snapshot) -> String {
    let mut out = String::new();
    if !os::ABOUT.is_empty() { let _ = writeln!(out, "Computer: {}", os::ABOUT); }
    let _ = writeln!(out, "Window: {} ({})", snap.title, snap.process);
    for (id, e) in snap.elements.iter().enumerate() {
        let _ = write!(out, "{id} {} \"{}\"", e.role, e.name.replace('"', "'"));
        if !e.value.is_empty() { let _ = write!(out, " = \"{}\"", e.value.replace('"', "'")); }
        if e.password { out.push_str(" [password]"); }
        if !e.state.is_empty() { let _ = write!(out, " [{}]", e.state); }
        out.push('\n');
    }
    out.push_str("Open windows:\n");
    for (id, title) in &snap.windows {
        let _ = writeln!(out, "{id} {title}");
    }
    out
}

/// A few words for the notch while a step runs.
pub fn label(step: &Step, snap: &Snapshot) -> String {
    let name = step.id.and_then(|i| snap.elements.get(i)).map(|e| e.name.as_str()).unwrap_or("");
    let short = |s: &str| if s.chars().count() > 28 { s.chars().take(28).collect::<String>() + "…" } else { s.to_string() };
    match step.action.as_str() {
        "click" | "double_click" | "right_click" if name.is_empty() => "Clicking".into(),
        "click" | "double_click" | "right_click" => format!("Clicking {}", short(name)),
        "type" => "Typing".into(),
        "keys" => format!("Pressing {}", short(step.text.as_deref().unwrap_or(""))),
        "scroll" => "Scrolling".into(),
        "drag" => "Dragging".into(),
        "open" => format!("Opening {}", short(step.text.as_deref().unwrap_or(""))),
        "focus" => "Switching windows".into(),
        "look" => "Looking".into(),
        _ => "Waiting".into(),
    }
}

pub type Say = Arc<dyn Fn(Value) + Send + Sync>;

/// Whether they only kept talking, or changed what they said. The last word may have been cut off.
fn continues(before: &str, now: &str) -> bool {
    let words = |s: &str| s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(String::from).collect::<Vec<_>>();
    let (before, now) = (words(before), words(now));
    now.starts_with(&before[..before.len().saturating_sub(1)])
}

pub struct Request {
    pub id: u64,
    /// What they typed, or nothing when they say it.
    pub text: String,
    pub talk: Option<Arc<Talk>>,
    /// The time where they are, in words.
    pub time: String,
    pub chat: Vec<Value>,
    pub notes: Notes,
}

/// What a new live conversation should know.
pub fn about(notes: &Notes, chat: &[Value], time: &str) -> Value {
    json!({ "device": "computer", "sees": true, "soul": notes.soul, "memory": notes.memory, "chat": chat, "time": time })
}

/// The real eyes and hands, for the live line.
struct Body<'a> { desktop: &'a Desktop, control: &'a Arc<Control>, halted: &'a Arc<AtomicBool>, working: &'a Arc<AtomicBool> }

impl Hands for Body<'_> {
    async fn look(&self) -> Result<Snapshot, String> { self.desktop.run(|w| w.first_look()).await }
    async fn settle(&self) -> Result<Snapshot, String> { self.desktop.run(|w| w.settle()).await }
    async fn photograph(&self) -> Result<Option<Shot>, String> { self.desktop.run(|w| w.photograph()).await }
    async fn act(&self, step: Step) -> Result<Result<String, String>, String> {
        let halt = self.halted.clone();
        self.desktop.run(move |w| if halt.load(Ordering::Relaxed) { Err("stopped".into()) } else { w.act(&step) }).await
    }
    fn working(&self, yes: bool) {
        if yes && !self.working.swap(true, Ordering::Relaxed) {
            let control = self.control.clone();
            desktop::watch_mouse(self.working.clone(), move || control.stop(Why::Grabbed));
        } else if !yes { self.working.store(false, Ordering::Relaxed) }
    }
}

/// Runs one request to the end. `tell` sends updates to the interface. Returns everything they asked, and the answer.
pub async fn run(request: Request, desktop: Desktop, net: Arc<Net>, lines: Arc<Lines>, control: Arc<Control>, tell: Say) -> Result<(String, String), String> {
    let words = control.begin(request.id, &request.text, request.talk.is_none());
    let (wake, halted, why) = (Arc::new(Notify::new()), Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(Why::Asked)));
    if let Some(old) = control.stop.lock().unwrap().replace((wake.clone(), halted.clone(), why.clone())) {
        old.1.store(true, Ordering::Relaxed);
        old.0.notify_one();
    }
    let flag = halted.clone();
    let _ = desktop.run(move |w| w.cursor.stop = flag).await;

    let working = Arc::new(AtomicBool::new(false));
    let everything = async {
        let body = Body { desktop: &desktop, control: &control, halted: &halted, working: &working };
        let (talk, mut history) = (request.talk.clone(), vec![]);
        let about = about(&request.notes, &request.chat, &request.time);
        if let Some(done) = lines.run(&body, &net, &about, &control, &tell, talk.as_deref(), &request.text, &mut history).await? { return Ok(done) }
        // No line, or it broke off. The next one has to hear about this first, so it starts fresh.
        body.working(false);
        let writing = async {
            if let Some(talk) = &talk { live::write(talk, &net, &control).await? }
            std::future::pending::<Result<(), String>>().await
        };
        let done = tokio::select! {
            r = work(request, history, words, &desktop, &net, &control, &tell, &halted, &working) => r,
            Err(e) = writing => Err(e),
        };
        lines.hang_up().await;
        done
    };
    let result = tokio::select! {
        r = everything => r,
        _ = wake.notified() => Err(if *why.lock().unwrap() == Why::Grabbed { "grabbed".into() } else { "stopped".into() }),
    };
    halted.store(true, Ordering::Relaxed);
    working.store(false, Ordering::Relaxed);
    control.answer.lock().unwrap().take();
    let _ = desktop.run(|w| w.cursor.hide()).await;
    result
}

#[allow(clippy::too_many_arguments)]
async fn work(
    request: Request, mut history: Vec<Value>, mut words: watch::Receiver<Words>, desktop: &Desktop, net: &Net, control: &Arc<Control>, tell: &Say, halted: &Arc<AtomicBool>, working: &Arc<AtomicBool>,
) -> Result<(String, String), String> {
    // While they talk, the first words can take a moment.
    while matches!(&*words.borrow_and_update(), w if w.id == request.id && w.text.is_empty() && !w.done) { more(&mut words).await? }
    let mut picture: Option<Value> = None;
    let mut snap = desktop.run(|w| w.first_look()).await?;
    let mut said = String::new();

    let mut turns = [0; 2];

    loop {
        let now = words.borrow_and_update().clone();
        if now.id != request.id || now.text.is_empty() {
            return Err("stopped".into());
        }
        let talking = !now.done;
        turns[talking as usize] += 1;
        if talking && turns[1] > EARLY_TURNS {
            more(&mut words).await?;
            continue;
        }
        if turns[0] > MAX_TURNS {
            return Err("That took too many steps, so I stopped. Try a smaller piece of it.".into());
        }
        tell(json!({ "kind": "thinking" }));
        let body = json!({ "goal": now.text, "talking": talking, "soul": request.notes.soul, "memory": request.notes.memory, "time": request.time, "chat": request.chat, "history": history, "screen": describe(&snap), "picture": picture.take(), "sees": true });
        let plan: Plan = serde_json::from_value(net.think(&body).await?).map_err(|_| "I lost my train of thought. Try again.")?;
        // "Open Spotify. No wait, Discord." That plan is for something they no longer want.
        if !continues(&now.text, &words.borrow().text) {
            continue;
        }
        // It doesn't talk over them.
        if !plan.say.is_empty() && !talking {
            said = plan.say.clone();
            tell(json!({ "kind": "say", "text": plan.say }));
        }
        if plan.steps.is_empty() {
            if talking {
                more(&mut words).await?;
                snap = desktop.run(|w| w.look()).await?;
                continue;
            }
            return Ok((now.text, said));
        }

        // From the first real step, the user's mouse means stop.
        if !working.swap(true, Ordering::Relaxed) {
            let control = control.clone();
            desktop::watch_mouse(working.clone(), move || control.stop(Why::Grabbed));
        }

        let mut results = Vec::new();
        let mut held = false;
        for step in &plan.steps {
            if halted.load(Ordering::Relaxed) {
                return Err("stopped".into());
            }
            let element = step.id.and_then(|i| snap.elements.get(i));
            // Half a sentence is enough to open something, but not to change anything.
            if talking && !safety::early(step, element, &snap.process) {
                results.push("not done: they are still talking".into());
                held = true;
                break;
            }
            if !continues(&now.text, &words.borrow().text) {
                results.push("not done: they changed their mind".into());
                break;
            }
            tell(json!({ "kind": "doing", "text": label(step, &snap) }));
            if step.action == "look" {
                picture = desktop.run(|w| w.photograph()).await?.map(|p| json!({ "jpeg": STANDARD.encode(p.jpeg), "width": p.width, "height": p.height }));
                results.push(if picture.is_some() { "picture attached".to_string() } else { "could not take a picture".into() });
                break;
            }
            if let Some(question) = safety::question(step, element, &snap.process) {
                working.store(false, Ordering::Relaxed); // the user needs the mouse to answer
                if !ask(control, tell, question).await {
                    return Err("declined".into());
                }
                working.store(true, Ordering::Relaxed);
                let control = control.clone();
                desktop::watch_mouse(working.clone(), move || control.stop(Why::Grabbed));
            }
            let (todo, halt) = (step.clone(), halted.clone());
            let done = desktop.run(move |w| if halt.load(Ordering::Relaxed) { Err("stopped".into()) } else { w.act(&todo) }).await?;
            let failed = done.is_err();
            results.push(done.unwrap_or_else(|e| format!("failed: {e}")));
            // Later steps were planned for a screen that isn't there. Look again first.
            if failed {
                break;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
        history.push(json!({ "say": plan.say, "steps": plan.steps, "results": results }));
        if talking {
            if held || plan.finished { more(&mut words).await?; }
        } else if plan.finished && picture.is_none() && !results.iter().any(|r| r.starts_with("failed")) {
            return Ok((now.text, said));
        }
        snap = desktop.run(|w| w.settle()).await?;
    }
}

/// Waits until they say more, or finish.
async fn more(words: &mut watch::Receiver<Words>) -> Result<(), String> {
    match tokio::time::timeout(Duration::from_secs(60), words.changed()).await {
        Ok(Ok(())) => Ok(()),
        _ => Err("stopped".into()),
    }
}

pub async fn ask(control: &Control, tell: &Say, question: String) -> bool {
    let (send, receive) = oneshot::channel();
    *control.answer.lock().unwrap() = Some(send);
    tell(json!({ "kind": "ask", "text": question }));
    matches!(tokio::time::timeout(Duration::from_secs(120), receive).await, Ok(Ok(true)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop::Element;

    #[test]
    fn describes_the_screen_briefly() {
        let snap = Snapshot {
            title: "Notes".into(),
            process: "notes.exe".into(),
            elements: vec![
                Element { role: "button", name: "Save".into(), state: "focused".into(), ..Default::default() },
                Element { role: "edit", name: "Pin".into(), password: true, ..Default::default() },
            ],
            windows: vec![(42, "Notes".into())],
            ..Default::default()
        };
        assert_eq!(describe(&snap).trim_start_matches(&format!("Computer: {}\n", os::ABOUT)), "Window: Notes (notes.exe)\n0 button \"Save\" [focused]\n1 edit \"Pin\" [password]\nOpen windows:\n42 Notes\n");
    }

    #[test]
    fn follows_you_while_you_talk() {
        assert!(continues("Open Spot", "Open Spotify and play some jazz"));
        assert!(continues("open spotify", "Open Spotify."));
        assert!(!continues("Open Spotify and play", "Open Discord and"));
        let control = Control::default();
        let words = control.begin(5, "open", false);
        control.hear(5, "open spotify", false);
        control.begin(5, "open", false); // too late to go back
        assert_eq!(words.borrow().text, "open spotify");
        control.hear(5, "open spotify now", true);
        control.hear(5, "open", false);
        control.hear(4, "older", true);
        assert_eq!((words.borrow().text.as_str(), words.borrow().done), ("open spotify now", true));
        // cancelled before it began
        control.hear(9, "", true);
        assert_eq!(control.begin(9, "send it", true).borrow().text, "");
    }

    #[test]
    fn reads_a_plan() {
        let plan: Plan = serde_json::from_value(json!({ "say": "On it.", "finished": false, "steps": [{ "do": "click", "id": 3, "text": null, "x": null, "y": null, "ask": null }] })).unwrap();
        assert_eq!((plan.steps[0].action.as_str(), plan.steps[0].id), ("click", Some(3)));
    }
}
