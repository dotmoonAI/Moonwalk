#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod cursor;
mod desktop;
mod ear;
mod live;
mod manilla;
mod something;
mod memory;
mod net;
mod os;
mod safety;
mod update;
mod watch;
mod words;

use agent::{Control, Why};
use desktop::Desktop;
use net::Net;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Once it lives on an edge of the screen, the window is only this big.
const HOME: (f64, f64) = (760.0, 760.0);
/// The box with its words sits in the middle of a window this big, so it can open towards any side.
const BOX: (f64, f64) = (760.0, 560.0);

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Side { #[default] Top, Left, Right, Bottom }

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
struct Settings {
    /// Live Speaking: it talks out loud. Without it, its words show up in a little box.
    voice: bool,
    /// Hears you without being called. Nothing until you were asked.
    free: Option<bool>,
    /// Where you put the box with its words: the middle of its moon, in pixels.
    spot: Option<(i32, i32)>,
    met: bool,
    /// Answers to "Hey Moonwalk". Off until you ask for it, because it keeps the microphone open.
    wake: bool,
    /// Keeps notes about you on this computer.
    memory: bool,
    side: Side,
    /// Follows the computer until you choose.
    lang: words::Lang,
    /// The microphone's name. Empty means the one the system uses.
    mic: String,
}
impl Default for Settings {
    fn default() -> Self { Self { voice: true, free: None, spot: None, met: false, wake: false, memory: true, side: Side::Top, lang: words::Lang::System, mic: String::new() } }
}

struct App {
    net: Arc<Net>,
    desktop: Desktop,
    control: Arc<Control>,
    lines: Arc<live::Lines>,
    chat: Mutex<Vec<Value>>,
    settings: Mutex<Settings>,
    file: PathBuf,
    ear: Mutex<Option<ear::Ear>>,
    voices: Mutex<Option<ear::Voices>>,
    memory: Arc<memory::Memory>,
    watches: Arc<watch::Watches>,
    /// What you said since it last updated its notes.
    unread: Mutex<Vec<String>>,
    /// Where the glass is in the bar's window, and in the box's, in window pixels. Clicks anywhere else go through.
    solid: [Mutex<Vec<[f64; 4]>>; 2],
    /// The version that takes over once you're ready.
    next: Mutex<Option<PathBuf>>,
}

type Reply<T> = Result<T, String>;

fn moon(app: &AppHandle) -> Reply<WebviewWindow> {
    app.get_webview_window("moon").ok_or("no window".into())
}

/// The language to wrap the gift in, if this copy is one.
#[tauri::command]
fn gift() -> Option<&'static str> {
    words::gift().then(|| if words::portuguese() { "pt" } else { "en" })
}

#[tauri::command]
async fn start(state: State<'_, App>) -> Reply<Value> {
    let settings = state.settings.lock().unwrap().clone();
    let base = json!({ "settings": settings, "portuguese": words::portuguese(), "autostart": os::autostart::on(), "version": env!("CARGO_PKG_VERSION") });
    let with = |more: Value| {
        let mut all = base.clone();
        all.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        Ok(all)
    };
    match state.net.restore().await {
        Ok(Some(user)) => with(json!({ "user": user })),
        Ok(None) => match state.net.providers().await {
            Ok(providers) => with(json!({ "providers": providers })),
            Err(error) => with(json!({ "providers": [], "error": error })),
        },
        Err(error) => with(json!({ "providers": [], "error": error })),
    }
}

#[tauri::command]
async fn sign_in(app: AppHandle, state: State<'_, App>, provider: String) -> Reply<net::User> {
    let user = state.net.sign_in(&provider).await?;
    let _ = moon(&app)?.set_focus();
    Ok(user)
}

#[tauri::command]
async fn sign_out(state: State<'_, App>) -> Reply<()> {
    state.control.stop(Why::Asked);
    state.watches.stop();
    state.chat.lock().unwrap().clear();
    state.unread.lock().unwrap().clear();
    state.lines.hang_up().await;
    state.net.sign_out().await;
    Ok(())
}

/// "full" covers the screen for the opening. "home" shrinks to the edge it lives on, in the same place.
#[tauri::command]
async fn stage(app: AppHandle, state: State<'_, App>, size: String) -> Reply<()> {
    let window = moon(&app)?;
    let side = state.settings.lock().unwrap().side;
    place(&window, size == "full", side).map_err(|e| e.to_string())
}

/// It stays clear of the taskbar.
fn place(window: &WebviewWindow, full: bool, side: Side) -> Result<(), Box<dyn std::error::Error>> {
    let Some(monitor) = window.primary_monitor()? else { return Ok(()) };
    let (scale, area) = (monitor.scale_factor(), *monitor.work_area());
    let (width, height) = (area.size.width as i32, area.size.height as i32);
    let (w, h) = if full { (width, height) } else { (((HOME.0 * scale) as i32).min(width), ((HOME.1 * scale) as i32).min(height)) };
    let (x, y) = match side {
        Side::Top => ((width - w) / 2, 0),
        Side::Bottom => ((width - w) / 2, height - h),
        Side::Left => (0, (height - h) / 2),
        Side::Right => (width - w, (height - h) / 2),
    };
    os::place(window, area.position.x + x, area.position.y + y, w, h)
}

#[tauri::command]
fn solid(window: WebviewWindow, state: State<'_, App>, rects: Vec<[f64; 4]>) {
    *state.solid[(window.label() != "moon") as usize].lock().unwrap() = rects;
}

// ---------- the box with its words, for when it doesn't talk ----------

/// Shows what it says. The box is there from the moment you turn its voice off, and opens while there is something to read.
#[tauri::command]
async fn words(app: AppHandle, text: String, over: bool) -> Reply<()> {
    open_box(&app)?;
    app.emit_to("words", "words", json!({ "text": text, "over": over })).map_err(|e| e.to_string())
}

fn open_box(app: &AppHandle) -> Reply<()> {
    if app.get_webview_window("words").is_some() { return Ok(()) }
    let make = || -> Result<(), Box<dyn std::error::Error>> {
        let window = WebviewWindowBuilder::new(app, "words", WebviewUrl::App("box.html".into()))
            .title("Moonwalk words").inner_size(BOX.0, BOX.1).visible(false)
            .transparent(true).decorations(false).shadow(false).resizable(false).maximizable(false)
            .always_on_top(true).skip_taskbar(true).focused(false).focusable(false)
            .additional_browser_args(&browser_args())
            .on_navigation(|url| url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri")
            .build()?;
        os::float(&window);
        let spot = app.state::<App>().settings.lock().unwrap().spot;
        put_box(&window, spot)?;
        window.show()?;
        watch_pointer(window, app.clone());
        Ok(())
    };
    make().map_err(|e| e.to_string())
}
fn close_box(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("words") { let _ = window.destroy(); }
    app.state::<App>().solid[1].lock().unwrap().clear();
    desktop::see_through(1, true);
}

/// Puts the moon of the box at this spot, or as near as the screens allow. Says where that is, and which way there is room.
fn put_box(window: &WebviewWindow, spot: Option<(i32, i32)>) -> Result<Value, Box<dyn std::error::Error>> {
    let all = window.available_monitors()?;
    let home = window.primary_monitor()?.or(all.first().cloned()).ok_or("no screen")?;
    let area = |m: &tauri::Monitor| { let a = m.work_area(); [a.position.x, a.position.y, a.position.x + a.size.width as i32, a.position.y + a.size.height as i32] };
    let on = |m: &&tauri::Monitor| spot.is_some_and(|(x, y)| { let a = area(m); x >= a[0] && x < a[2] && y >= a[1] && y < a[3] });
    let screen = all.iter().find(on).cloned().unwrap_or(home);
    let (a, scale) = (area(&screen), screen.scale_factor());
    let edge = (38.0 * scale) as i32;
    let (x, y) = spot.unwrap_or((a[2] - edge, a[3] - edge));
    let (x, y) = (x.clamp(a[0] + edge, (a[2] - edge).max(a[0] + edge)), y.clamp(a[1] + edge, (a[3] - edge).max(a[1] + edge)));
    let (w, h) = ((BOX.0 * scale) as i32, (BOX.1 * scale) as i32);
    os::place(window, x - w / 2, y - h / 2, w, h)?;
    Ok(json!({ "x": x, "y": y, "left": x > (a[0] + a[2]) / 2, "up": y > (a[1] + a[3]) / 2 }))
}

/// Where the box is. With a spot it goes there, and stays there from then on once you let go of it.
#[tauri::command]
async fn spot(window: WebviewWindow, state: State<'_, App>, to: Option<(i32, i32)>, keep: bool) -> Reply<Value> {
    let to = to.or(state.settings.lock().unwrap().spot);
    let at = put_box(&window, to).map_err(|e| e.to_string())?;
    if keep {
        let mut settings = state.settings.lock().unwrap();
        settings.spot = Some((at["x"].as_i64().unwrap_or(0) as i32, at["y"].as_i64().unwrap_or(0) as i32));
        save(&state.file, &settings)?;
    }
    Ok(at)
}
fn save(file: &std::path::Path, settings: &Settings) -> Reply<()> { std::fs::write(file, serde_json::to_vec(settings).unwrap_or_default()).map_err(|e| e.to_string()) }

/// A tap on the moon of the box is a tap on Moonwalk.
#[tauri::command]
fn call(app: AppHandle) { desktop::remember_target(); let _ = app.emit_to("moon", "moon", json!({ "kind": "summon" })); }

/// The picture behind the glass, at a quarter of the size: [width, height] then BGRA.
#[tauri::command]
async fn behind(app: AppHandle) -> Reply<Response> {
    let window = moon(&app)?;
    let (at, size) = (window.outer_position().map_err(|e| e.to_string())?, window.outer_size().map_err(|e| e.to_string())?);
    let raw = os::raw(&window);
    let r = [at.x, at.y, at.x + size.width as i32, at.y + size.height as i32];
    let (w, h) = ((size.width / 4) as i32, (size.height / 4) as i32);
    let pixels = tauri::async_runtime::spawn_blocking(move || {
        os::grab_behind(raw, r, w, h)
    }).await.map_err(|e| e.to_string())?.ok_or("no picture")?;
    let mut out = Vec::with_capacity(pixels.len() + 8);
    out.extend((w as u32).to_le_bytes());
    out.extend((h as u32).to_le_bytes());
    out.extend(pixels);
    Ok(Response::new(out))
}

#[tauri::command]
fn focus(app: AppHandle) -> Reply<()> {
    moon(&app)?.set_focus().map_err(|e| e.to_string())
}

/// Who is asking, as far as it may remember, and its notes about them. Routines are there either way, because you asked for each of them.
async fn known(state: &App) -> (Option<String>, memory::Notes, u64, agent::Kept) {
    let remembers = state.settings.lock().unwrap().memory;
    let who = state.net.who().await.ok();
    let kept = agent::Kept { routines: who.as_ref().map(|w| state.memory.routines(w)).unwrap_or_default(), watching: state.watches.all() };
    let who = who.filter(|_| remembers);
    let (notes, when) = who.as_ref().map(|w| state.memory.read(w)).unwrap_or_default();
    (who, notes, when, kept)
}

/// The jobs its hands have nothing to do with: routines, and keeping an eye on things.
fn own(app: &AppHandle, who: Option<String>, chat: Vec<Value>, tell: agent::Say) -> agent::Own {
    let app = app.clone();
    Arc::new(move |step| {
        let state = app.state::<App>();
        let said = step.text.as_deref().unwrap_or("");
        let me = || who.as_deref().ok_or("they are not signed in".to_string());
        Some(match step.action.as_str() {
            "save_routine" => me().and_then(|who| state.memory.save_routine(who, said)),
            "forget_routine" => me().and_then(|who| state.memory.forget_routine(who, said)),
            "tell_me_when" => state.watches.start(said, desktop::target(), state.desktop.clone(), state.net.clone(), chat.clone(), tell.clone()),
            "stop_watching" => if state.watches.stop() { Ok("stopped".into()) } else { Err("there was nothing being watched".into()) },
            _ => return None,
        })
    })
}

/// Opens the live line while you are still talking or typing.
#[tauri::command]
async fn warm(state: State<'_, App>, time: String) -> Reply<()> {
    let (_, notes, _, kept) = known(&state).await;
    let (chat, aloud) = (state.chat.lock().unwrap().clone(), state.settings.lock().unwrap().voice);
    state.lines.warm(&state.net, &agent::about(&notes, &kept, &chat, &time, aloud)).await;
    Ok(())
}

/// What the microphone hears, piece by piece, while you talk, or a line you typed in the middle of it.
/// Says whether it still belongs to that request. If not, it is about something new.
#[tauri::command]
fn talk(state: State<'_, App>, id: u64, bytes64: Option<String>, speech: Option<bool>, breath: Option<bool>, end: Option<bool>, text: Option<String>) -> bool {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let talk = state.lines.talk(id);
    let mut taken = true;
    if let Some(sound) = bytes64.and_then(|b| STANDARD.decode(b).ok()) { taken &= talk.hear(&sound, speech == Some(true)) }
    if let Some(line) = text { taken &= talk.write(line.trim()) }
    if breath == Some(true) { taken &= talk.breathe() }
    if end == Some(true) { taken &= talk.end() }
    taken
}

/// Starts on what you typed. Without any text it is what you are saying, which can still be going on.
#[tauri::command]
async fn ask(app: AppHandle, state: State<'_, App>, id: u64, text: String, time: String) -> Reply<Value> {
    os::allowed()?;
    let (chat, aloud) = (state.chat.lock().unwrap().clone(), state.settings.lock().unwrap().voice);
    let (who, notes, when, kept) = known(&state).await;
    let events = app.clone();
    let tell: agent::Say = Arc::new(move |value| { let _ = events.emit_to("moon", "moon", value); });
    let (talk, typed) = (state.lines.talk(id), !text.is_empty());
    if typed { talk.write(&text); }
    let own = own(&app, state.net.who().await.ok(), chat.clone(), tell.clone());
    let request = agent::Request { id, text, talk, time, chat: chat.clone(), notes: notes.clone(), kept, own, aloud };
    let result = agent::run(request, state.desktop.clone(), state.net.clone(), state.lines.clone(), state.control.clone(), tell).await;
    let did = state.control.take_did();
    let (goal, said) = match result {
        // Somebody was talking, but not to Moonwalk. That is none of its business, so nothing of it is kept.
        Ok(done) if !typed && !done.acted && done.said.is_empty() => return Ok(json!({ "said": "", "silent": true })),
        Ok(done) => { remember_turn(&state, &done.words, &done.said, did.steps); (done.words, done.said) }
        Err(why) => {
            // Stopped halfway, it still has to know what to undo.
            if !did.steps.is_empty() { remember_turn(&state, &did.asked, "(I was stopped before I was done.)", did.steps) }
            return Err(why);
        }
    };
    // It takes notes now and then, or right away when you tell it something about yourself.
    let said_lately = who.is_some().then(|| {
        let mut unread = state.unread.lock().unwrap();
        unread.push(goal.clone());
        (unread.len() >= 4 || memory::worth_noting(&goal)).then(|| std::mem::take(&mut *unread).join("\n"))
    }).flatten();
    if let (Some(who), Some(goal)) = (who, said_lately) {
        let (net, memory) = (state.net.clone(), state.memory.clone());
        tauri::async_runtime::spawn(async move {
            let before: Vec<_> = chat.iter().map(|c| c["user"].clone()).collect();
            let body = json!({ "said": goal, "before": before, "soul": notes.soul, "memory": notes.memory });
            let Ok(mut answer) = net.remember(&body).await else { return };
            if app.state::<App>().settings.lock().unwrap().memory {
                let _ = memory.edit(&who, serde_json::from_value(answer["notes"].take()).unwrap_or_default(), when);
            }
        });
    }
    Ok(json!({ "said": said }))
}

/// Adds to the conversation so far. Only the newest work is kept in detail, because that is what "undo that" is about.
fn remember_turn(state: &App, asked: &str, said: &str, did: Vec<String>) {
    let mut chat = state.chat.lock().unwrap();
    let mut turn = json!({ "user": asked, "moonwalk": said });
    if !did.is_empty() {
        for old in chat.iter_mut().filter_map(Value::as_object_mut) { old.remove("did"); }
        turn["did"] = did.into();
    }
    chat.push(turn);
    let extra = chat.len().saturating_sub(8);
    chat.drain(..extra);
}

/// Everything said so far, while the user is still talking. No words means never mind.
#[tauri::command]
fn more(state: State<'_, App>, id: u64, text: String, done: bool) { state.control.hear(id, &text, done) }

#[tauri::command]
async fn notes(state: State<'_, App>) -> Reply<Value> {
    let who = state.net.who().await?;
    let mut all = serde_json::to_value(state.memory.read(&who).0).map_err(|e| e.to_string())?;
    all["routines"] = state.memory.routines(&who).into();
    Ok(all)
}

#[tauri::command]
async fn forget(state: State<'_, App>, name: String) -> Reply<()> {
    state.lines.hang_up().await;
    state.memory.forget_routine(&state.net.who().await?, &name).map(drop)
}

/// What it is keeping an eye on.
#[tauri::command]
fn watching(state: State<'_, App>) -> Vec<String> { state.watches.all() }

#[tauri::command]
fn look_away(state: State<'_, App>) { state.watches.stop(); }

/// Shows the two files, so you can read or change them yourself.
#[tauri::command]
async fn open_notes(state: State<'_, App>) -> Reply<()> {
    let folder = state.memory.folder(&state.net.who().await?);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    os::shell_open(&folder.to_string_lossy())
}

/// The page of another DotMoon app.
#[tauri::command]
fn visit(name: &str) -> Reply<()> {
    let page = match name { "pallow" | "manilla" => name, "something" => "discover#something", _ => return Err("no such app".into()) };
    os::shell_open(&format!("https://dotmoon.vercel.app/{page}"))
}

/// Forgets the files and the last few requests.
#[tauri::command]
async fn erase(state: State<'_, App>) -> Reply<()> {
    state.chat.lock().unwrap().clear();
    state.unread.lock().unwrap().clear();
    state.lines.hang_up().await;
    state.memory.erase(&state.net.who().await?)
}

#[tauri::command]
fn answer(state: State<'_, App>, yes: bool) { state.control.answer(yes) }

#[tauri::command]
fn stop(state: State<'_, App>) { state.control.stop(Why::Asked) }

#[tauri::command]
async fn speak(state: State<'_, App>, text: String) -> Reply<Response> {
    state.net.speak(&text).await.map(Response::new)
}

#[tauri::command]
async fn usage(state: State<'_, App>) -> Reply<Value> { state.net.usage().await }

#[tauri::command]
async fn set(app: AppHandle, state: State<'_, App>, name: String, value: Value) -> Reply<()> {
    if name == "autostart" {
        return os::autostart::set(value == true);
    }
    if name == "memory" {
        state.unread.lock().unwrap().clear();
    }
    if name == "wake" {
        open_ear(&app, value == true).await?;
    }
    if name == "voice" {
        // The next conversation starts knowing whether anybody hears it.
        state.lines.hang_up().await;
        if value == true { close_box(&app) } else { open_box(&app)? }
    }
    let mut settings = state.settings.lock().unwrap();
    let mut all = serde_json::to_value(&*settings).map_err(|e| e.to_string())?;
    *all.get_mut(&name).ok_or("unknown setting")? = value;
    *settings = serde_json::from_value(all).map_err(|_| "That setting can’t be that.")?;
    words::choose(settings.lang);
    save(&state.file, &settings)
}

/// Loads the wake word, or lets go of its memory.
async fn open_ear(app: &AppHandle, on: bool) -> Reply<()> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ear = if on { Some(ear::Ear::new(&handle.path().app_local_data_dir().map_err(|e| e.to_string())?)?) } else { None };
        *handle.state::<App>().ear.lock().unwrap() = ear;
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

/// A tenth of a second from the microphone, checked for "Hey Moonwalk" and then forgotten.
#[tauri::command]
async fn hear(app: AppHandle, state: State<'_, App>, request: tauri::ipc::Request<'_>) -> Reply<()> {
    let tauri::ipc::InvokeBody::Raw(sound) = request.body() else { return Err("no sound".into()) };
    let named = state.ear.lock().unwrap().as_mut().is_some_and(|ear| ear.hear(sound));
    if named {
        desktop::remember_target();
        let _ = app.emit_to("moon", "moon", json!({ "kind": "named" }));
    }
    Ok(())
}

/// Whether somebody is talking in this piece of sound. It is only looked at here, and then forgotten.
#[tauri::command]
async fn voice(app: AppHandle, state: State<'_, App>, request: tauri::ipc::Request<'_>) -> Reply<bool> {
    let tauri::ipc::InvokeBody::Raw(sound) = request.body() else { return Err("no sound".into()) };
    // The tests' microphone only beeps. This file is there while somebody "talks".
    #[cfg(feature = "driven")]
    if let Some(file) = std::env::var_os("MOONWALK_TALKING") { let _ = (&app, &state, sound); return Ok(std::path::Path::new(&file).exists()) }
    let mut voices = state.voices.lock().unwrap();
    if voices.is_none() { *voices = Some(ear::Voices::new(&app.path().app_local_data_dir().map_err(|e| e.to_string())?)?) }
    Ok(voices.as_mut().is_some_and(|v| v.hear(sound)))
}

/// The version that is newer than this one, if there is one.
#[tauri::command]
async fn newest(state: State<'_, App>) -> Reply<Option<String>> { Ok(state.net.newer().await?.map(|n| n.version)) }

/// Windows swaps the app, and says yes: it can be opened again. Elsewhere the computer's own installer takes over from the download.
#[tauri::command]
async fn update(app: AppHandle, state: State<'_, App>) -> Reply<bool> {
    let Some(new) = state.net.newer().await? else { return Ok(false) };
    #[cfg(windows)]
    {
        let file = state.net.download(&new, |part| { let _ = app.emit_to("moon", "moon", json!({ "kind": "charge", "part": part })); }).await?;
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        // Once it runs, the old one goes by another name, so ask for the name now.
        *state.next.lock().unwrap() = Some(exe.clone());
        update::swap(&exe, &file)?;
        Ok(true)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        os::shell_open(&format!("{}/{}", update::from(), new.file))?;
        Ok(false)
    }
}

/// Makes room for the version that was just put in place.
#[tauri::command]
fn reopen(app: AppHandle, state: State<'_, App>) -> Reply<()> {
    let Some(exe) = state.next.lock().unwrap().clone() else { return Ok(()) };
    std::process::Command::new(exe).arg("--updated").spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn quit(app: AppHandle) { app.exit(0) }

/// Lets clicks through wherever there is no glass, and remembers the app the user is in.
fn watch_pointer(window: WebviewWindow, app: AppHandle) {
    std::thread::spawn(move || {
        let which = (window.label() != "moon") as usize;
        let mut through = None;
        loop {
            desktop::remember_target();
            let (Ok(at), Ok(size), Ok(scale)) = (window.outer_position(), window.outer_size(), window.scale_factor()) else { return };
            let p = os::mouse();
            let near = p.0 >= at.x && p.1 >= at.y && p.0 < at.x + size.width as i32 && p.1 < at.y + size.height as i32;
            let (x, y) = ((p.0 - at.x) as f64 / scale, (p.1 - at.y) as f64 / scale);
            // Copied first: whoever holds on to it while asking about the window waits for the page, and the page may be waiting for it.
            let solid = app.state::<App>().solid[which].lock().unwrap().clone();
            // Moonwalk's own clicks go to what is under it.
            let touching = near && !desktop::busy() && solid.iter().any(|r| x >= r[0] && y >= r[1] && x <= r[2] && y <= r[3]);
            os::cut(&window, &solid, size.width as f64 / scale > HOME.0 + 1.0);
            // Linux knows the shape of the glass, so there is nothing to switch.
            if !cfg!(target_os = "linux") && through != Some(!touching) {
                through = Some(!touching);
                let _ = window.set_ignore_cursor_events(!touching);
                desktop::see_through(which, !touching);
            }
            std::thread::sleep(Duration::from_millis(if near { 12 } else { 70 }));
        }
    });
}

/// Lets the tests on Linux look inside the page. Windows has this built in. Never in the app we ship.
#[cfg(all(feature = "driven", unix))]
mod driven {
    use std::{io::{Read, Write}, net::TcpListener, sync::mpsc, thread, time::Duration};

    /// Each connection sends the inside of an async function, and gets what it returned.
    pub fn listen(window: tauri::WebviewWindow) {
        thread::spawn(move || {
            let door = TcpListener::bind("127.0.0.1:9222").expect("the test needs port 9222");
            for mut line in door.incoming().flatten() {
                let mut code = String::new();
                let _ = line.read_to_string(&mut code);
                let _ = window.eval(format!("window.said=null;(async()=>{{{code}\n}})().then(v=>{{window.said={{ok:v??null}}}},e=>{{window.said={{error:String(e)}}}})"));
                let mut answer = String::from("null");
                for _ in 0..600 {
                    let (send, hear) = mpsc::channel();
                    let _ = window.eval_with_callback("window.said", move |said| { let _ = send.send(said); });
                    answer = hear.recv_timeout(Duration::from_secs(5)).unwrap_or_default();
                    if answer.starts_with('{') { break }
                    thread::sleep(Duration::from_millis(30));
                }
                let _ = line.write_all(answer.as_bytes());
            }
        });
    }
}

fn browser_args() -> String {
    let mut args = String::from("--autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-background-networking --renderer-process-limit=1");
    if cfg!(feature = "driven") {
        args += " --remote-debugging-port=9222 --remote-allow-origins=* --use-fake-device-for-media-stream";
    }
    args
}

fn main() {
    update::clean_up();
    os::prepare();
    let summon = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| { let _ = app.emit_to("moon", "moon", json!({ "kind": "summon" })); }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, _, event| {
            if event.state() == ShortcutState::Pressed {
                desktop::remember_target();
                let _ = app.emit_to("moon", "moon", json!({ "kind": "summon" }));
            }
        }).build())
        .invoke_handler(tauri::generate_handler![
            gift, start, sign_in, sign_out, stage, solid, words, spot, call, voice, behind, focus, ask, answer, more, stop, notes, open_notes, visit, forget, watching, look_away, erase, speak, warm, talk, usage, set, hear, newest, update, reopen, quit
        ])
        .setup(move |app| {
            let folder = app.path().app_data_dir()?;
            std::fs::create_dir_all(&folder)?;
            let file = folder.join("settings.json");
            let settings: Settings = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            let (side, wake) = (settings.side, settings.wake);
            words::choose(settings.lang);
            let memories = folder.join("memory");
            app.manage(App {
                net: Arc::new(Net::new(folder)),
                desktop: Desktop::new(),
                control: Arc::default(),
                lines: Arc::default(),
                chat: Mutex::default(),
                settings: Mutex::new(settings),
                file,
                ear: Mutex::default(),
                voices: Mutex::default(),
                memory: Arc::new(memory::Memory::new(memories)),
                unread: Mutex::default(),
                watches: Arc::default(),
                solid: Default::default(),
                next: Mutex::default(),
            });
            // Another app may already own the shortcut. Moonwalk still opens from the notch.
            let shortcut = app.global_shortcut().register(summon).is_ok();

            let window = WebviewWindowBuilder::new(app, "moon", WebviewUrl::App("index.html".into()))
                .title("Moonwalk")
                .initialization_script(format!("window.shortcutWorks={shortcut}"))
                .position(0.0, 0.0)
                .inner_size(HOME.0, HOME.1)
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .resizable(false)
                .maximizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                // The page is only ever our own files, so the microphone needs no browser prompt.
                .additional_browser_args(&browser_args())
                .on_navigation(|url| url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri")
                .build()?;
            os::ready(&window);
            #[cfg(all(feature = "driven", unix))]
            driven::listen(window.clone());
            place(&window, true, side)?;
            window.show()?;
            desktop::set_bar(os::raw(&window));
            watch_pointer(window, app.handle().clone());
            if wake {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move { let _ = open_ear(&handle, true).await; });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Moonwalk could not start");
}
