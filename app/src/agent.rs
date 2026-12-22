//! The loop: look, think, act, look again.

use crate::{
    desktop::{self, Desktop, Snapshot, Step},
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
use tokio::sync::{oneshot, Notify};

const MAX_TURNS: usize = 30;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Why { Asked, Grabbed }

/// Shared by the running task and the buttons that can stop or answer it.
#[derive(Default)]
pub struct Control {
    stop: Mutex<Option<(Arc<Notify>, Arc<AtomicBool>, Arc<Mutex<Why>>)>>,
    answer: Mutex<Option<oneshot::Sender<bool>>>,
}

impl Default for Why {
    fn default() -> Self { Why::Asked }
}

impl Control {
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
    let mut out = format!("Window: {} ({})\n", snap.title, snap.process);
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
        "open" => format!("Opening {}", short(step.text.as_deref().unwrap_or(""))),
        "focus" => "Switching windows".into(),
        "look" => "Looking".into(),
        _ => "Waiting".into(),
    }
}

pub type Say = Arc<dyn Fn(Value) + Send + Sync>;

/// Runs one request to the end. `tell` sends updates to the interface.
pub async fn run(goal: String, chat: Vec<Value>, desktop: Desktop, net: Arc<Net>, control: Arc<Control>, tell: Say) -> Result<String, String> {
    let (wake, halted, why) = (Arc::new(Notify::new()), Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(Why::Asked)));
    if let Some(old) = control.stop.lock().unwrap().replace((wake.clone(), halted.clone(), why.clone())) {
        old.1.store(true, Ordering::Relaxed);
        old.0.notify_one();
    }
    let flag = halted.clone();
    let _ = desktop.run(move |w| w.cursor.stop = flag).await;

    let working = Arc::new(AtomicBool::new(false));
    let result = tokio::select! {
        r = work(goal, chat, &desktop, &net, &control, &tell, &halted, &working) => r,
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
    goal: String, chat: Vec<Value>, desktop: &Desktop, net: &Net, control: &Arc<Control>, tell: &Say, halted: &Arc<AtomicBool>, working: &Arc<AtomicBool>,
) -> Result<String, String> {
    let mut history: Vec<Value> = Vec::new();
    let mut picture: Option<Value> = None;
    let mut snap = desktop.run(|w| w.look()).await?;
    let mut said = String::new();

    for _ in 0..MAX_TURNS {
        tell(json!({ "kind": "thinking" }));
        let body = json!({ "goal": goal, "chat": chat, "history": history, "screen": describe(&snap), "picture": picture.take() });
        let plan: Plan = serde_json::from_value(net.think(&body).await?).map_err(|_| "I lost my train of thought. Try again.")?;
        if !plan.say.is_empty() {
            said = plan.say.clone();
            tell(json!({ "kind": "say", "text": plan.say }));
        }
        if plan.steps.is_empty() {
            return Ok(said);
        }

        // From the first real step, the user's mouse means stop.
        if !working.swap(true, Ordering::Relaxed) {
            let control = control.clone();
            desktop::watch_mouse(working.clone(), move || control.stop(Why::Grabbed));
        }

        let mut results = Vec::new();
        for step in &plan.steps {
            if halted.load(Ordering::Relaxed) {
                return Err("stopped".into());
            }
            tell(json!({ "kind": "doing", "text": label(step, &snap) }));
            if step.action == "look" {
                picture = desktop.run(|w| w.photograph()).await?.map(|p| json!({ "jpeg": STANDARD.encode(p.jpeg), "width": p.width, "height": p.height }));
                results.push(if picture.is_some() { "picture attached".to_string() } else { "could not take a picture".into() });
                break;
            }
            let element = step.id.and_then(|i| snap.elements.get(i));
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
        if plan.finished && picture.is_none() && !results.iter().any(|r| r.starts_with("failed")) {
            return Ok(said);
        }
        snap = desktop.run(|w| w.settle()).await?;
    }
    Err("That took too many steps, so I stopped. Try a smaller piece of it.".into())
}

async fn ask(control: &Control, tell: &Say, question: String) -> bool {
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
        assert_eq!(describe(&snap), "Window: Notes (notes.exe)\n0 button \"Save\" [focused]\n1 edit \"Pin\" [password]\nOpen windows:\n42 Notes\n");
    }

    #[test]
    fn reads_a_plan() {
        let plan: Plan = serde_json::from_value(json!({ "say": "On it.", "finished": false, "steps": [{ "do": "click", "id": 3, "text": null, "x": null, "y": null, "ask": null }] })).unwrap();
        assert_eq!((plan.steps[0].action.as_str(), plan.steps[0].id), ("click", Some(3)));
    }
}
