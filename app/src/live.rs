//! One open line to a model that hears, sees, thinks and talks at the same time.
//! It gets a turn at every little pause you take, so it acts while you are still talking. When you talk over it,
//! it hears you out, and whatever it was doing with its hands is still done once, never twice.

use crate::{
    agent::{self, Control, Say},
    desktop::{self, Element, Shot, Snapshot, Step},
    net::Net,
    safety,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    future::Future,
    pin::Pin,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{sync::{mpsc, watch}, time::{sleep, sleep_until, timeout, Instant}};

const MOST_STEPS: usize = 150;
/// How long it may say nothing at all when it is its turn. Normally the first sign comes within a second.
const QUIET: Duration = Duration::from_secs(6);
/// You went straight on talking: so long your words wait for it to react to the ones before, so they don't stop its hand in mid-air.
const GRACE: Duration = Duration::from_millis(800);
/// It has begun to answer, so its step is on the way. Your words wait this long for it, because they would take it back.
const STEP: Duration = Duration::from_millis(1800);
/// How often it gets a new picture of the screen while you two are at it. More than one a second is not looked at.
const BLINK: Duration = Duration::from_millis(1000);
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
    /// What you typed in between.
    typed: Vec<String>,
    /// You are making words right now.
    speaking: bool,
    /// You said something since the last time it was its turn.
    fresh: bool,
    /// A little pause: its turn.
    pause: bool,
    /// You have been quiet long enough to mean it.
    still: bool,
    /// Goes up with everything you say, so whoever waits for you to finish can't miss it.
    said: u64,
    /// Nothing more is added to this one.
    closed: bool,
}

/// One thing you want, while you are still saying it. The sound is 16-bit, 16,000 samples a second.
pub struct Talk {
    pub id: u64,
    sound: Mutex<Sound>,
    /// Goes up with everything that happens here.
    news: watch::Sender<u64>,
}

impl Talk {
    pub fn new(id: u64) -> Self { Self { id, sound: Mutex::default(), news: watch::Sender::new(0) } }
    /// Says whether it was in time. Afterwards it belongs to the next thing you want.
    fn change(&self, how: impl FnOnce(&mut Sound)) -> bool {
        let mut sound = self.sound.lock().unwrap();
        if sound.closed { return false }
        how(&mut sound);
        drop(sound);
        self.news.send_modify(|n| *n += 1);
        true
    }
    pub fn hear(&self, bytes: &[u8], speech: bool) -> bool {
        self.change(|s| {
            s.bytes.extend_from_slice(bytes);
            if speech { s.said += 1; (s.speaking, s.fresh, s.pause, s.still) = (true, true, false, false) }
        })
    }
    pub fn breathe(&self) -> bool { self.change(|s| { s.speaking = false; s.pause |= s.fresh }) }
    /// That was all, for now.
    pub fn end(&self) -> bool { self.change(|s| { s.speaking = false; s.still = true; s.pause |= s.fresh }) }
    pub fn write(&self, line: &str) -> bool { self.change(|s| { s.typed.push(line.into()); (s.speaking, s.still) = (false, true); s.pause |= s.fresh }) }

    /// Nothing is left to do about it. If you just said something more, it goes on after all.
    fn close(&self) -> bool {
        let mut s = self.sound.lock().unwrap();
        s.closed = !s.fresh && !s.speaking;
        s.closed
    }
    pub fn shut(&self) { self.sound.lock().unwrap().closed = true }
    /// You went on, or you have been quiet long enough. Says whether you are quiet.
    async fn quiet(&self, since: u64) -> bool {
        let mut news = self.news.subscribe();
        let patience = Instant::now() + Duration::from_secs(3);
        loop {
            { let s = self.sound.lock().unwrap(); if s.said != since || s.speaking { return false } if s.still { return true } }
            tokio::select! { _ = news.changed() => {}, _ = sleep_until(patience) => return true }
        }
    }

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
        let (still, pause) = { let mut s = talk.sound.lock().unwrap(); if s.still { s.closed = true } (s.still, std::mem::take(&mut s.pause)) };
        if still {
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

/// What came of it. Nothing said and nothing done means it wasn't meant for Moonwalk.
#[derive(Debug, Default, PartialEq)]
pub struct Done { pub words: String, pub said: String, pub acted: bool }

/// Dropping it hangs up.
pub struct Live {
    out: mpsc::UnboundedSender<Value>,
    messages: mpsc::UnboundedReceiver<Value>,
    /// What it was last shown, so the same screen isn't sent twice.
    shown: String,
    /// It chose to stay quiet and nobody answered that, so the end of that turn comes when somebody talks again.
    owes: bool,
    opened: Instant,
}

impl Live {
    pub fn new(out: mpsc::UnboundedSender<Value>, messages: mpsc::UnboundedReceiver<Value>) -> Self {
        Self { out, messages, shown: String::new(), owes: false, opened: Instant::now() }
    }
    fn good(&self) -> bool { !self.out.is_closed() && self.opened.elapsed() < GOOD_FOR }

    /// Works on what you want until it is done and you are quiet.
    /// After an error it may be in the middle of anything, so it must not be used again.
    async fn run<H: Hands>(&mut self, hands: &H, control: &Control, tell: &Say, talk: &Talk) -> Result<Done, End> {
        // What came after the last one was over is about nothing any more.
        while self.messages.try_recv().is_ok() {}
        let mut news = talk.news.subscribe();
        // A line that broke may have heard some of this already. This one hasn't.
        { let mut s = talk.sound.lock().unwrap(); s.fresh |= !s.bytes.is_empty(); s.pause = s.fresh && !s.speaking; }
        let mut turn = Turn {
            screen: hands.look().await?, shown: vec![], line: self, hands, control, tell, talk,
            history: vec![], words: vec![], said: String::new(), held: vec![], spoke: false, line_over: false, drew: false, checks: 0, checking: false, kept: String::new(),
            open: false, sent: 0, read: 0, busy: false, handed: Instant::now(), reacted: true, alive: false, stale: None, answered: false, lost: vec![], batches: VecDeque::new(), blink: Instant::now(), seen: vec![], blind: false,
            steps: 0, shot: None, size: (0, 0), quiet: None, last: Instant::now(),
        };
        turn.shown = turn.screen.elements.clone();
        tell(json!({ "kind": "thinking" }));
        let mut job: Option<Job> = None;
        loop {
            if turn.next(job.is_some()) && talk.close() { break }
            if job.is_none() { job = turn.start()?; }
            let working = job.is_some();
            let until = turn.wakes(working);
            let message = tokio::select! {
                message = turn.line.messages.recv() => message,
                _ = news.changed() => { turn.last = Instant::now(); continue }
                came = async { job.as_mut().unwrap().await }, if working => { job = None; turn.finish(came?)?; continue }
                _ = sleep_until(until) => if turn.overdue(working) { None } else { continue },
            };
            match message {
                Some(message) => { turn.hear(message)?; turn.watch(); }
                None if turn.spoke || turn.checks > 0 => { talk.shut(); break }
                None => return Err(End::Gone(turn.history)),
            }
        }
        hands.working(false);
        let said = if turn.line_over { std::mem::take(&mut turn.kept) } else { turn.said.trim().into() };
        Ok(Done { words: turn.words.join(" "), said, acted: turn.steps > 0 })
    }
}

/// What its hands or eyes are busy with. One thing at a time, while it goes on listening.
type Job<'a> = Pin<Box<dyn Future<Output = Result<Came, End>> + Send + 'a>>;
enum Came {
    Did { step: Step, result: String, screen: Snapshot },
    Not(&'static str),
    Look(Option<Shot>),
    /// A glance on its own account, with the controls if it was worth reading them.
    Glance(Option<Snapshot>, Option<Shot>),
    /// The picture that goes with its last answer.
    After(Option<Shot>),
}

/// Steps it asked for together, with the answers so far.
struct Batch {
    calls: VecDeque<Value>,
    now: Value,
    answers: Vec<(Value, String)>,
    /// It pressed somewhere in a picture, so it wants to see what that did.
    poked: bool,
    /// You talked over it. It no longer waits for the answer, but it has to know what was still done.
    off: bool,
}

struct Turn<'a, H> {
    line: &'a mut Live,
    hands: &'a H,
    control: &'a Control,
    tell: &'a Say,
    talk: &'a Talk,
    history: Vec<Value>,
    screen: Snapshot,
    /// The controls it was last told about. Its ids mean these.
    shown: Vec<Element>,
    words: Vec<String>,
    said: String,
    /// Its voice, kept back while you are talking. If you go on, it is dropped.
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
    /// Your words are on their way to it, up to `sent`.
    open: bool,
    sent: usize,
    /// How many of the lines you typed it has read.
    read: usize,
    /// It is its turn, since `handed`.
    busy: bool,
    handed: Instant,
    /// It did something with this turn, or is done with it.
    reacted: bool,
    /// It showed any sign of life in this turn.
    alive: bool,
    /// What still comes belongs to something it was interrupted in.
    stale: Option<bool>,
    /// It has said or done something in this turn.
    answered: bool,
    /// What was done while you talked over it.
    lost: Vec<String>,
    batches: VecDeque<Batch>,
    /// When it looks up next.
    blink: Instant,
    /// The last picture it was sent.
    seen: Vec<u8>,
    blind: bool,
    steps: usize,
    /// A picture it should get with the next answer.
    shot: Option<Shot>,
    /// How big the last picture was.
    size: (i32, i32),
    /// Once it is its turn, silence until then means something broke.
    quiet: Option<Instant>,
    /// When anybody last did anything.
    last: Instant,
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

impl<'a, H: Hands> Turn<'a, H> {
    fn sound<T>(&self, read: impl FnOnce(&mut Sound) -> T) -> T { read(&mut self.talk.sound.lock().unwrap()) }
    fn send(&self, message: Value) { let _ = self.line.out.send(message); }
    /// Once it is working, it may think a little longer about what is next.
    fn watch(&mut self) { self.quiet = self.busy.then(|| Instant::now() + if self.steps > 0 && !self.checking { 2 * QUIET } else { QUIET }) }

    /// When to look up again even if nothing happens.
    fn wakes(&self, working: bool) -> Instant {
        let silence = self.quiet.filter(|_| !working).unwrap_or_else(|| Instant::now() + PATIENCE);
        let grace = (self.busy && !self.reacted && self.sound(|s| s.fresh)).then(|| self.handed + self.grace());
        let blink = (!working && self.awake()).then_some(self.blink);
        [Some(silence), grace, blink].into_iter().flatten().min().unwrap()
    }
    /// It has been silent for too long.
    fn overdue(&mut self, working: bool) -> bool {
        if working { return false }
        if self.last.elapsed() >= PATIENCE { return true }
        if self.quiet.is_none_or(|q| Instant::now() < q) { return false }
        // It heard you, and chose to say nothing: that wasn't meant for it.
        if self.alive && !self.spoke && self.batches.is_empty() { self.busy = false; self.quiet = None; return false }
        true
    }
    /// Somebody is talking or working, so the screen matters.
    fn awake(&self) -> bool { !self.blind && (self.open || self.busy) }

    /// Sends whatever it is time for. Says whether everything is done.
    fn next(&mut self, working: bool) -> bool {
        let (speaking, fresh, pause, still) = self.sound(|s| (s.speaking, s.fresh, s.pause, s.still));
        if !speaking { self.release() }
        if fresh {
            if !self.open {
                if self.busy && !self.reacted && self.handed.elapsed() < self.grace() { return false }
                self.begin();
            }
            self.flow();
            if pause { self.hand("", "") }
            return false;
        }
        if self.open { self.flow(); return false }
        let typed = self.sound(|s| s.typed.get(self.read).cloned());
        if let Some(line) = typed {
            self.read += 1;
            self.words.push(line.clone());
            self.control.asked(&self.words.join(" "));
            self.begin();
            self.hand("finished", &format!("They typed: {line}"));
            return false;
        }
        !self.busy && !working && self.batches.is_empty() && still && !self.check()
    }

    /// Asks whether all of it is there, after work that only a picture can show. Says whether it asked.
    fn check(&mut self) -> bool {
        if !self.drew || self.checks == MOST_CHECKS || self.said.trim_end().ends_with('?') { return false }
        let said = if self.line_over { String::new() } else { self.said.trim().into() };
        self.begin();
        self.hand("check", CHECK);
        // Whatever it says now is new, and if it stays silent the last words were the answer.
        (self.drew, self.checking, self.line_over, self.kept) = (false, true, true, said);
        self.checks += 1;
        self.watch();
        true
    }

    /// You start. Whatever it was in the middle of is over.
    fn begin(&mut self) {
        self.open = true;
        if std::mem::take(&mut self.line.owes) { self.stale = Some(true) }
        else if self.busy { self.stale = Some(self.answered) }
        (self.busy, self.quiet) = (false, None);
        self.held.clear();
        // The step it had just decided on still goes through, and it hears about that. What it planned after it is off.
        for (i, batch) in self.batches.iter_mut().enumerate() { batch.off = true; batch.calls.truncate((i == 0 && batch.now.is_null()) as usize); }
        // From here on it may be you who moves the mouse.
        if self.sound(|s| s.speaking) { self.hands.working(false) }
        self.blink = Instant::now();
        self.send(input("activityStart", json!({})));
    }

    fn flow(&mut self) {
        let sound = self.sound(|s| s.bytes[self.sent.min(s.bytes.len())..].to_vec());
        // Long recordings go in pieces of a second.
        for piece in sound.chunks(32_000) { self.send(input("audio", blob("audio/pcm;rate=16000", piece))) }
        self.sent += sound.len();
    }

    fn grace(&self) -> Duration { if self.said.is_empty() { GRACE } else { STEP } }

    /// Its turn.
    fn hand(&mut self, tag: &str, text: &str) {
        let now = page(&self.screen);
        let tag = if tag.is_empty() { String::new() } else { format!("[{tag}]") };
        let lost = if self.lost.is_empty() { String::new() } else { format!("[already done: {}]", std::mem::take(&mut self.lost).join("; ")) };
        let parts = [&lost[..], text, &tag[..], if now == self.line.shown { "" } else { &now }].into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n");
        if !parts.is_empty() { self.send(input("text", parts.into())) }
        self.send(input("activityEnd", json!({})));
        self.line.shown = now;
        self.shown = self.screen.elements.clone();
        self.sound(|s| { s.fresh = false; s.pause = false });
        self.last = Instant::now();
        (self.open, self.busy, self.answered, self.reacted, self.alive, self.handed) = (false, true, false, false, false, Instant::now());
        if self.line_over { self.kept.clear() }
        (self.spoke, self.line_over) = (false, false);
        self.said.clear();
        self.held.clear();
        self.watch();
    }

    /// You are quiet, so it may talk.
    fn release(&mut self) {
        if self.held.is_empty() { return }
        for sound in std::mem::take(&mut self.held) { self.play(&sound) }
        if !self.said.is_empty() { (self.tell)(json!({ "kind": "saying", "text": self.said.trim() })) }
    }
    fn play(&mut self, sound: &str) { self.spoke = true; (self.tell)(json!({ "kind": "sound", "bytes64": sound })) }

    fn hear(&mut self, message: Value) -> Result<(), End> {
        let content = &message["serverContent"];
        let over = content["turnComplete"] == true;
        let yours = content["inputTranscription"]["text"].as_str().map(str::trim).filter(|w| !w.is_empty());
        if let Some(words) = yours {
            self.words.push(words.into());
            let all = self.words.join(" ");
            self.control.asked(&all);
            (self.tell)(json!({ "kind": "heard", "text": all }));
        }
        if let Some(answering) = self.stale {
            // The end of the turn you talked over can still come after your new words. That isn't the answer to them.
            if over { self.stale = None; return Ok(()) }
            // Had it said nothing yet back then? Then there may be no such end, and this is about the new words already.
            if self.open || content["interrupted"] == true || answering && yours.is_none() { return Ok(()) }
            self.stale = None;
        }
        // Nothing is its turn while you have the word.
        if self.open { return Ok(()) }
        self.alive = true;
        self.answered |= content["modelTurn"].is_object() || content["outputTranscription"].is_object() || message["toolCall"].is_object();
        self.last = Instant::now();
        if message["toolCall"]["functionCalls"].as_array().is_some_and(|c| c.iter().all(|c| c["name"] == "let_them_talk")) {
            // That wasn't meant for it, or you aren't done yet.
            self.line.owes = true;
            (self.busy, self.reacted, self.quiet) = (false, true, None);
            return Ok(());
        }
        if let Some(calls) = message["toolCall"]["functionCalls"].as_array() {
            // It talked while working, so it isn't done.
            (self.spoke, self.line_over, self.checking, self.reacted) = (false, true, false, true);
            self.kept.clear();
            self.batches.push_back(Batch { calls: calls.iter().cloned().collect(), now: Value::Null, answers: vec![], poked: false, off: false });
        }
        let speaking = self.sound(|s| s.speaking);
        for part in content["modelTurn"]["parts"].as_array().into_iter().flatten() {
            if let Some(sound) = part["inlineData"]["data"].as_str().filter(|s| !s.is_empty()) {
                if speaking { self.held.push(sound.into()) } else { self.play(sound) }
            }
        }
        if let Some(words) = content["outputTranscription"]["text"].as_str().filter(|w| !w.is_empty()) {
            if std::mem::take(&mut self.line_over) { self.said.clear() }
            self.said += words;
            // Words to read don't get in your way, so those can come while you talk.
            (self.tell)(json!({ "kind": "saying", "text": self.said.trim(), "held": speaking }))
        }
        if over { self.busy = false; self.reacted = true; self.quiet = None }
        Ok(())
    }

    // ---------- its hands and eyes ----------

    /// The next thing for its hands, or for its eyes when those are free.
    fn start(&mut self) -> Result<Option<Job<'a>>, End> {
        while let Some(batch) = self.batches.front_mut() {
            if let Some(call) = batch.calls.pop_front() {
                batch.now = call.clone();
                match self.prepare(&call)? {
                    Ok(job) => return Ok(Some(job)),
                    Err(why) => self.batches[0].answers.push((call, why)),
                }
            } else if std::mem::take(&mut batch.poked) && self.shot.is_none() && !batch.off {
                let hands = self.hands;
                return Ok(Some(Box::pin(async move { Ok(Came::After(hands.photograph().await?)) })));
            } else {
                self.reply();
            }
        }
        if !self.awake() || Instant::now() < self.blink { return Ok(None) }
        self.blink = Instant::now() + BLINK;
        // Reading all the controls takes longer than a picture, so that is for when you have the word.
        let (hands, read) = (self.hands, self.open);
        Ok(Some(Box::pin(async move { Ok(Came::Glance(if read { hands.look().await.ok() } else { None }, hands.photograph().await.unwrap_or(None))) })))
    }

    /// Tells it how that went.
    fn reply(&mut self) {
        let Some(batch) = self.batches.pop_front() else { return };
        if batch.off { return }
        let (now, last) = (page(&self.screen), batch.answers.len().saturating_sub(1));
        let mut answers = vec![];
        for (i, (call, result)) in batch.answers.into_iter().enumerate() {
            let mut result = json!({ "result": result });
            if i == last && now != self.line.shown { result["screen"] = now.clone().into(); self.line.shown = now.clone() }
            let mut answer = json!({ "id": call["id"], "name": call["name"], "response": result });
            if i == last { if let Some(shot) = self.shot.take() { self.seen = shot.jpeg.clone(); answer["parts"] = json!([{ "inlineData": blob("image/jpeg", &shot.jpeg) }]) } }
            answers.push(answer);
        }
        self.shown = self.screen.elements.clone();
        self.send(json!({ "toolResponse": { "functionResponses": answers } }));
        // From here on silence is no choice any more: it has to say how it went, or that it is done.
        self.alive = false;
        self.watch();
        (self.tell)(json!({ "kind": "thinking" }));
    }

    /// Gets a step ready to be done, or says why it can't be.
    fn prepare(&mut self, call: &Value) -> Result<Result<Job<'a>, String>, End> {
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
            if self.size.0 == 0 { return Ok(Err("failed: look first, and drag in that picture".into())) }
            match desktop::strokes(step.text.as_deref().unwrap_or("")) {
                Ok(lines) => step.text = Some(lines.iter().map(|l| l.iter().map(|(x, y)| format!("{:.1},{:.1}", x * self.size.0 as f64 / 1000.0, y * self.size.1 as f64 / 1000.0)).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join("; ")),
                Err(e) => return Ok(Err(format!("failed: {e}"))),
            }
        }
        // The screen may have moved on since it was told, so each step finds its control again.
        if let Some(id) = step.id {
            if self.shown.get(id).is_none() { return Ok(Err(format!("failed: there is no {id} on this screen"))) }
            match again(self.shown.get(id), id, &self.screen.elements) {
                Some(now) => step.id = Some(now),
                None => return Ok(Err("not done: the screen changed".into())),
            }
        }
        let element = step.id.and_then(|id| self.screen.elements.get(id));
        let (hands, control, tell, talk) = (self.hands, self.control, self.tell, self.talk);
        (tell)(json!({ "kind": "doing", "text": agent::label(&step, &self.screen) }));
        if step.action == "look" { return Ok(Ok(Box::pin(async move { Ok(Came::Look(hands.photograph().await?)) }))) }
        // Half a sentence is enough for most things, but not for what is hard to take back.
        let sure = safety::early(&step, element, &self.screen.process);
        let question = safety::question(&step, element, &self.screen.process);
        let since = self.sound(|s| s.said);
        Ok(Ok(Box::pin(async move {
            if !sure && !talk.quiet(since).await { return Ok(Came::Not("not done: they went on talking")) }
            if let Some(question) = question {
                hands.working(false); // they need the mouse to answer
                if !agent::ask(control, tell, question).await { return Err(End::Failed("declined".into())) }
            }
            // Manilla and Something do that by themselves, so the mouse stays theirs.
            if !agent::elsewhere(&step) && !talk.sound.lock().unwrap().speaking { hands.working(true) }
            let result = hands.act(step.clone()).await?.unwrap_or_else(|e| format!("failed: {e}"));
            let screen = hands.settle().await?;
            Ok(Came::Did { step, result, screen })
        })))
    }

    /// Something its hands or eyes were busy with is over.
    fn finish(&mut self, came: Came) -> Result<(), End> {
        if !matches!(came, Came::Glance(..)) { self.last = Instant::now(); self.watch() }
        let result = match came {
            Came::Glance(screen, shot) => {
                if let Some(screen) = screen { self.screen = screen }
                match shot {
                    Some(shot) if shot.jpeg != self.seen => {
                        self.size = (shot.width, shot.height);
                        self.send(input("video", blob("image/jpeg", &shot.jpeg)));
                        self.seen = shot.jpeg;
                    }
                    Some(_) => {}
                    None => self.blind = true,
                }
                return Ok(());
            }
            Came::After(shot) => { self.see(shot); return Ok(()) }
            Came::Look(shot) => { self.see(shot); if self.shot.is_some() { "here is the picture".into() } else { "could not take a picture".into() } }
            Came::Not(why) => why.into(),
            Came::Did { step, result, screen } => {
                self.control.did(&step, &self.screen, &result);
                self.screen = screen;
                let by_picture = step.action == "drag" || step.id.is_none() && step.x.is_some();
                self.drew |= by_picture;
                if let Some(batch) = self.batches.front_mut() {
                    batch.poked |= by_picture;
                    if batch.off { self.lost.push(format!("{} {}", batch.now["name"].as_str().unwrap_or(""), batch.now["args"])) }
                }
                self.history.push(json!({ "say": "", "steps": [step], "results": [result] }));
                result
            }
        };
        if let Some(batch) = self.batches.front_mut() { let now = batch.now.take(); batch.answers.push((now, result)) }
        Ok(())
    }
    fn see(&mut self, shot: Option<Shot>) {
        if let Some(shot) = &shot { self.size = (shot.width, shot.height) }
        self.shot = shot;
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
    pub async fn run<H: Hands>(self: &Arc<Self>, hands: &H, net: &Net, about: &Value, control: &Control, tell: &Say, talk: &Talk, history: &mut Vec<Value>) -> Result<Option<Done>, String> {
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
            match line.run(hands, control, tell, talk).await {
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
        let (kept, mut turns, mut middle) = (got.clone(), VecDeque::from(turns), false);
        tokio::spawn(async move {
            while let Some(m) = from.recv().await {
                let (mut say, mut its_turn) = (String::new(), false);
                // Like the real one, it says so when you talk over it.
                if m["realtimeInput"]["activityStart"].is_object() && std::mem::take(&mut middle) { let _ = to.send(json!({ "serverContent": { "interrupted": true, "turnComplete": true } })); }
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
                if say != "picture" { kept.lock().unwrap().push(say) }
                if its_turn {
                    let Some(next) = turns.pop_front() else { if breaks { return } else { continue } };
                    for message in next {
                        if let Some(ms) = message["later"].as_u64() { sleep(Duration::from_millis(ms)).await; continue }
                        middle = message["serverContent"]["turnComplete"] != true && (middle || message["toolCall"].is_object() || message["serverContent"]["modelTurn"].is_object());
                        let _ = to.send(message);
                    }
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
    fn typed(line: &str) -> Talk { let talk = Talk::new(1); talk.write(line); talk }
    fn spoken(sound: &[u8]) -> Talk { let talk = Talk::new(1); talk.hear(sound, true); talk.breathe(); talk.end(); talk }
    fn done(words: &str, said: &str, acted: bool) -> Result<Done, End> { Ok(Done { words: words.into(), said: said.into(), acted }) }
    /// Lets everything that can happen now, happen.
    async fn breathe() { sleep(Duration::from_millis(50)).await }
    fn started(told: &Got, what: &str) -> usize { told.lock().unwrap().iter().filter(|t| t.starts_with(what)).count() }

    #[tokio::test(start_paused = true)]
    async fn does_what_you_typed_and_answers_in_its_own_voice() {
        let (hands, (mut live, got), (tell, told)) = (Pretend::new(), model(vec![vec![does(&[open()])], says("There you go. ")], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, &typed("youtube please")).await, done("youtube please", "There you go.", true));
        assert_eq!(hands.done(), ["open YouTube"]);
        let got = got.lock().unwrap();
        assert_eq!(got[0], "(");
        assert!(got[1].starts_with("They typed: youtube please\n[finished]\n") && got[1].contains("Window: Desktop"), "{}", got[1]);
        for kind in ["doing", "sound", "saying"] { assert!(started(&told, kind) > 0, "{kind}") }
        assert!(live.good());
    }

    #[tokio::test(start_paused = true)]
    async fn opens_the_app_while_you_talk_and_every_word_counts_once() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, got), (tell, told)) = (model(vec![vec![heard("Open YouTube"), does(&[open()])], says("Opening it."), vec![heard("and find a cat"), does(&[("type", json!({ "id": 1.0, "text": "cat" }))])], says("Meow.")], false), ears());
        let you = async {
            breathe().await;
            talk.hear(b"open youtube", true); breathe().await;
            assert_eq!(*got.lock().unwrap(), ["(", "sound:open youtube"]);
            talk.breathe(); breathe().await;
            assert_eq!(hands.done(), ["open YouTube"], "it didn't wait for the rest");
            talk.hear(b"and find ", true); breathe().await;
            assert_eq!(got.lock().unwrap().last().unwrap(), "sound:and find ", "only what is new");
            talk.hear(b"a cat", true); talk.breathe(); breathe().await;
            assert_eq!(hands.done(), ["open YouTube", "type cat"]);
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer, done("Open YouTube and find a cat", "Meow.", true));
        assert!(started(&told, "heard Open YouTube and find a cat") == 1);
        assert!(!talk.hear(b"something new", true), "from here on it is about something else");
    }

    #[tokio::test(start_paused = true)]
    async fn your_words_wait_a_blink_so_its_hand_isnt_stopped() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, got), (tell, _)) = (model(vec![vec![], vec![heard("wait what"), over()]], false), ears());
        let you = async {
            talk.hear(b"click that", true); talk.breathe(); breathe().await;
            talk.hear(b"and it does", true); sleep(Duration::from_millis(400)).await;
            assert_eq!(got.lock().unwrap().last().unwrap(), ")", "it gets a moment to react");
            sleep(Duration::from_millis(500)).await;
            assert_eq!(got.lock().unwrap().last().unwrap(), "sound:and it does", "but not longer");
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer, done("wait what", "", false));
    }

    #[tokio::test(start_paused = true)]
    async fn a_step_that_is_on_its_way_isnt_taken_back_by_your_next_word() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let late = |ms: u64, m: Value| vec![json!({ "later": ms }), m];
        let ((mut live, got), (tell, _)) = (model(vec![late(600, does(&[open(), ("scroll", json!({ "text": "down" }))])), says("Now what?")], false), ears());
        let you = async {
            talk.hear(b"youtube", true); talk.breathe(); sleep(Duration::from_millis(100)).await;
            talk.hear(b"and it does", true); sleep(Duration::from_millis(700)).await;
            assert_eq!(hands.done(), ["open YouTube"], "while you are talking");
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer.unwrap().said, "Now what?");
        assert_eq!(hands.done(), ["open YouTube"], "only the step it had decided on");
        assert!(got.lock().unwrap().iter().any(|g| g.starts_with("[already done: open {\"text\":\"YouTube\"}]")));
    }

    #[tokio::test(start_paused = true)]
    async fn staying_quiet_is_quick_and_the_next_words_get_their_own_answer() {
        let (hands, control) = (Pretend::new(), Control::default());
        let ((mut live, _), (tell, told)) = (model(vec![vec![heard("mum, dinner?"), does(&[("let_them_talk", json!({}))])], [vec![heard("youtube"), does(&[open()])]].concat(), says("There.")], false), ears());
        let started = Instant::now();
        assert_eq!(live.run(&hands, &control, &tell, &spoken(b"mum, dinner?")).await, done("mum, dinner?", "", false));
        assert!(started.elapsed() < Duration::from_secs(1));
        assert!(!told.lock().unwrap().iter().any(|t| t.starts_with("saying") || t.starts_with("doing")));
        assert_eq!(live.run(&hands, &control, &tell, &spoken(b"youtube")).await, done("youtube", "There.", true));
    }

    #[tokio::test(start_paused = true)]
    async fn the_end_of_what_you_talked_over_isnt_the_answer() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let part = says("Stopping.")[0].clone();
        let ((mut live, _), (tell, _)) = (model(vec![vec![part], [vec![heard("write bye")], says("Written.")].concat()], false), ears());
        let you = async {
            talk.hear(b"wait", true); talk.breathe(); breathe().await;
            talk.hear(b"write bye", true); sleep(Duration::from_secs(2)).await;
            talk.breathe(); talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer, done("write bye", "Written.", false));
    }

    #[tokio::test(start_paused = true)]
    async fn what_it_did_while_you_talked_over_it_is_done_once() {
        struct Slow(Pretend);
        impl Hands for Slow {
            async fn look(&self) -> Result<Snapshot, String> { self.0.look().await }
            async fn settle(&self) -> Result<Snapshot, String> { self.0.settle().await }
            async fn photograph(&self) -> Result<Option<Shot>, String> { self.0.photograph().await }
            async fn act(&self, step: Step) -> Result<Result<String, String>, String> { sleep(Duration::from_secs(1)).await; self.0.act(step).await }
            fn working(&self, _: bool) {}
        }
        let (hands, talk, control) = (Slow(Pretend::new()), Talk::new(1), Control::default());
        let ((mut live, got), (tell, _)) = (model(vec![vec![does(&[open(), ("scroll", json!({ "text": "down" }))])], says("It is there.")], false), ears());
        let you = async {
            talk.hear(b"youtube", true); talk.breathe(); breathe().await;
            talk.hear(b"is it there", true); breathe().await;
            assert_eq!(got.lock().unwrap().last().unwrap(), "sound:is it there", "it listens while its hands are busy");
            sleep(Duration::from_secs(1)).await;
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer.unwrap().said, "It is there.");
        assert_eq!(hands.0.done(), ["open YouTube"], "what it hadn't started is off");
        let got = got.lock().unwrap();
        assert!(got.iter().any(|g| g.starts_with("[already done: open {\"text\":\"YouTube\"}]\n") && g.contains("Window: YouTube")), "{got:?}");
        assert!(!got.iter().any(|g| g.starts_with("answer")), "nobody waits for that answer any more");
    }

    #[tokio::test(start_paused = true)]
    async fn settles_nothing_while_you_talk() {
        let (hands, talk, control) = (Pretend::on(page_of("Mail", vec![element("button", "Save"), element("menuitem", "File")])), Talk::new(1), Control::default());
        let press = |id: usize| vec![does(&[("click", json!({ "id": id }))])];
        let ((mut live, got), (tell, _)) = (model(vec![press(0), press(1), says("There."), press(0), says("Now.")], false), ears());
        let you = async {
            talk.hear(b"save", true); talk.breathe(); breathe().await;
            assert!(hands.done().is_empty(), "saving waits");
            talk.hear(b"no, file", true); talk.breathe(); breathe().await;
            assert_eq!(hands.done(), ["click Some(1)"], "a menu doesn't");
            talk.hear(b"now save", true); talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer.unwrap().said, "Now.", "{:?}", got.lock().unwrap());
        assert_eq!(hands.done(), ["click Some(1)", "click Some(0)"]);
    }

    #[tokio::test(start_paused = true)]
    async fn doesnt_talk_over_you() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, _), (tell, told)) = (model(vec![[vec![json!({ "later": 200 })], says("Sorry!")].concat(), says("Now.")], false), ears());
        let you = async {
            talk.hear(b"click that", true); talk.breathe(); breathe().await;
            talk.hear(b"and it does", true); sleep(Duration::from_millis(400)).await;
            assert_eq!((started(&told, "saying Sorry!"), started(&told, "sound")), (1, 0), "you can read it, but it keeps its mouth shut");
            talk.end();
        };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer.unwrap().said, "Now.");
        assert_eq!(started(&told, "sound"), 1);
    }

    #[tokio::test(start_paused = true)]
    async fn a_line_you_type_joins_in() {
        let (hands, talk, control) = (Pretend::new(), typed("youtube"), Control::default());
        let ((mut live, got), (tell, _)) = (model(vec![vec![does(&[("wait", json!({}))])], vec![], says("Both.")], false), ears());
        let you = async { breathe().await; assert!(talk.write("and cats")); };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer, done("youtube and cats", "Both.", true));
        assert!(got.lock().unwrap().iter().any(|g| g.starts_with("They typed: and cats")));
    }

    #[tokio::test(start_paused = true)]
    async fn stays_out_of_what_isnt_meant_for_it() {
        let (hands, talk, control) = (Pretend::new(), Talk::new(1), Control::default());
        let ((mut live, _), (tell, told)) = (model(vec![vec![heard("Mum, where are my keys")]], false), ears());
        let you = async { talk.hear(b"mum", true); talk.end(); };
        let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &talk), you);
        assert_eq!(answer, done("Mum, where are my keys", "", false));
        assert_eq!(started(&told, "say") + started(&told, "do"), 0);
        assert!(live.good(), "and the line is still fine");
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
            let line = typed("send it");
            let (answer, ()) = tokio::join!(live.run(&hands, &control, &tell, &line), you);
            assert_eq!(answer.map(|a| a.said), if yes { Ok("Sent.".into()) } else { Err(End::Failed("declined".into())) });
            assert_eq!(hands.done().len(), yes as usize);
        }
    }

    #[tokio::test(start_paused = true)]
    async fn steps_planned_together_find_their_controls_again_or_stop() {
        let (hands, (mut live, got), (tell, _)) = (Pretend::new(), model(vec![vec![does(&[open(), ("click", json!({ "id": 1 }))])], says("Hm.")], false), ears());
        live.run(&hands, &Control::default(), &tell, &typed("go")).await.unwrap();
        assert_eq!(hands.done(), ["open YouTube"]);
        assert!(got.lock().unwrap().iter().any(|g| g == "answer done + not done: the screen changed"));
    }

    #[tokio::test(start_paused = true)]
    async fn when_the_line_breaks_somebody_else_can_carry_on() {
        let (hands, (mut live, _), (tell, _)) = (Pretend::new(), model(vec![vec![does(&[open()])]], true), ears());
        let Err(End::Gone(history)) = live.run(&hands, &Control::default(), &tell, &typed("youtube")).await else { panic!("it should say so") };
        assert_eq!(history[0]["results"][0], "done");
        assert!(!live.good());
    }

    #[tokio::test(start_paused = true)]
    async fn silence_means_the_line_is_broken_and_a_new_one_hears_everything() {
        let (hands, talk, control, (tell, _)) = (Pretend::new(), Talk::new(1), Control::default(), ears());
        let you = async {
            talk.hear(b"how are", true); talk.breathe(); sleep(Duration::from_secs(1)).await;
            talk.hear(b" you", true); talk.end();
        };
        let (mut dead, _) = model(vec![], false);
        assert_eq!(tokio::join!(dead.run(&hands, &control, &tell, &talk), you).0, Err(End::Gone(vec![])));
        let (mut live, got) = model(vec![[vec![heard("How are you")], says("Great!")].concat()], false);
        assert_eq!(live.run(&hands, &control, &tell, &talk).await.unwrap().said, "Great!");
        assert!(got.lock().unwrap()[1].starts_with("sound:how are you"));
    }

    #[tokio::test(start_paused = true)]
    async fn talks_while_it_works_without_being_done() {
        let line = |words: &str| says(words).into_iter().filter(|m| m["serverContent"]["turnComplete"] != true).collect::<Vec<_>>();
        let (hands, (mut live, _), (tell, told)) = (Pretend::new(), model(vec![
            [line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat(),
            [line("Now the search."), vec![does(&[("type", json!({ "id": 1, "text": "cats" }))])]].concat(),
            says("All there."),
        ], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, &typed("find cats")).await.unwrap().said, "All there.");
        assert_eq!(hands.done(), ["open YouTube", "type cats"]);
        let told = told.lock().unwrap().iter().filter(|t| t.starts_with("saying") || t.starts_with("doing")).cloned().collect::<Vec<_>>();
        assert!(told[0] == "saying Opening it." && told[1].starts_with("doing") && told[2] == "saying Now the search." && told[3].starts_with("doing") && told[4] == "saying All there.", "{told:?}");
        // When it only talked on the way, there is nothing left to show, and a line that dies halfway is not "done".
        let ((mut live, _), (tell, _)) = (model(vec![[line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat(), vec![over()]], false), ears());
        assert_eq!(live.run(&hands, &Control::default(), &tell, &typed("find cats")).await.unwrap().said, "");
        let ((mut live, _), (tell, _)) = (model(vec![[line("Opening it."), vec![does(&[("open", json!({ "text": "YouTube" }))])]].concat()], false), ears());
        assert!(matches!(live.run(&hands, &Control::default(), &tell, &typed("find cats")).await, Err(End::Gone(h)) if h.len() == 1));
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
        assert_eq!(live.run(&hands, &Control::default(), &tell, &typed("what is this")).await.unwrap().said, "A cat.");
        // It points in thousandths, and after pressing in a picture it sees what that did. It sees the screen from the start.
        assert_eq!(hands.done(), ["click at 8 4.5", "click at 8 9", "click at 4 0", "click Some(0)", "drag 0.0,0.0 8.0,9.0; 4.0,0.0 16.0,4.5", "drag 0.0,0.0 16.0,9.0"]);
        let got = got.lock().unwrap();
        assert_eq!(got.iter().filter(|g| g.starts_with("answer")).collect::<Vec<_>>(), ["answer done (picture)", "answer here is the picture (picture)", "answer done + done (picture)", "answer done", "answer done (picture)", "answer done (picture)"]);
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
