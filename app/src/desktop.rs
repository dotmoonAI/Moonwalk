//! Eyes and hands. Reads the real interface tree the system exposes, and acts on it
//! without borrowing the user's mouse when it can.

use crate::{cursor::Cursor, os, safety};
use serde::{Deserialize, Serialize};
use std::{
    sync::atomic::{AtomicBool, AtomicIsize, AtomicUsize, Ordering},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

pub const MAX_ELEMENTS: usize = 300;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Element {
    pub role: &'static str,
    pub name: String,
    pub value: String,
    pub state: String,
    pub password: bool,
    pub enabled: bool,
    pub rect: [i32; 4],
}

#[derive(Clone, Debug, Default)]
pub struct Snapshot {
    pub title: String,
    pub process: String,
    pub elements: Vec<Element>,
    pub windows: Vec<(isize, String)>,
    pub took: Duration,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Step {
    #[serde(rename = "do")]
    pub action: String,
    pub id: Option<usize>,
    pub text: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub ask: Option<String>,
}

pub struct Shot {
    pub jpeg: Vec<u8>,
    pub width: i32,
    pub height: i32,
}

// ---------- the window the user was in before Moonwalk ----------

static TARGET: AtomicIsize = AtomicIsize::new(0);

/// Called often: remembers the last real window that had focus.
pub fn remember_target() {
    let front = os::front();
    if front != 0 {
        TARGET.store(front, Ordering::Relaxed);
    }
}

pub fn target() -> isize {
    remember_target();
    let window = TARGET.load(Ordering::Relaxed);
    if os::exists(window) { window } else { os::nothing() }
}

// ---------- letting go when the user grabs the mouse ----------

/// Goes up when Moonwalk takes the real mouse and again when it gives it back, so it is odd while it has it.
static TURNS: AtomicUsize = AtomicUsize::new(0);
/// Whether clicks go through Moonwalk's own two windows right now: the bar, and the box with its words.
static THROUGH: [AtomicBool; 2] = [const { AtomicBool::new(true) }; 2];
static BAR: AtomicIsize = AtomicIsize::new(0);

/// Whether it is using the real mouse this moment.
pub fn busy() -> bool { TURNS.load(Ordering::SeqCst) % 2 == 1 }
pub fn see_through(window: usize, yes: bool) { THROUGH[window].store(yes, Ordering::Relaxed) }
pub fn set_bar(window: isize) { BAR.store(window, Ordering::Relaxed) }
/// Takes the real mouse, once Moonwalk's own window is out of its way.
fn take_mouse() {
    TURNS.fetch_or(1, Ordering::SeqCst);
    let started = Instant::now();
    while !THROUGH.iter().all(|t| t.load(Ordering::Relaxed)) && started.elapsed() < Duration::from_millis(120) { thread::sleep(Duration::from_millis(4)) }
}

fn give_mouse_back() { if busy() { TURNS.fetch_add(1, Ordering::SeqCst); } }

/// Tells your moves from Moonwalk's own, however late it gets to look.
struct Grip { last: (i32, i32), travel: i32, since: Instant, turns: usize }
impl Grip {
    /// The mouse is at `now`. `turns` is from just before and just after that was read. Says whether you took it.
    fn taken(&mut self, now: (i32, i32), turns: (usize, usize), when: Instant) -> bool {
        // Moonwalk had it at some point since the last look, so how far it came says nothing about you.
        let ours = turns.0 % 2 == 1 || turns.0 != turns.1 || turns.0 != self.turns;
        if ours || when - self.since > Duration::from_millis(400) { (self.travel, self.since) = (0, when) }
        if !ours { self.travel += (now.0 - self.last.0).abs() + (now.1 - self.last.1).abs() }
        (self.last, self.turns) = (now, turns.1);
        self.travel > 45
    }
}

/// Watches the real mouse while Moonwalk works. Calls `grabbed` once if the user moves it.
pub fn watch_mouse(working: std::sync::Arc<AtomicBool>, grabbed: impl FnOnce() + Send + 'static) {
    thread::spawn(move || {
        let turns = || TURNS.load(Ordering::SeqCst);
        let mut grip = Grip { turns: turns(), last: os::mouse(), travel: 0, since: Instant::now() };
        while working.load(Ordering::Relaxed) {
            thread::sleep(Duration::from_millis(15));
            let before = turns();
            let now = os::mouse();
            if grip.taken(now, (before, turns()), Instant::now()) { return grabbed() }
        }
    });
}

// ---------- the worker: everything happens on one thread ----------

type Job = Box<dyn FnOnce(&mut Worker) + Send>;

#[derive(Clone)]
pub struct Desktop(mpsc::Sender<Job>);

impl Desktop {
    pub fn new() -> Self {
        let (send, receive) = mpsc::channel::<Job>();
        thread::Builder::new()
            .name("desktop".into())
            .spawn(move || {
                let mut worker = Worker::new().expect("no way to see this computer");
                for job in receive {
                    job(&mut worker);
                }
            })
            .expect("could not start a thread");
        Self(send)
    }

    pub async fn run<R: Send + 'static>(&self, job: impl FnOnce(&mut Worker) -> R + Send + 'static) -> Result<R, String> {
        let (send, receive) = tokio::sync::oneshot::channel();
        let _ = self.0.send(Box::new(move |w| {
            let _ = send.send(job(w));
        }));
        receive.await.map_err(|_| "Moonwalk lost its hands. Restart it.".into())
    }
}

pub struct Worker {
    eyes: os::Eyes,
    nodes: Vec<os::Node>,
    pub last: Snapshot,
    apps: Vec<(String, String)>,
    pub cursor: Cursor,
    shot: Option<([i32; 4], f64)>,
}

const LONGEST_SIDE: f64 = 1280.0;
fn fit(w: i32, h: i32) -> (i32, i32) {
    let scale = (LONGEST_SIDE / w.max(h) as f64).min(1.0);
    ((w as f64 * scale) as i32, (h as f64 * scale) as i32)
}
fn jpeg(pixels: &[u8], width: i32, height: i32) -> Option<Shot> {
    let mut jpeg = Vec::new();
    jpeg_encoder::Encoder::new(&mut jpeg, 72).encode(pixels, width as u16, height as u16, jpeg_encoder::ColorType::Bgra).ok()?;
    Some(Shot { jpeg, width, height })
}
/// Makes a picture smaller by averaging, so small writing stays readable.
fn shrink(pixels: &[u8], w: i32, h: i32, width: i32, height: i32) -> Vec<u8> {
    if (w, h) == (width, height) { return pixels.to_vec() }
    let mut out = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height {
        let rows = y * h / height..((y + 1) * h / height).max(y * h / height + 1);
        for x in 0..width {
            let (from, to) = (x * w / width, ((x + 1) * w / width).max(x * w / width + 1));
            let (mut sum, mut n) = ([0u32; 4], 0);
            for row in rows.clone() {
                for p in pixels[((row * w + from) * 4) as usize..((row * w + to) * 4) as usize].chunks_exact(4) {
                    for (s, v) in sum.iter_mut().zip(p) { *s += *v as u32 }
                    n += 1;
                }
            }
            out.extend(sum.map(|s| (s / n) as u8));
        }
    }
    out
}

/// One line, without the extra spaces, and not too long.
pub fn tidy(raw: &str, max: usize) -> String {
    let clean = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() > max { clean.chars().take(max).collect::<String>() + "…" } else { clean }
}

pub fn inside(a: [i32; 4], b: [i32; 4]) -> bool {
    a[0] >= b[0] - 2 && a[1] >= b[1] - 2 && a[2] <= b[2] + 2 && a[3] <= b[3] + 2
}

impl Worker {
    fn new() -> Result<Self, String> {
        Ok(Self { eyes: os::Eyes::new()?, nodes: vec![], last: Snapshot::default(), apps: vec![], cursor: Cursor::new(), shot: None })
    }

    // ---------- eyes ----------

    /// Everything on screen in the window in front, plus its menus and pop-ups.
    pub fn look(&mut self) -> Snapshot {
        let started = Instant::now();
        let front = target();
        let mut snap = Snapshot { title: os::window_title(front), process: os::process_name(front), windows: os::windows(), ..Default::default() };
        self.nodes.clear();
        for window in os::popups(front).into_iter().chain([front]) {
            self.eyes.read(window, &mut snap, &mut self.nodes);
        }
        snap.took = started.elapsed();
        self.last = snap.clone();
        snap
    }

    /// Waits until the screen stops changing, so the next look is worth having. Most things show at once.
    /// When nothing changed at all, the app may only be slow, so that gets a little longer.
    pub fn settle(&mut self) -> Snapshot {
        let same = |a: &Snapshot, b: &Snapshot| a.title == b.title && a.elements.len() == b.elements.len()
            && a.elements.iter().zip(&b.elements).all(|(a, b)| a.name == b.name && a.value == b.value && a.rect == b.rect);
        let (started, old) = (Instant::now(), self.last.clone());
        let mut before = self.look();
        while started.elapsed() < Duration::from_millis(1500) {
            thread::sleep(Duration::from_millis(35));
            let now = self.look();
            if same(&now, &before) && !now.elements.is_empty() && (!same(&now, &old) || started.elapsed() > Duration::from_millis(180)) {
                return now;
            }
            before = now;
        }
        before
    }

    /// The first look at a request. A slow app can take a moment to answer, so an empty one gets another chance.
    pub fn first_look(&mut self) -> Snapshot {
        let now = self.look();
        if now.elements.is_empty() { self.settle() } else { now }
    }

    /// A picture, for apps that don't describe themselves.
    pub fn photograph(&mut self) -> Option<Shot> {
        let r = os::window_rect(target());
        let screen = os::screen_rect();
        let r = [r[0].max(screen[0]), r[1].max(screen[1]), r[2].min(screen[2]), r[3].min(screen[3])];
        let (w, h) = (r[2] - r[0], r[3] - r[1]);
        if w < 8 || h < 8 {
            return None;
        }
        let scale = (LONGEST_SIDE / w.max(h) as f64).min(1.0);
        let (width, height) = fit(w, h);
        // Without Moonwalk itself in the way, where the system can leave it out.
        let pixels = os::grab_behind(BAR.load(Ordering::Relaxed), r, width, height).or_else(|| os::grab(r, width, height))?;
        let shot = jpeg(&pixels, width, height)?;
        self.shot = Some((r, scale));
        Some(shot)
    }

    /// What a window shows right now, without disturbing the work going on in another one. `None` once it is closed.
    pub fn glance(&mut self, window: isize) -> Option<Snapshot> {
        if !os::exists(window) { return None }
        let mut snap = Snapshot { title: os::window_title(window), process: os::process_name(window), windows: os::windows(), ..Default::default() };
        let mut nodes = vec![];
        for part in os::popups(window).into_iter().chain([window]) { self.eyes.read(part, &mut snap, &mut nodes) }
        Some(snap)
    }

    /// A picture of a window, even when others cover it, where the system can do that. Otherwise only while it is in front.
    pub fn glimpse(&self, window: isize) -> Option<Shot> {
        let r = os::window_rect(window);
        let (w, h) = (r[2] - r[0], r[3] - r[1]);
        if w < 8 || h < 8 { return None }
        if let Some((pixels, w, h)) = os::grab_window(window) {
            let (width, height) = fit(w, h);
            return jpeg(&shrink(&pixels, w, h, width, height), width, height);
        }
        if window != target() { return None }
        let (width, height) = fit(w, h);
        jpeg(&os::grab_behind(BAR.load(Ordering::Relaxed), r, width, height).or_else(|| os::grab(r, width, height))?, width, height)
    }

    // ---------- hands ----------

    pub fn find(&self, step: &Step) -> Option<&Element> {
        self.last.elements.get(step.id?)
    }

    fn handle(&self, step: &Step) -> Result<&os::Node, String> {
        let id = step.id.ok_or("no id given")?;
        self.nodes.get(id).ok_or(format!("there is no element {id}"))
    }

    fn point(&self, step: &Step) -> Result<(i32, i32), String> {
        if step.id.is_some() {
            let r = self.find(step).ok_or("there is no such element")?.rect;
            return Ok(((r[0] + r[2]) / 2, (r[1] + r[3]) / 2));
        }
        let (Some(x), Some(y), Some((r, scale))) = (step.x, step.y, self.shot) else { return Err("needs an id, or x and y from a picture".into()) };
        let p = (r[0] + (x / scale) as i32, r[1] + (y / scale) as i32);
        if p.0 < r[0] || p.1 < r[1] || p.0 >= r[2] || p.1 >= r[3] {
            return Err("that point is outside the picture".into());
        }
        Ok(p)
    }

    /// Does one step. `Ok` holds a short note for the model.
    pub fn act(&mut self, step: &Step) -> Result<String, String> {
        let said = step.text.as_deref().unwrap_or("");
        match step.action.as_str() {
            "click" => {
                let p = self.point(step)?;
                self.cursor.go(p);
                self.cursor.press();
                if step.id.is_some() && self.eyes.activate(self.handle(step)?) {
                    return Ok("clicked".into());
                }
                os::bring_forward(target());
                click(p, false, 1);
                Ok("clicked".into())
            }
            "double_click" | "right_click" => {
                let p = self.point(step)?;
                self.cursor.go(p);
                self.cursor.press();
                os::bring_forward(target());
                if step.action == "right_click" {
                    click(p, true, 1);
                } else {
                    click(p, false, 2);
                }
                Ok("clicked".into())
            }
            "type" => {
                if step.id.is_some() {
                    if self.find(step).is_some_and(|e| e.password) {
                        return Err("password boxes are off limits; ask the user to type it".into());
                    }
                    let p = self.point(step)?;
                    self.cursor.go(p);
                    let item = self.handle(step)?;
                    if self.eyes.fill(item, said) {
                        return Ok("typed".into());
                    }
                    os::bring_forward(target());
                    if !self.eyes.focus(item) {
                        click(p, false, 1);
                    }
                    thread::sleep(Duration::from_millis(40));
                    os::combo(os::SELECT_ALL)?;
                } else {
                    os::bring_forward(target());
                    if self.eyes.focus_is_password() {
                        return Err("password boxes are off limits; ask the user to type it".into());
                    }
                }
                os::write(said);
                Ok("typed".into())
            }
            "keys" => {
                os::bring_forward(target());
                os::combo(said)?;
                Ok("pressed".into())
            }
            "scroll" => {
                let p = if step.id.is_some() || step.x.is_some() {
                    self.point(step)?
                } else {
                    let r = os::window_rect(target());
                    ((r[0] + r[2]) / 2, (r[1] + r[3]) / 2)
                };
                self.cursor.go(p);
                scroll(p, if said == "up" { 5 } else { -5 });
                Ok("scrolled".into())
            }
            "drag" => {
                let mut lines = vec![];
                for line in strokes(said)? {
                    lines.push(line.into_iter().map(|(x, y)| self.point(&Step { x: Some(x), y: Some(y), ..Default::default() })).collect::<Result<Vec<_>, _>>()?);
                }
                self.cursor.go(lines[0][0]);
                self.cursor.press();
                os::bring_forward(target());
                self.draw(&lines)?;
                Ok("dragged".into())
            }
            "focus" => {
                let raw: isize = said.parse().map_err(|_| "needs a window number")?;
                if !self.last.windows.iter().any(|(id, _)| *id == raw) {
                    return Err("there is no such window".into());
                }
                os::bring_forward(raw);
                TARGET.store(raw, Ordering::Relaxed);
                Ok("switched".into())
            }
            "open" => self.open(said),
            "wait" => {
                thread::sleep(Duration::from_millis(500));
                Ok("waited".into())
            }
            other => Err(format!("unknown action {other}")),
        }
    }

    /// Holds the real mouse down along each line. It lets go at once when the user moves the mouse, or says stop.
    fn draw(&mut self, lines: &[Vec<(i32, i32)>]) -> Result<(), String> {
        let home = os::mouse();
        take_mouse();
        let (mut pulled, mut trail) = (0, std::collections::VecDeque::new());
        let mut whole = true;
        'all: for line in lines {
            os::move_mouse(line[0].0, line[0].1);
            thread::sleep(Duration::from_millis(16));
            os::hold(line[0], true);
            thread::sleep(Duration::from_millis(24));
            trail.clear();
            trail.push_back(line[0]);
            let mut end = line[0];
            let parts = |from: &(i32, i32), to: &(i32, i32)| (((to.0 - from.0) as f64).hypot((to.1 - from.1) as f64) / 14.0).ceil().clamp(4.0, 90.0) as i32;
            // Apps look at the mouse once per frame, so a short line takes its time. Otherwise most of it falls between two looks.
            let all: i32 = line.iter().zip(&line[1..]).map(|(from, to)| parts(from, to)).sum();
            let pause = Duration::from_millis((150 / all.max(1) as u64).max(4));
            for (from, to) in line.iter().zip(&line[1..]) {
                let parts = parts(from, to);
                for i in 1..=parts {
                    let now = os::mouse();
                    // Where it was sent a moment ago is fine too: the system can be a little behind.
                    let off = trail.iter().map(|p: &(i32, i32)| (p.0 - now.0).abs() + (p.1 - now.1).abs()).min().unwrap_or(0);
                    if off > 2 { pulled += off }
                    if pulled > 60 || self.cursor.stop.load(Ordering::Relaxed) { whole = false; break }
                    end = (from.0 + (to.0 - from.0) * i / parts, from.1 + (to.1 - from.1) * i / parts);
                    os::pull(end);
                    trail.push_back(end);
                    if trail.len() > 8 { trail.pop_front(); }
                    self.cursor.along(end);
                    thread::sleep(pause);
                }
                if !whole { break }
            }
            // Something that is being moved needs a moment over the place where it lands.
            thread::sleep(Duration::from_millis(30));
            os::hold(end, false);
            if !whole { break 'all }
            thread::sleep(Duration::from_millis(16));
        }
        if whole {
            thread::sleep(Duration::from_millis(20));
            os::move_mouse(home.0, home.1);
            thread::sleep(Duration::from_millis(20));
        }
        give_mouse_back();
        if whole { Ok(()) } else { Err("they took the mouse back halfway".into()) }
    }

    fn open(&mut self, what: &str) -> Result<String, String> {
        if what.starts_with("https://") || what.starts_with("http://") {
            os::shell_open(what)?;
            return Ok("opened".into());
        }
        if self.apps.is_empty() {
            self.apps = os::installed_apps()?;
        }
        let (name, id) = safety::best_app(&self.apps, what).ok_or(format!("no installed app is called {what}"))?;
        
        // Wait for its window rather than for a fixed time.
        let before = os::front();
        os::launch(&id)?;
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(6) && matches!(os::front(), now if now == before || now == 0) {
            thread::sleep(Duration::from_millis(15));
        }
        remember_target();
        Ok(format!("opened {name}"))
    }
}

/// Lines to drag along, written as "x,y x,y; x,y x,y".
pub fn strokes(text: &str) -> Result<Vec<Vec<(f64, f64)>>, String> {
    let mut lines = vec![];
    for line in text.split([';', '\n']) {
        let numbers = line.split(|c: char| !c.is_ascii_digit() && c != '.' && c != '-').filter(|n| n.contains(|c: char| c.is_ascii_digit())).map(|n| n.parse().map_err(|_| format!("{n} is not a number"))).collect::<Result<Vec<f64>, _>>()?;
        if numbers.is_empty() { continue }
        if numbers.len() < 4 || numbers.len() % 2 == 1 { return Err(format!("a drag goes from one x,y to another, not {}", line.trim())) }
        lines.push(numbers.chunks(2).map(|p| (p[0], p[1])).collect());
    }
    if lines.is_empty() { return Err("a drag needs where it starts and ends, such as 100,200 400,200".into()) }
    if lines.iter().map(Vec::len).sum::<usize>() > 1500 { return Err("that is too much for one drag; split it up".into()) }
    Ok(lines)
}

// ---------- mouse ----------

/// Borrows the real mouse for a moment and puts it back where it was.
fn borrow_mouse(p: (i32, i32), act: impl FnOnce()) {
    let home = os::mouse();
    take_mouse();
    os::move_mouse(p.0, p.1);
    thread::sleep(Duration::from_millis(12));
    act();
    thread::sleep(Duration::from_millis(25));
    os::move_mouse(home.0, home.1);
    thread::sleep(Duration::from_millis(20));
    give_mouse_back();
}

fn click(p: (i32, i32), right: bool, times: usize) {
    borrow_mouse(p, || os::click(p, right, times));
}

fn scroll(p: (i32, i32), notches: i32) {
    borrow_mouse(p, || os::wheel(notches));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_your_hand_from_its_own() {
        let t = Instant::now();
        let new = || Grip { last: (100, 100), travel: 0, since: t, turns: 4 };
        assert!(new().taken((160, 100), (4, 4), t), "you moved it");
        // It saw the mouse away from home, and looks again only after it was given back.
        let mut late = new();
        assert!(!late.taken((900, 500), (5, 5), t));
        assert!(!late.taken((100, 100), (6, 6), t));
        assert!(late.taken((100, 160), (6, 6), t), "and now it is you");
        // Taken or given back in the middle of a look, or both between two looks.
        assert!(!new().taken((900, 500), (4, 5), t));
        assert!(!new().taken((900, 500), (5, 6), t));
        assert!(!new().taken((900, 500), (6, 6), t));
    }

    #[cfg(windows)]
    fn form() -> std::process::Child {
        std::process::Command::new("tests\\form.exe").spawn().expect("first: csc /target:winexe /out:tests\\form.exe tests\\form.cs")
    }
    /// The same window, for each system.
    #[cfg(target_os = "linux")]
    fn form() -> std::process::Child { std::process::Command::new(std::env::var("PYTHON").unwrap_or("/usr/bin/python3".into())).arg("tests/form.py").spawn().unwrap() }

    #[test]
    fn reads_what_to_drag_along() {
        assert_eq!(strokes("100,200 300,400").unwrap(), [[(100.0, 200.0), (300.0, 400.0)]]);
        assert_eq!(strokes("(1, 2) -> (3.5, 4) (5, 6);\n7,8 9,10;").unwrap(), [vec![(1.0, 2.0), (3.5, 4.0), (5.0, 6.0)], vec![(7.0, 8.0), (9.0, 10.0)]].to_vec());
        for bad in ["", "1,2", "1,2 3", "here to there"] { assert!(strokes(bad).is_err(), "{bad}") }
    }

    /// Drives a real window: sees the controls, types, ticks, clicks, and leaves the mouse alone.
    #[test]
    fn works_a_real_window() {
        struct Form(std::process::Child);
        impl Drop for Form {
            fn drop(&mut self) { let _ = self.0.kill(); }
        }
        let _form = Form(form());
        let mut worker = Worker::new().unwrap();
        let started = Instant::now();
        let window = loop {
            if let Some((w, _)) = os::windows().into_iter().find(|(_, t)| t == "Moonwalk test") { break w }
            assert!(started.elapsed() < Duration::from_secs(40), "the test window never opened");
            thread::sleep(Duration::from_millis(100));
        };
        os::bring_forward(window);
        thread::sleep(Duration::from_millis(300));
        TARGET.store(window, Ordering::Relaxed);
        #[cfg(target_os = "linux")]
        {
            os::distract();
            thread::sleep(Duration::from_millis(200));
            assert_eq!(target(), window, "it still knows which app you were in");
            TARGET.store(1, Ordering::Relaxed);
            assert_eq!(target(), window, "and when that is gone, it takes the one on top");
            os::bring_forward(window);
            thread::sleep(Duration::from_millis(300));
        }
        let home = os::mouse();

        // A window that just opened on a busy computer can take a few looks.
        let mut snap = worker.first_look();
        while snap.elements.is_empty() && started.elapsed() < Duration::from_secs(60) { snap = worker.first_look() }
        println!("{}\nlook took {:?}", crate::agent::describe(&snap), snap.took);
        let id = |name: &str| snap.elements.iter().position(|e| e.name == name && e.role != "text");
        let step = |action: &str, id: Option<usize>, text: &str| Step { action: action.into(), id, text: Some(text.into()), ..Default::default() };
        let pin = id("Pin").expect("sees the password box");
        assert!(snap.elements[pin].password && snap.elements[pin].value.is_empty(), "passwords are never read");
        assert!(worker.act(&step("type", Some(pin), "x")).is_err(), "or typed");
        worker.act(&step("type", id("Name"), "Buzz")).unwrap();
        worker.act(&step("click", id("Loud"), "")).unwrap();
        let clicked = Instant::now();
        worker.act(&step("click", id("Greet"), "")).unwrap();
        println!("click took {:?}", clicked.elapsed());
        let after = worker.settle();
        let shot = worker.photograph().expect("takes a picture");
        worker.cursor.hide();
        assert!(after.elements.iter().any(|e| e.name == "Hello Buzz True"), "{}", crate::agent::describe(&after));
        assert!(shot.jpeg.len() > 1000);
        // Two lines on the pad beside the first box, by where they are in the picture.
        let (r, scale) = worker.shot.unwrap();
        let name = snap.elements[id("Name").unwrap()].rect;
        let at = |x: i32, y: i32| format!("{:.1},{:.1}", (name[2] + 50 + x - r[0]) as f64 * scale, (name[1] + 15 + y - r[1]) as f64 * scale);
        let drew = Instant::now();
        worker.act(&step("drag", None, &format!("{} {}; {} {} {}", at(0, 0), at(40, 10), at(0, 40), at(30, 0), at(50, 60)))).unwrap();
        println!("drawing took {:?}", drew.elapsed());
        let pad = worker.settle();
        let said = pad.elements.iter().find_map(|e| e.name.strip_prefix("Drew 2: ")).unwrap_or_else(|| panic!("{}", crate::agent::describe(&pad)));
        let far: Vec<i32> = said.split(',').map(|n| n.parse().expect(said)).collect();
        assert!((far[0] - 50).abs() < 4 && (far[1] - 20).abs() < 4, "it drew {said}");
        assert_eq!(os::mouse(), home, "and put the mouse back");
        // Letters that aren't on the keyboard, typed where the cursor is.
        if let Some(notes) = id("Notes") {
            worker.act(&step("click", Some(notes), "")).unwrap();
            thread::sleep(Duration::from_millis(200));
            worker.act(&step("type", None, "Olá, ação & Über: 你好 🌙!")).unwrap();
            let typed = worker.settle();
            assert!(typed.elements.iter().any(|e| e.value == "Olá, ação & Über: 你好 🌙!"), "{}", crate::agent::describe(&typed));
        }
        worker.cursor.hide();
        assert_eq!(os::mouse(), home, "the user's mouse did not move");
    }

    #[test]
    fn finds_installed_apps() {
        let _worker = Worker::new().unwrap();
        let apps = os::installed_apps().unwrap();
        println!("{} apps", apps.len());
        assert!(apps.len() > 5);
    }
}
