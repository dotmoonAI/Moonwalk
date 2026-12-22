//! "Tell me when it's done." Keeps an eye on one window after the work is over, and speaks up once it happened.
//! Most looks stay on this computer. The AI only sees one when something changed, or when it said it is worth looking again.

use crate::{agent::{self, Say}, desktop::{Desktop, Snapshot}, net::Net};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{sync::{Arc, Mutex}, time::Duration};
use tokio::time::{sleep, Instant};

const MOST: usize = 3;
/// How often it looks for itself.
const BLINK: Duration = Duration::from_secs(3);
/// The least time between two questions to the AI when things keep changing. It grows each time, up to the second.
const SOON: (Duration, Duration) = (Duration::from_secs(8), Duration::from_secs(60));
/// A picture has no words to compare, so it asks at least this often.
const BLIND: Duration = Duration::from_secs(120);
const TOO_LONG: Duration = Duration::from_secs(12 * 60 * 60);
const MOST_FAILURES: usize = 10;

#[derive(Default)]
pub struct Watches {
    list: Mutex<(u64, Vec<(u64, String)>)>,
}

impl Watches {
    pub fn all(&self) -> Vec<String> { self.list.lock().unwrap().1.iter().map(|(_, what)| what.clone()).collect() }
    pub fn stop(&self) -> bool { !std::mem::take(&mut self.list.lock().unwrap().1).is_empty() }

    fn add(&self, what: &str) -> Result<u64, String> {
        let what: String = what.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(300).collect();
        if what.is_empty() { return Err("say what has to happen".into()) }
        let mut list = self.list.lock().unwrap();
        list.1.retain(|(_, w)| !w.eq_ignore_ascii_case(&what));
        if list.1.len() >= MOST { return Err(format!("already keeping an eye on {MOST} things, which is all I can do; stop those first")) }
        list.0 += 1;
        let id = list.0;
        list.1.push((id, what));
        Ok(id)
    }
    fn what(&self, id: u64) -> Option<String> { self.list.lock().unwrap().1.iter().find(|(i, _)| *i == id).map(|(_, what)| what.clone()) }
    fn done(&self, id: u64) { self.list.lock().unwrap().1.retain(|(i, _)| *i != id) }

    /// Starts keeping an eye on `window`. `chat` shows which language they speak.
    pub fn start(self: &Arc<Self>, what: &str, window: isize, desktop: Desktop, net: Arc<Net>, chat: Vec<Value>, tell: Say) -> Result<String, String> {
        let id = self.add(what)?;
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let news = me.keep(id, window, desktop, net, chat).await;
            // Told to stop in the meantime? Then it says nothing.
            if me.what(id).is_none() { return }
            me.done(id);
            tell(json!({ "kind": "news", "text": news }));
        });
        Ok("keeping an eye on it".into())
    }

    async fn keep(&self, id: u64, window: isize, desktop: Desktop, net: Arc<Net>, chat: Vec<Value>) -> String {
        let (started, mut pace, mut sent, mut failures) = (Instant::now(), Pace::new(), (String::new(), vec![]), 0);
        loop {
            sleep(BLINK).await;
            let Some(what) = self.what(id) else { return String::new() };
            if started.elapsed() > TOO_LONG { return "I’ve been watching for twelve hours, so I stopped. Tell me if I should go on.".into() }
            let Ok(seen) = desktop.run(move |w| w.glance(window)).await else { return "I lost sight of it, so I can’t tell you when it happens.".into() };
            let gone = seen.is_none();
            let snap = match seen { Some(s) => s, None => desktop.run(|w| w.glance(crate::desktop::target())).await.ok().flatten().unwrap_or_default() };
            if !gone && !pace.due(&shape(&snap), Instant::now()) { continue }
            let page = agent::describe(&snap);
            let blind = snap.elements.iter().filter(|e| !e.name.is_empty()).count() < 5;
            let picture = if blind && !gone { desktop.run(move |w| w.glimpse(window)).await.ok().flatten() } else { None };
            // Exactly the same as last time says nothing new.
            let now = (page, picture.as_ref().map(|p| p.jpeg.clone()).unwrap_or_default());
            if !gone && now == sent { pace.nothing(Instant::now()); continue }
            let mut body = json!({ "what": what, "screen": now.0, "gone": gone, "chat": chat });
            if let Some(p) = &picture { body["picture"] = json!({ "jpeg": STANDARD.encode(&p.jpeg), "width": p.width, "height": p.height }) }
            sent = now;
            match net.watch(&body).await {
                Ok(answer) => {
                    failures = 0;
                    let said = answer["say"].as_str().unwrap_or("").trim().to_string();
                    if answer["happened"] == true || gone { return if said.is_empty() { if gone { "The window I was watching closed, so I can’t be sure.".into() } else { "It’s done.".into() } } else { said } }
                    let next = Duration::from_secs(answer["next"].as_u64().unwrap_or(60).clamp(15, 600));
                    pace.asked(shape(&snap), if blind { next.min(BLIND) } else { next }, Instant::now());
                }
                Err(why) => {
                    failures += 1;
                    if gone || failures >= MOST_FAILURES { return if why == "offline" { "I can’t keep an eye on it any more, because I can’t reach my AI.".into() } else { why } }
                    pace.asked(shape(&snap), Duration::from_secs(60), Instant::now());
                    // What it didn't get to see still counts as new.
                    sent = Default::default();
                }
            }
        }
    }
}

/// What is on the screen apart from its numbers, so that counting up isn't news but "Done" is.
fn shape(snap: &Snapshot) -> String {
    let all = snap.elements.iter().flat_map(|e| [&e.name, &e.value]).chain([&snap.title]).chain(snap.windows.iter().map(|(_, title)| title));
    all.flat_map(|s| s.chars().chain(['\n'])).filter(|c| !c.is_ascii_digit()).collect()
}

/// When to ask again.
struct Pace { shape: String, asked: Option<Instant>, next: Duration, gap: Duration }
impl Pace {
    fn new() -> Self { Self { shape: String::new(), asked: None, next: Duration::ZERO, gap: SOON.0 } }
    fn due(&self, shape: &str, now: Instant) -> bool {
        let Some(asked) = self.asked else { return true };
        now - asked >= self.next || shape != self.shape && now - asked >= self.gap
    }
    fn asked(&mut self, shape: String, next: Duration, now: Instant) {
        // Things that never sit still, like a chat, get asked about less and less.
        self.gap = if self.asked.is_some() && shape != self.shape { (self.gap * 3 / 2).min(SOON.1) } else { SOON.0 };
        (self.shape, self.next, self.asked) = (shape, next, Some(now));
    }
    fn nothing(&mut self, now: Instant) { self.asked = Some(now) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop::Element;

    fn page(names: &[&str]) -> String { shape(&Snapshot { elements: names.iter().map(|n| Element { name: n.to_string(), ..Default::default() }).collect(), ..Default::default() }) }

    #[test]
    fn asks_when_it_matters() {
        let (at, s) = (Instant::now(), Duration::from_secs);
        let mut pace = Pace::new();
        assert!(pace.due(&page(&["Rendering 2%"]), at));
        pace.asked(page(&["Rendering 2%"]), s(300), at);
        // Counting up isn't news.
        assert!(!pace.due(&page(&["Rendering 57%"]), at + s(200)));
        assert!(pace.due(&page(&["Rendering 57%"]), at + s(300)));
        // Other words are, but not every few seconds.
        assert!(!pace.due(&page(&["Finished"]), at + s(5)));
        assert!(pace.due(&page(&["Finished"]), at + s(8)));
        // A screen that never sits still is asked about less and less.
        let mut now = at;
        for i in 0..20 { now += s(60); pace.asked(page(&[&"x".repeat(i)]), s(600), now); }
        assert!(!pace.due(&page(&["something else"]), now + s(59)));
        assert!(pace.due(&page(&["something else"]), now + s(60)));
    }

    #[test]
    fn keeps_a_few_at_most() {
        let watches = Watches::default();
        assert!(watches.add("  ").is_err());
        let first = watches.add("the export is done").unwrap();
        watches.add("the download is done").unwrap();
        // The same again starts over instead of counting twice.
        let again = watches.add("The export is done").unwrap();
        assert!(watches.what(first).is_none() && watches.what(again).is_some());
        watches.add("Ana replied").unwrap();
        assert!(watches.add("a fourth").is_err());
        watches.done(again);
        assert_eq!(watches.all(), ["the download is done", "Ana replied"]);
        assert!(watches.stop() && !watches.stop());
    }
}
