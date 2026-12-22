#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod cursor;
mod desktop;
mod ear;
mod keys;
mod memory;
mod net;
mod safety;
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
const HOME: (f64, f64) = (760.0, 600.0);

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Side { #[default] Top, Left, Right, Bottom }

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
struct Settings {
    voice: bool,
    met: bool,
    /// Answers to "Hey Moonwalk". Off until you ask for it, because it keeps the microphone open.
    wake: bool,
    /// Keeps notes about you on this computer.
    memory: bool,
    side: Side,
    /// Follows Windows until you choose.
    lang: words::Lang,
    /// The microphone's name. Empty means the one Windows uses.
    mic: String,
}
impl Default for Settings {
    fn default() -> Self { Self { voice: true, met: false, wake: false, memory: true, side: Side::Top, lang: words::Lang::Windows, mic: String::new() } }
}

struct App {
    net: Arc<Net>,
    desktop: Desktop,
    control: Arc<Control>,
    chat: Mutex<Vec<Value>>,
    settings: Mutex<Settings>,
    file: PathBuf,
    ear: Mutex<Option<ear::Ear>>,
    memory: Arc<memory::Memory>,
    /// What you said since it last updated its notes.
    unread: Mutex<Vec<String>>,
    /// Where the glass is, in window pixels. Clicks anywhere else go through.
    solid: Mutex<Vec<[f64; 4]>>,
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
    let base = json!({ "settings": settings, "portuguese": words::portuguese(), "autostart": autostart::on(), "version": env!("CARGO_PKG_VERSION") });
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
    state.chat.lock().unwrap().clear();
    state.unread.lock().unwrap().clear();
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

/// Moves and resizes in one go, so it never shows up halfway. It stays clear of the taskbar.
fn place(window: &WebviewWindow, full: bool, side: Side) -> Result<(), Box<dyn std::error::Error>> {
    use windows::Win32::{Foundation::HWND, UI::WindowsAndMessaging::*};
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
    unsafe { SetWindowPos(HWND(window.hwnd()?.0), None, area.position.x + x, area.position.y + y, w, h, SWP_NOZORDER | SWP_NOACTIVATE)? };
    Ok(())
}

#[tauri::command]
fn solid(state: State<'_, App>, rects: Vec<[f64; 4]>) {
    *state.solid.lock().unwrap() = rects;
}

/// The picture behind the glass, at a quarter of the size: [width, height] then BGRA.
#[tauri::command]
async fn behind(app: AppHandle) -> Reply<Response> {
    let window = moon(&app)?;
    let (at, size) = (window.outer_position().map_err(|e| e.to_string())?, window.outer_size().map_err(|e| e.to_string())?);
    let raw = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let r = [at.x, at.y, at.x + size.width as i32, at.y + size.height as i32];
    let (w, h) = ((size.width / 4) as i32, (size.height / 4) as i32);
    let pixels = tauri::async_runtime::spawn_blocking(move || {
        glass::hidden(raw, || desktop::grab(r, w, h))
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

/// Starts on a request. Unless it is `done`, more words are still coming through `more`.
#[tauri::command]
async fn ask(app: AppHandle, state: State<'_, App>, id: u64, text: String, done: bool) -> Reply<String> {
    let chat = state.chat.lock().unwrap().clone();
    let remembers = state.settings.lock().unwrap().memory;
    let who = if remembers { state.net.who().await.ok() } else { None };
    let (notes, when) = who.as_ref().map(|w| state.memory.read(w)).unwrap_or_default();
    let events = app.clone();
    let tell: agent::Say = Arc::new(move |value| { let _ = events.emit_to("moon", "moon", value); });
    let request = agent::Request { id, text, done, chat: chat.clone(), notes: notes.clone() };
    let (goal, said) = agent::run(request, state.desktop.clone(), state.net.clone(), state.control.clone(), tell).await?;
    {
        let mut chat = state.chat.lock().unwrap();
        chat.push(json!({ "user": goal, "moonwalk": said }));
        let extra = chat.len().saturating_sub(8);
        chat.drain(..extra);
    }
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
    Ok(said)
}

/// Everything said so far, while the user is still talking. No words means never mind.
#[tauri::command]
fn more(state: State<'_, App>, id: u64, text: String, done: bool) { state.control.hear(id, &text, done) }

#[tauri::command]
async fn notes(state: State<'_, App>) -> Reply<memory::Notes> {
    Ok(state.memory.read(&state.net.who().await?).0)
}

/// Shows the two files, so you can read or change them yourself.
#[tauri::command]
async fn open_notes(state: State<'_, App>) -> Reply<()> {
    let folder = state.memory.folder(&state.net.who().await?);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    desktop::shell_open(&folder.to_string_lossy())
}

/// Forgets the files and the last few requests.
#[tauri::command]
async fn erase(state: State<'_, App>) -> Reply<()> {
    state.chat.lock().unwrap().clear();
    state.unread.lock().unwrap().clear();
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
async fn listen(state: State<'_, App>, request: tauri::ipc::Request<'_>) -> Reply<String> {
    let tauri::ipc::InvokeBody::Raw(wav) = request.body() else { return Err("no sound".into()) };
    state.net.listen(wav.clone()).await
}

#[tauri::command]
async fn usage(state: State<'_, App>) -> Reply<Value> { state.net.usage().await }

#[tauri::command]
async fn set(app: AppHandle, state: State<'_, App>, name: String, value: Value) -> Reply<()> {
    if name == "autostart" {
        return autostart::set(value == true);
    }
    if name == "memory" {
        state.unread.lock().unwrap().clear();
    }
    if name == "wake" {
        open_ear(&app, value == true).await?;
    }
    let mut settings = state.settings.lock().unwrap();
    let mut all = serde_json::to_value(&*settings).map_err(|e| e.to_string())?;
    *all.get_mut(&name).ok_or("unknown setting")? = value;
    *settings = serde_json::from_value(all).map_err(|_| "That setting can’t be that.")?;
    words::choose(settings.lang);
    std::fs::write(&state.file, serde_json::to_vec(&*settings).unwrap_or_default()).map_err(|e| e.to_string())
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

#[tauri::command]
fn quit(app: AppHandle) { app.exit(0) }

mod glass {
    use windows::Win32::{Foundation::HWND, Graphics::Dwm::DwmFlush, UI::WindowsAndMessaging::*};

    /// Leaves Moonwalk out of the picture for an instant. The rest of the time it shows up
    /// in screenshots and recordings like any other app.
    pub fn hidden<R>(raw: isize, take: impl FnOnce() -> R) -> R {
        let window = HWND(raw as *mut _);
        unsafe {
            let _ = SetWindowDisplayAffinity(window, WDA_EXCLUDEFROMCAPTURE);
            let _ = DwmFlush();
            let _ = DwmFlush();
            let result = take();
            let _ = SetWindowDisplayAffinity(window, WDA_NONE);
            result
        }
    }
}

mod autostart {
    use windows::{core::{w, HSTRING}, Win32::{Foundation::ERROR_SUCCESS, System::Registry::*}};

    const PATH: windows::core::PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    const NAME: windows::core::PCWSTR = w!("Moonwalk");

    pub fn on() -> bool {
        unsafe { RegGetValueW(HKEY_CURRENT_USER, PATH, NAME, RRF_RT_REG_SZ, None, None, None) == ERROR_SUCCESS }
    }

    pub fn set(on: bool) -> Result<(), String> {
        let result = unsafe {
            if on {
                let path = std::env::current_exe().map_err(|e| e.to_string())?;
                let value = HSTRING::from(format!("\"{}\"", path.display()));
                RegSetKeyValueW(HKEY_CURRENT_USER, PATH, NAME, REG_SZ.0, Some(value.as_ptr() as *const _), (value.len() as u32 + 1) * 2)
            } else {
                RegDeleteKeyValueW(HKEY_CURRENT_USER, PATH, NAME)
            }
        };
        if result == ERROR_SUCCESS { Ok(()) } else { Err("Windows didn’t allow that.".into()) }
    }
}

/// Lets clicks through wherever there is no glass, and remembers the app the user is in.
fn watch_pointer(window: WebviewWindow, app: AppHandle) {
    std::thread::spawn(move || {
        let mut through = None;
        loop {
            desktop::remember_target();
            let (Ok(at), Ok(size), Ok(scale)) = (window.outer_position(), window.outer_size(), window.scale_factor()) else { return };
            let p = desktop::mouse();
            let near = p.x >= at.x && p.y >= at.y && p.x < at.x + size.width as i32 && p.y < at.y + size.height as i32;
            let (x, y) = ((p.x - at.x) as f64 / scale, (p.y - at.y) as f64 / scale);
            let touching = near && app.state::<App>().solid.lock().unwrap().iter().any(|r| x >= r[0] && y >= r[1] && x <= r[2] && y <= r[3]);
            if through != Some(!touching) {
                through = Some(!touching);
                let _ = window.set_ignore_cursor_events(!touching);
            }
            std::thread::sleep(Duration::from_millis(if near { 12 } else { 70 }));
        }
    });
}

fn browser_args() -> String {
    let mut args = String::from("--autoplay-policy=no-user-gesture-required --use-fake-ui-for-media-stream --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-background-networking --renderer-process-limit=1");
    if cfg!(feature = "driven") {
        args += " --remote-debugging-port=9222 --remote-allow-origins=* --use-fake-device-for-media-stream";
    }
    args
}

fn main() {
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
            gift, start, sign_in, sign_out, stage, solid, behind, focus, ask, answer, more, stop, notes, open_notes, erase, speak, listen, usage, set, hear, quit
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
                chat: Mutex::default(),
                settings: Mutex::new(settings),
                file,
                ear: Mutex::default(),
                memory: Arc::new(memory::Memory::new(memories)),
                unread: Mutex::default(),
                solid: Mutex::default(),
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
            place(&window, true, side)?;
            window.show()?;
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
