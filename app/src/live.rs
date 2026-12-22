//! One open line to a model that hears, thinks and talks at the same time.
//! It hears you while you talk, takes the steps that are already certain, and answers in its own voice.
//! When it acted before you finished, it hears the recording from its beginning again, so no word gets lost.

use crate::{
    agent::{self, Control, Say},
    desktop::{self, Element, Shot, Snapshot, Step},
    net::Net,
    safety,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    future::Future,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{sync::{mpsc, watch}, time::{sleep, sleep_until, timeout, Instant}};

const MOST_STEPS: usize = 150;
/// How long it may say nothing at all when it is its turn. Normally the first sign comes within a second.
const QUIET: Duration = Duration::from_secs(6);
/// It sometimes stops in the middle of a drawing, so it is asked once it goes quiet.
const CHECK: &str = "Compare the newest picture with what they asked for. If a part is still missing or went wrong, carry on right now with the next tool call. If all of it is there, stay completely silent.";
const MOST_CHECKS: usize = 3;
const PATIENCE: Duration = Duration::from_secs(60);
/// The most of a screen it reads, in letters.
const MOST: usize = 16_000;
/// Its key works for a quarter of an hour, so it moves on a little before that.
const GOOD_FOR: Duration = Duration::from_secs(11 * 60);
/// After this long without a word it hangs up.
const IDLE: Duration = Duration::from_secs(90);
/// How many live models the server can try.
const MODELS: usize = 2;

// ---------- what you say ----------

#[derive(Default)]
struct Sound {
    bytes: Vec<u8>,
    /// You said something since the last time it was asked to act.
    fresh: bool,
    /// A good moment to act on what is there: a breath, or a long sentence.
    pause: bool,
    ended: bool,
}

/// One thing you say, while you are still saying it. The sound is 16-bit, 16,000 samples a second.
pub struct Talk {
    pub id: u64,
    sound: Mutex<Sound>,
    /// Goes up with everything that happens here.
    news: watch::Sender<u64>,
}

impl Talk {
    pub fn new(id: u64) -> Self { Self { id, sound: Mutex::default(), news: watch::Sender::new(0) } }
    fn change(&self, how: impl FnOnce(&mut Sound)) {
        how(&mut self.sound.lock().unwrap());
        self.news.send_modify(|n| *n += 1);
    }
    pub fn hear(&self, bytes: &[u8], speech: bool) { self.change(|s| { s.bytes.extend_from_slice(bytes); s.fresh |= speech }) }
    pub fn breathe(&self) { self.change(|s| s.pause = true) }
    pub fn end(&self) { self.change(|s| s.ended = true) }

    /// The same sound as a file.
    fn wav(&self) -> Vec<u8> {
        let sound = self.sound.lock().unwrap();
        let size = sound.bytes.len() as u32;
        let mut out = Vec::with_capacity(44 + sound.bytes.len());
        out.extend(b"RIFF");
        out.extend((36 + size).to_le_bytes());
        out.extend(b"WAVEfmt ");
        out.extend(16u32.to_le_bytes());
        for v in [1u16, 1] { out.extend(v.to_le_bytes()) }
        for v in [16_000u32, 32_000] { out.extend(v.to_le_bytes()) }
        for v in [2u16, 16] { out.extend(v.to_le_bytes()) }
        out.extend(b"data");
        out.extend(size.to_le_bytes());
        out.extend(&sound.bytes);
        out
    }
}

/// Without a live line, what you say becomes text first. The words keep coming while the work goes on.
pub async fn write(talk: &Talk, net: &Net, control: &Control) -> Result<(), String> {
    let mut news = talk.news.subscribe();
    loop {
        news.borrow_and_update();
        let (ended, pause) = { let mut s = talk.sound.lock().unwrap(); (s.ended, std::mem::take(&mut s.pause)) };
        if ended {
            let words = net.listen(talk.wav()).await?;
            if words.is_empty() { return Err("unheard".into()) }
            control.hear(talk.id, &words, true);
            return Ok(());
        }
        if pause {
            // If this one gets lost, all of it follows at the end.
            if let Some(words) = net.listen(talk.wav()).await.ok().filter(|w| !w.is_empty()) { control.hear(talk.id, &words, false) }
        }
        let _ = news.changed().await;
    }
}

// ---------- the line ----------

/// What it can see and do. A stand-in takes its place in the tests.
pub trait Hands: Sync {
    fn look(&self) -> impl Future<Output = Result<Snapshot, String>> + Send;
    fn settle(&self) -> impl Future<Output = Result<Snapshot, String>> + Send;
    fn photograph(&self) -> impl Future<Output = Result<Option<Shot>, String>> + Send;
    fn act(&self, step: Step) -> impl Future<Output = Result<Result<String, String>, String>> + Send;
    /// While it works, your mouse means stop.
    fn working(&self, yes: bool);
}

#[derive(Debug, PartialEq)]
pub enum End {
    /// The line is gone. Whoever takes over gets what was already done.
    Gone(Vec<Value>),
    Failed(String),
}
impl From<String> for End { fn from(e: String) -> Self { End::Failed(e) } }

/// Dropping it hangs up.
pub struct Live {
    out: mpsc::UnboundedSender<Value>,
    messages: mpsc::UnboundedReceiver<Value>,
    /// What it was last shown, so the same screen isn't sent twice.
    shown: String,
    opened: Instant,
}

impl Live {
    pub fn new(out: mpsc::UnboundedSender<Value>, messages: mpsc::UnboundedReceiver<Value>) -> Self {
        Self { out, messages, shown: String::new(), opened: Instant::now() }
    }
    fn good(&self) -> bool { !self.out.is_closed() && self.opened.elapsed() < GOOD_FOR }

    /// Works on what you say, or what you typed, until it is done. Returns your words and the answer.
    /// After an error it may be in the middle of anything, so it must not be used again.
    async fn run<H: Hands>(&mut self, hands: &H, control: &Control, tell: &Say, talk: Option<&Talk>, typed: &str) -> Result<(String, String), End> {
        let mut news = talk.map(|t| t.news.subscribe());
        // A line that broke may have heard some of this already. This one hasn't.
        if let Some(t) = talk { let mut s = t.sound.lock().unwrap(); s.fresh |= !s.bytes.is_empty(); }
        let mut turn = Turn {
            screen: hands.look().await?, line: self, hands, control, tell, talk, typed,
            history: vec![], words: typed.into(), said: String::new(), held: vec![], spoke: false, line_over: false, drew: false, checks: 0, checking: false, kept: String::new(),
            open: false, sent: 0, busy: false, stale: false, told: false, steps: 0, shot: None, size: (0, 0), poked: false, quiet: None,
        };
        tell(json!({ "kind": "thinking" }));
        while !turn.next() {
            let until = turn.quiet.unwrap_or_else(|| Instant::now() + PATIENCE);
            let message = tokio::select! {
                message = turn.line.messages.recv() => message,
                _ = told(&mut news) => continue,
                _ = sleep_until(until) => None,
            };
            match message {
                Some(message) => { turn.hear(message).await?; turn.watch(); }
                None if turn.spoke || turn.checks > 0 => break,
                None => return Err(End::Gone(turn.history)),
            }
        }
        Ok((turn.words, if turn.line_over { turn.kept } else { turn.said.trim().into() }))
    }
}

/// Waits until something happens in what they say.
async fn told(news: &mut Option<watch::Receiver<u64>>) {
    if let Some(news) = news { if news.changed().await.is_ok() { return } }
    std::future::pending().await
}

struct Turn<'a, H> {
    line: &'a mut Live,
    hands: &'a H,
    control: &'a Control,
    tell: &'a Say,
    talk: Option<&'a Talk>,
    typed: &'a str,
    history: Vec<Value>,
    screen: Snapshot,
    words: String,
    said: String,
    /// Its voice, kept back until you are done talking.
    held: Vec<String>,
    spoke: bool,
    /// What it said was on the way to something. What it says next is a new line.
    line_over: bool,
    /// It worked by picture since it was last asked whether all of it is there.
    drew: bool,
    checks: usize,
    checking: bool,
    /// What it had said before it was asked.
    kept: String,
    /// Your recording is on its way to it, up to `sent`.
    open: bool,
    sent: usize,
    /// It is thinking or working.
    busy: bool,
    /// What still comes belongs to something it was interrupted in.
    stale: bool,
    told: bool,
    steps: usize,
    /// A picture it should get with the next answer.
    shot: Option<Shot>,
    /// How big the last picture was.
    size: (i32, i32),
    /// It pressed somewhere in a picture, so it wants to see what that did.
    poked: bool,
    /// Once it is its turn, silence until then means something broke.
    quiet: Option<Instant>,
}

fn input(what: &str, value: Value) -> Value { json!({ "realtimeInput": { what: value } }) }
fn blob(kind: &str, bytes: &[u8]) -> Value { json!({ "mimeType": kind, "data": STANDARD.encode(bytes) }) }

/// The screen as text. A very long one loses the end of its controls, never the list of windows.
fn page(snap: &Snapshot) -> String {
    let all = agent::describe(snap);
    let size = all.chars().count();
    if size <= MOST { return all }
    let (controls, windows) = all.split_at(all.rfind("Open windows:\n").unwrap_or(all.len()));
    let windows: String = windows.chars().take(MOST / 4).collect();
    let mut out: String = controls.chars().take(MOST - windows.chars().count() - 1).collect();
    out.push('\n');
    out + &windows
}

/// Where a control is now, after the screen changed.
fn again(wanted: Option<&Element>, id: usize, now: &[Element]) -> Option<usize> {
    let same = |e: &Element| wanted.is_some_and(|w| w.role == e.role && w.name == e.name);
    if now.get(id).is_some_and(same) { return Some(id) }
    let mut all = now.iter().enumerate().filter(|(_, e)| same(e)).map(|(i, _)| i);
    all.next().filter(|_| all.next().is_none())
}

impl<H: Hands> Turn<'_, H> {
    fn sound<T>(&self, read: impl FnOnce(&mut Sound) -> T) -> Option<T> { self.talk.map(|t| read(&mut t.sound.lock().unwrap())) }
    fn send(&self, message: Value) { let _ = self.line.out.send(message); }
    /// Once it is working, it may think a little longer about what is next.
    fn watch(&mut self) { self.quiet = self.busy.then(|| Instant::now() + if self.steps > 0 && !self.checking { 2 * QUIET } else { QUIET }) }

    /// Nothing that comes after this can change what they want.
    fn sure(&self) -> bool { self.sound(|s| s.ended && !s.fresh).unwrap_or(true) }

    /// Sends whatever it is time for. Says whether everything is done.
    fn next(&mut self) -> bool {
        if self.sure() { self.release() }
        let (fresh, pause, ended) = self.sound(|s| (s.fresh, s.pause, s.ended)).unwrap_or_default();
        if self.busy {
            // It answered half a sentence, and you went on.
            if self.held.is_empty() || !fresh { return false }
            self.stale = true;
            self.rest();
            self.forget();
        }
        if self.talk.is_none() {
            if self.told { return !self.check() }
            self.begin();
            self.hand("finished", &format!("They typed: {}", self.typed));
            return false;
        }
        // A breath during its own turn was forgotten just now.
        let pause = pause && self.sound(|s| s.pause).unwrap_or(false);
        if !self.open && fresh { self.begin(); self.sent = 0 }
        if self.open {
            self.flow();
            if ended { self.hand("finished", "") } else if pause { self.hand("still talking", "") }
            return false;
        }
        if !ended { return false }
        if self.told || self.spoke { return !self.check() }
        self.begin();
        self.hand("finished", "");
        false
    }

    /// Asks whether all of it is there, after work that only a picture can show. Says whether it asked.
    fn check(&mut self) -> bool {
        if !self.drew || self.checks == MOST_CHECKS || self.said.trim_end().ends_with('?') { return false }
        let said = if self.line_over { String::new() } else { self.said.trim().into() };
        self.begin();
        self.hand("check", CHECK);
        // Whatever it says now is new, and if it stays silent the last words were the answer.
        (self.drew, self.checking, self.told, self.line_over, self.kept) = (false, true, true, true, said);
        self.checks += 1;
        self.watch();
        true
    }

    fn begin(&mut self) { self.open = true; self.send(input("activityStart", json!({}))) }

    fn flow(&mut self) {
        let sound = self.sound(|s| s.bytes[self.sent.min(s.bytes.len())..].to_vec()).unwrap_or_default();
        // Long recordings go in pieces of a second.
        for piece in sound.chunks(32_000) { self.send(input("audio", blob("audio/pcm;rate=16000", piece))) }
        self.sent += sound.len();
    }

    /// Its turn.
    fn hand(&mut self, tag: &str, text: &str) {
        let now = page(&self.screen);
        let tag_line = format!("[{tag}]");
        let parts = [text, &tag_line, if now == self.line.shown { "" } else { &now }];
        self.send(input("text", parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n").into()));
        self.send(input("activityEnd", json!({})));
        self.line.shown = now;
        self.open = false;
        self.busy = true;
        self.told = tag == "finished";
        self.sound(|s| { s.fresh = false; s.pause = false });
        self.forget();
        self.watch();
        // From here on their mouse means stop.
        if self.sure() { self.hands.working(true) }
    }

    /// Its turn is over. A breath you took during it says nothing about now.
    fn rest(&mut self) { self.busy = false; self.sound(|s| s.pause = false); }
    fn forget(&mut self) { self.said.clear(); self.held.clear() }

    /// You are done, so it may talk.
    fn release(&mut self) {
        if self.held.is_empty() { return }
        for sound in std::mem::take(&mut self.held) { self.play(&sound) }
        if !self.said.is_empty() { (self.tell)(json!({ "kind": "saying", "text": self.said.trim() })) }
    }
    fn play(&mut self, sound: &str) { self.spoke = true; (self.tell)(json!({ "kind": "sound", "bytes64": sound })) }

    async fn hear(&mut self, message: Value) -> Result<(), End> {
        let content = &message["serverContent"];
        let over = content["turnComplete"] == true;
        if self.stale {
            if over { self.stale = false }
            return Ok(());
        }
        if let Some(calls) = message["toolCall"]["functionCalls"].as_array() { self.work(calls).await? }
        if let Some(words) = content["inputTranscription"]["text"].as_str().map(str::trim).filter(|w| !w.is_empty()) {
            self.words = words.into();
            self.control.asked(words);
            (self.tell)(json!({ "kind": "heard", "text": words }));
        }
        for part in content["modelTurn"]["parts"].as_array().into_iter().flatten() {
            if let Some(sound) = part["inlineData"]["data"].as_str().filter(|s| !s.is_empty()) {
                if self.sure() { self.play(sound) } else { self.held.push(sound.into()) }
            }
        }
        if let Some(words) = content["outputTranscription"]["text"].as_str().filter(|w| !w.is_empty()) {
            if std::mem::take(&mut self.line_over) { self.said.clear() }
            self.said += words;
            if self.sure() { (self.tell)(json!({ "kind": "saying", "text": self.said.trim() })) }
        }
        if over { self.rest() }
        Ok(())
    }

    /// Does what it asked for, one thing after the other, and tells it how that went.
    async fn work(&mut self, calls: &[Value]) -> Result<(), End> {
        // It talked while working, so it isn't done.
        (self.spoke, self.line_over, self.checking) = (false, true, false);
        self.kept.clear();
        let (mut answers, before, mut moved) = (vec![], self.screen.elements.clone(), false);
        for (i, call) in calls.iter().enumerate() {
            let mut result = json!({ "result": self.carry_out(call, &before, &mut moved).await? });
            if i + 1 == calls.len() {
                let now = page(&self.screen);
                if now != self.line.shown { result["screen"] = now.clone().into(); self.line.shown = now }
            }
            if i + 1 == calls.len() && std::mem::take(&mut self.poked) && self.shot.is_none() { self.photograph().await?; }
            let mut answer = json!({ "id": call["id"], "name": call["name"], "response": result });
            // Only as part of an answer does it really see a picture. Sent by itself between turns, it is ignored without a word.
            if let Some(shot) = self.shot.take() { answer["parts"] = json!([{ "inlineData": blob("image/jpeg", &shot.jpeg) }]) }
            answers.push(answer);
        }
        self.send(json!({ "toolResponse": { "functionResponses": answers } }));
        (self.tell)(json!({ "kind": "thinking" }));
        Ok(())
    }

    async fn photograph(&mut self) -> Result<bool, End> {
        self.shot = self.hands.photograph().await?;
        if let Some(shot) = &self.shot { self.size = (shot.width, shot.height) }
        Ok(self.shot.is_some())
    }

    async fn carry_out(&mut self, call: &Value, before: &[Element], moved: &mut bool) -> Result<String, End> {
        self.steps += 1;
        if self.steps > MOST_STEPS { return Err(End::Failed("That took too many steps, so I stopped. Try a smaller piece of it.".into())) }
        let args = &call["args"];
        let mut step = Step {
            action: call["name"].as_str().unwrap_or("").into(),
            // A number can arrive as 5.0, or as "5".
            id: args["id"].as_f64().or_else(|| args["id"].as_str()?.parse().ok()).filter(|n| *n >= 0.0).map(|n| n as usize),
            text: args["text"].as_str().map(Into::into).or_else(|| args["text"].as_i64().map(|n| n.to_string())),
            // It points in thousandths of the picture.
            x: args["x"].as_f64().filter(|_| self.size.0 > 0).map(|x| x * self.size.0 as f64 / 1000.0),
            y: args["y"].as_f64().filter(|_| self.size.1 > 0).map(|y| y * self.size.1 as f64 / 1000.0),
            ask: args["ask"].as_str().map(Into::into),
        };
        if step.action == "drag" {
            if self.size.0 == 0 { return Ok("failed: look first, and drag in that picture".into()) }
            match desktop::strokes(step.text.as_deref().unwrap_or("")) {
                Ok(lines) => step.text = Some(lines.iter().map(|l| l.iter().map(|(x, y)| format!("{:.1},{:.1}", x * self.size.0 as f64 / 1000.0, y * self.size.1 as f64 / 1000.0)).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join("; ")),
                Err(e) => return Ok(format!("failed: {e}")),
            }
        }
        // Several steps at once were all planned for the first screen, so each finds its control again.
        if let Some(id) = step.id.filter(|_| *moved) {
            match again(before.get(id), id, &self.screen.elements) {
                Some(now) => step.id = Some(now),
                None => return Ok("not done: the screen changed".into()),
            }
        }
        let element = match step.id {
            Some(id) => match self.screen.elements.get(id) { Some(e) => Some(e), None => return Ok(format!("failed: there is no {id} on this screen")) },
            None => None,
        };
        // Half a sentence is enough to open something, but not to change anything.
        if !self.sure() && !safety::early(&step, element, &self.screen.process) { return Ok("not done: they are still talking".into()) }
        (self.tell)(json!({ "kind": "doing", "text": agent::label(&step, &self.screen) }));
        if step.action == "look" {
            return Ok(if self.photograph().await? { "here is the picture" } else { "could not take a picture" }.into());
        }
        if let Some(question) = safety::question(&step, element, &self.screen.process) {
            self.hands.working(false); // they need the mouse to answer
            if !agent::ask(self.control, self.tell, question).await { return Err(End::Failed("declined".into())) }
        }
        if self.sure() { self.hands.working(true) }
        let result = self.hands.act(step.clone()).await?.unwrap_or_else(|e| format!("failed: {e}"));
        self.control.did(&step, &self.screen, &result);
        self.screen = self.hands.settle().await?;
        self.drew |= step.action == "drag" || step.id.is_none() && step.x.is_some();
        self.poked |= step.action == "drag" || step.id.is_none() && step.x.is_some();
        *moved = true;
        self.history.push(json!({ "say": "", "steps": [step], "results": [result] }));
        Ok(result)
    }
}

// ---------- keeping one open ----------

/// The live conversation, and what you are saying into it.
#[derive(Default)]
pub struct Lines {
    line: tokio::sync::Mutex<Option<Live>>,
    talk: Mutex<Option<Arc<Talk>>>,
    /// How many live models failed a moment ago, and until when they are left alone.
    skip: Mutex<Option<(usize, Instant)>>,
    used: Mutex<Option<Instant>>,
}

impl Lines {
    /// What you are saying under this number.
    pub fn talk(&self, id: u64) -> Arc<Talk> {
        let mut talk = self.talk.lock().unwrap();
        match &*talk {
            Some(t) if t.id == id => t.clone(),
            _ => talk.insert(Arc::new(Talk::new(id))).clone(),
        }
    }
    fn skip(&self) -> usize { self.skip.lock().unwrap().filter(|(_, until)| *until > Instant::now()).map_or(0, |(n, _)| n) }
    fn failed(&self) {
        let n = self.skip() + 1;
        *self.skip.lock().unwrap() = Some((n, Instant::now() + Duration::from_secs(60)));
    }

    /// Makes sure there is a line in `slot`. Says whether there is.
    async fn open(&self, slot: &mut Option<Live>, net: &Net, about: &Value) -> bool {
        if !slot.as_ref().is_some_and(Live::good) { *slot = None }
        while slot.is_none() && self.skip() < MODELS {
            let mut body = about.clone();
            body["skip"] = self.skip().into();
            match net.live(&body).await { Ok(line) => *slot = Some(line), Err(_) => self.failed() }
        }
        slot.is_some()
    }

    /// Opens the line early, so it is there by the time you are done. Nothing you say or do goes over it yet.
    pub async fn warm(self: &Arc<Self>, net: &Net, about: &Value) {
        // Busy means it is being opened or used already.
        if let Ok(mut slot) = self.line.try_lock() { self.open(&mut slot, net, about).await; }
        self.settle();
    }

    /// After a while of nothing, it hangs up.
    fn settle(self: &Arc<Self>) {
        let now = Instant::now();
        *self.used.lock().unwrap() = Some(now);
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            sleep(IDLE).await;
            if *me.used.lock().unwrap() == Some(now) { if let Ok(mut slot) = me.line.try_lock() { *slot = None } }
        });
    }

    pub async fn hang_up(&self) { *self.line.lock().await = None }

    /// Does it over the live line. `None` when there is no line; `history` then holds what got done before it broke off.
    #[allow(clippy::too_many_arguments)]
    pub async fn run<H: Hands>(self: &Arc<Self>, hands: &H, net: &Net, about: &Value, control: &Control, tell: &Say, talk: Option<&Talk>, typed: &str, history: &mut Vec<Value>) -> Result<Option<(String, String)>, String> {
        for _ in 0..MODELS {
            // Whoever used it before has to let go of it first.
            let taken = timeout(Duration::from_secs(5), async {
                let mut slot = self.line.lock().await;
                self.open(&mut slot, net, about).await;
                slot
            }).await;
            let Ok(mut slot) = taken else { return Ok(None) };
            // Stopped halfway, it is gone with everything it was in the middle of.
            let Some(mut line) = slot.take() else { return Ok(None) };
            match line.run(hands, control, tell, talk, typed).await {
                Ok(done) => { *slot = Some(line); drop(slot); self.settle(); return Ok(Some(done)) }
                Err(End::Failed(why)) => return Err(why),
                Err(End::Gone(done)) => {
                    self.failed();
                    history.extend(done);
                    // Another line can start over, but only while nothing has been done yet.
                    if !history.is_empty() { return Ok(None) }
                }
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::VecDeque;

    fn element(role: &'static str, name: &str) -> Element { Element { role, name: name.into(), ..Default::default() } }
    fn page_of(title: &str, elements: Vec<Element>) -> Snapshot { Snapshot { title: title.into(), process: title.to_lowercase(), elements, ..Default::default() } }

    struct Pretend { screen: Mutex<Snapshot>, done: Mutex<Vec<String>> }
    impl Pretend {
        fn new() -> Self { Self::on(page_of("Desktop", vec![element("button", "Phone"), element("listitem", "YouTube")])) }
        fn on(screen: Snapshot) -> Self { Self { screen: Mutex::new(screen), done: Mutex::default() } }
        fn done(&self) -> Vec<String> { self.done.lock().unwrap().clone() }
    }
    impl Hands for Pretend {
        async fn look(&self) -> Result<Snapshot, String> { Ok(self.screen.lock().unwrap().clone()) }
        async fn settle(&self) -> Result<Snapshot, String> { self.look().await }
        async fn photograph(&self) -> Result<Option<Shot>, String> { Ok(Some(Shot { jpeg: vec![1], width: 16, height: 9 })) }
        async fn act(&self, step: Step) -> Result<Result<String, String>, String> {
            self.done.lock().unwrap().push(format!("{} {}", step.action, step.text.clone().or(step.x.zip(step.y).map(|(x, y)| format!("at {x} {y}"))).unwrap_or_else(|| format!("{:?}", step.id))));
            if step.action == "open" { *self.screen.lock().unwrap() = page_of("YouTube", vec![element("button", "Search"), element("edit", "Search YouTube"), element("button", "Send")]) }
            Ok(Ok("done".into()))
        }
        fn working(&self, _: bool) {}
    }

    type Got = Arc<Mutex<Vec<String>>>;
    /// Answers like the model would: `turns` holds what comes back each time it is its turn, and after each tool answer.
    /// `Got` is everything it was sent, briefly: "(" and ")" around a recording, sound as its bytes.
    fn model(turns: Vec<Vec<Value>>, breaks: bool) -> (Live, Got) {
        let ((out, mut from), (to, messages)) = (mpsc::unbounded_channel::<Value>(), mpsc::unbounded_channel());
        let got = Got::default();
        let (kept, mut turns) = (got.clone(), VecDeque::from(turns));
        tokio::spawn(async move {
            while let Some(m) = from.recv().await {
                let (mut say, mut its_turn) = (String::new(), false);
                if let Some((what, value)) = m["realtimeInput"].as_object().and_then(|o| o.iter().next()) {
                    say = match what.as_str() {
                        "activityStart" => "(".into(),
                        "activityEnd" => { its_turn = true; ")".into() }
                        "text" => value.as_str().unwrap().into(),
                        "audio" => format!("sound:{}", String::from_utf8(STANDARD.decode(value["data"].as_str().unwrap()).unwrap()).unwrap()),
                        _ => "picture".into(),
                    };
                }
                if let Some(answers) = m["toolResponse"]["functionResponses"].as_array() {
                    say = format!("answer {}", answers.iter().map(|a| a["response"]["result"].as_str().unwrap().to_string() + if a["parts"][0]["inlineData"]["data"] == "AQ==" { " (picture)" } else { "" }).collect::<Vec<_>>().join(" + "));
                    its_turn = true;
                }
                kept.lock().unwrap().push(say);
                if its_turn {
                    let Some(next) = turns.pop_front() else { if breaks { return } else { continue } };
                    for message in next { let _ = to.send(message); }
                }
            }
        });
        (Live::new(out, messages), got)
    }
    fn over() -> Value { json!({ "serverContent": { "turnComplete": true } }) }
    fn heard(text: &str) -> Value { json!({ "serverContent": { "inputTranscription": { "text": text } } }) }
    fn says(text: &str) -> Vec<Value> {
        vec![json!({ "serverContent": { "modelTurn": { "parts": [{ "inlineData": { "data": "c291bmQ=" } }] } } }), json!({ "serverContent": { "outputTranscription": { "text": text } } }), over()]
    }
    fn does(calls: &[(&str, Value)]) -> Value { json!({ "toolCall": { "functionCalls": calls.iter().map(|(name, args)| json!({ "id": name, "name": name, "args": args })).collect::<Vec<_>>() } }) }
    fn open() -> (&'static str, Value) { ("open", json!({ "text": "YouTube" })) }
    fn ears() -> (Say, Got) {
        let told = Got::default();
        let into = told.clone();
        (Arc::new(move |v: Value| into.lock().unwrap().push(format!("{} {}", v["kind"].as_str().unwrap(), v["text"].as_str().unwrap_or("")))), told)
    }
    /// Lets everything that can happen now, happen.
    async fn breathe() { sleep(Duration::from_millis(50)).await }
    fn started(told: &Got, what: &str) -> usize { told.lock().unwrap().iter().filter(|t| t.starts_with(what)).count() }

    #[tokio::test(start_paused = true)]
    async fn does_what_you_typed_and_answers_in_its_own_voice() {
        let (hands, (mut live, got), (tell, told)) = (Pretend::new(), model(vec![vec![does(&[open()])], says("There you go. ")], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, None, "youtube please").await, Ok(("youtube please".into(), "There you go.".into())));
        assert_eq!(hands.done(), ["open YouTube"]);
        let got = got.lock().unwrap();
        assert_eq!(got[0], "(");
        assert!(got[1].starts_with("They typed: youtube please\n[finished]\n") && got[1].contains("Window: Desktop"), "{}", got[1]);
        for kind in ["doing", "sound", "saying"] { assert!(started(&told, kind) > 0, "{kind}") }
        assert!(live.good());
    }

    #[tokio::test(start_paused = true)]
    async fn opens_the_app_while_you_talk_then_hears_it_all_again() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, got), (tell, _)) = (model(vec![vec![heard("Open YouTube and"), does(&[open()])], vec![over()], vec![heard("Open YouTube and find a cat"), does(&[("type", json!({ "id": 1.0, "text": "cat" }))])], says("Meow.")], false), ears());
        let you = async {
            breathe().await;
            talk.hear(b"open youtube and ", true); breathe().await;
            assert_eq!(*got.lock().unwrap(), ["(", "sound:open youtube and "]);
            talk.breathe(); breathe().await;
            assert_eq!(hands.done(), ["open YouTube"], "it didn't wait for the rest");
            talk.hear(b"find a ", true); breathe().await;
            assert_eq!(got.lock().unwrap().last().unwrap(), "sound:open youtube and find a ");
            talk.hear(b"cat", true); talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, Some(&talk), ""), you);
        assert_eq!(answer, Ok(("Open YouTube and find a cat".into(), "Meow.".into())));
        assert_eq!(hands.done(), ["open YouTube", "type cat"]);
        assert!(got.lock().unwrap().iter().any(|g| g == "[finished]"), "the same screen isn't sent twice");
    }

    #[tokio::test(start_paused = true)]
    async fn presses_nothing_while_you_talk_and_keeps_quiet() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let press = || vec![does(&[("click", json!({ "id": 0 }))])];
        let ((mut live, got), (tell, told)) = (model(vec![press(), says("Too early!"), press(), says("Now.")], false), ears());
        let you = async {
            breathe().await;
            talk.hear(b"call", true); talk.breathe(); breathe().await;
            assert!(hands.done().is_empty() && got.lock().unwrap().iter().any(|g| g == "answer not done: they are still talking"));
            assert_eq!(started(&told, "sound"), 0, "it kept its mouth shut");
            talk.hear(b" mum", true); talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, Some(&talk), ""), you);
        assert_eq!(answer.unwrap().1, "Now.");
        assert_eq!(hands.done(), ["click Some(0)"]);
        assert_eq!(started(&told, "sound"), 1, "what it said too early is never heard");
    }

    #[tokio::test(start_paused = true)]
    async fn a_breath_at_the_end_is_enough() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, got), (tell, told)) = (model(vec![[vec![heard("How are you")], says("Great!")].concat()], false), ears());
        let you = async {
            talk.hear(b"how are you", true); talk.breathe(); breathe().await;
            assert_eq!(started(&told, "sound"), 0);
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, Some(&talk), ""), you);
        assert_eq!(answer, Ok(("How are you".into(), "Great!".into())));
        assert_eq!(got.lock().unwrap().iter().filter(|g| *g == ")").count(), 1, "it was only asked once");
    }

    #[tokio::test(start_paused = true)]
    async fn asks_before_it_sends_and_no_ends_it() {
        for yes in [true, false] {
            let (hands, control) = (Pretend::on(page_of("Chat", vec![element("button", "Send")])), Control::default());
            let ((mut live, _), (tell, told)) = (model(vec![vec![does(&[("click", json!({ "id": 0 }))])], says("Sent.")], false), ears());
            let you = async {
                sleep(Duration::from_secs(30)).await; // no hurry
                assert!(hands.done().is_empty() && started(&told, "ask Press “Send”?") == 1);
                control.answer(yes);
            };
            let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, None, "send it"), you);
            assert_eq!(answer.map(|a| a.1), if yes { Ok("Sent.".into()) } else { Err(End::Failed("declined".into())) });
            assert_eq!(hands.done().len(), yes as usize);
        }
    }

    #[tokio::test(start_paused = true)]
    async fn steps_planned_together_find_their_controls_again_or_stop() {
        let (hands, (mut live, got), (tell, _)) = (Pretend::new(), model(vec![vec![does(&[open(), ("click", json!({ "id": 1 }))])], says("Hm.")], false), ears());
        live.run(&hands, &Control::default(), &tell, None, "go").await.unwrap();
        assert_eq!(hands.done(), ["open YouTube"]);
        assert!(got.lock().unwrap().iter().any(|g| g == "answer done + not done: the screen changed"));
    }

    #[tokio::test(start_paused = true)]
    async fn when_the_line_breaks_somebody_else_can_carry_on() {
        let (hands, (mut live, _), (tell, _)) = (Pretend::new(), model(vec![vec![does(&[open()])]], true), ears());
        let Err(End::Gone(history)) = live.run(&hands, &Control::default(), &tell, None, "youtube").await else { panic!("it should say so") };
        assert_eq!(history[0]["results"][0], "done");
        assert!(!live.good());
    }

    #[tokio::test(start_paused = true)]
    async fn silence_means_the_line_is_broken_and_a_new_one_hears_everything() {
        let (hands, talk, control, (tell, _)) = (Pretend::new(), Talk::new(1), Control::default(), ears());
        let you = async {
            talk.hear(b"how are", true); talk.breathe();
            for i in 0..20 { sleep(Duration::from_millis(500)).await; talk.hear(b".", i < 3) }
            talk.end();
        };
        let (mut dead, _) = model(vec![], false);
        assert_eq!(tokio::join!(dead.run(&hands, &control, &tell, Some(&talk), ""), you).0, Err(End::Gone(vec![])));
        let (mut live, got) = model(vec![[vec![heard("How are you")], says("Great!")].concat()], false);
        assert_eq!(live.run(&hands, &control, &tell, Some(&talk), "").await.unwrap().1, "Great!");
        assert!(got.lock().unwrap()[1].starts_with("sound:how are.."));
    }

    #[tokio::test(start_paused = true)]
    async fn talks_while_it_works_without_being_done() {
        let line = |words: &str| says(words).into_iter().filter(|m| m["serverContent"]["turnComplete"] != true).collect::<Vec<_>>();
        let (hands, (mut live, _), (tell, told)) = (Pretend::new(), model(vec![
            [line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat(),
            [line("Now the search."), vec![does(&[("type", json!({ "id": 1, "text": "cats" }))])]].concat(),
            says("All there."),
        ], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, None, "find cats").await.unwrap().1, "All there.");
        assert_eq!(hands.done(), ["open YouTube", "type cats"]);
        let told = told.lock().unwrap().iter().filter(|t| t.starts_with("saying") || t.starts_with("doing")).cloned().collect::<Vec<_>>();
        assert!(told[0] == "saying Opening it." && told[1].starts_with("doing") && told[2] == "saying Now the search." && told[3].starts_with("doing") && told[4] == "saying All there.", "{told:?}");
        // When it only talked on the way, there is nothing left to show, and a line that dies halfway is not "done".
        let ((mut live, _), (tell, _)) = (model(vec![[line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat(), vec![over()]], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, None, "find cats").await.unwrap().1, "");
        let ((mut live, _), (tell, _)) = (model(vec![[line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat()], false), ears());
        assert!(matches!(live.run(&hands, &Control::default(), &tell, None, "find cats").await, Err(End::Gone(h)) if h.len() == 1));
    }

    #[tokio::test(start_paused = true)]
    async fn shows_it_a_picture_when_it_wants_to_look() {
        let (hands, (mut live, got), (tell, _)) = (Pretend::new(), model(vec![
            vec![does(&[("click", json!({ "x": 500, "y": 500 }))])],
            vec![does(&[("look", json!({}))])],
            vec![does(&[("click", json!({ "x": 500, "y": 1000 })), ("click", json!({ "x": 250, "y": 0 }))])],
            vec![does(&[("click", json!({ "id": 0 }))])],
            vec![does(&[("drag", json!({ "text": "0,0 500,1000; 250,0 1000,500" }))])],
            says("Switching to the fill tool."),
            // Asked whether that was all, it does the rest. Asked again, it stays silent.
            vec![does(&[("drag", json!({ "text": "0,0 1000,1000" }))])],
            says("A cat."),
            vec![over()],
        ], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, None, "what is this").await.unwrap().1, "A cat.");
        // It points in thousandths, and after pressing in a picture it sees what that did. Without a picture there is no place to press.
        assert_eq!(hands.done(), ["click None", "click at 8 9", "click at 4 0", "click Some(0)", "drag 0.0,0.0 8.0,9.0; 4.0,0.0 16.0,4.5", "drag 0.0,0.0 16.0,9.0"]);
        let got = got.lock().unwrap();
        assert_eq!(got.iter().filter(|g| g.starts_with("answer")).collect::<Vec<_>>(), ["answer done", "answer here is the picture (picture)", "answer done + done (picture)", "answer done", "answer done (picture)", "answer done (picture)"]);
        assert_eq!(got.iter().filter(|g| g.contains("[check]")).count(), 2);
    }

    #[test]
    fn a_long_screen_keeps_its_windows() {
        let mut snap = page_of("Long", (0..300).map(|i| element("button", &format!("{i} {}", "x".repeat(90)))).collect());
        snap.windows = vec![(7, "Mail".into())];
        let page = page(&snap);
        assert!(page.chars().count() <= MOST && page.ends_with("Open windows:\n7 Mail\n"));
    }

    #[test]
    fn writes_a_sound_file_others_can_read() {
        let talk = Talk::new(1);
        talk.hear(&[1, 2, 3, 4], true);
        let file = talk.wav();
        assert_eq!((file.len(), &file[..4], file[40]), (48, &b"RIFF"[..], 4));
    }
}
