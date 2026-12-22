//! Eyes and hands. Reads the real interface tree Windows exposes (UI Automation)
//! in one cached call, and acts on it without borrowing the user's mouse when it can.

use crate::{cursor::Cursor, keys, safety};
use serde::{Deserialize, Serialize};
use std::{
    sync::atomic::{AtomicBool, AtomicIsize, Ordering},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::{w, Interface, BOOL, BSTR, HSTRING, PWSTR},
    Win32::{
        Foundation::*,
        Graphics::Gdi::*,
        System::{Com::*, Threading::*, Variant::VARIANT},
        UI::{
            Accessibility::*,
            Input::KeyboardAndMouse::*,
            Shell::*,
            WindowsAndMessaging::*,
        },
    },
};

const MAX_ELEMENTS: usize = 300;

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

pub fn hwnd(raw: isize) -> HWND {
    HWND(raw as *mut _)
}

fn pid(window: HWND) -> u32 {
    let mut id = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut id)) };
    id
}

/// Called often: remembers the last real window that had focus.
pub fn remember_target() {
    let front = unsafe { GetForegroundWindow() };
    if !front.is_invalid() && pid(front) != std::process::id() {
        TARGET.store(front.0 as isize, Ordering::Relaxed);
    }
}

fn target() -> HWND {
    remember_target();
    let window = hwnd(TARGET.load(Ordering::Relaxed));
    if unsafe { IsWindow(Some(window)) }.as_bool() { window } else { unsafe { GetDesktopWindow() } }
}

fn bring_forward(window: HWND) {
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        if GetForegroundWindow() == window || SetForegroundWindow(window).as_bool() {
            return;
        }
        // Windows refuses background focus changes unless input was just seen.
        keys::tap(VK_MENU);
        let _ = SetForegroundWindow(window);
    }
}

// ---------- letting go when the user grabs the mouse ----------

static OURS: AtomicBool = AtomicBool::new(false);

pub fn mouse() -> POINT {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    p
}

/// Watches the real mouse while Moonwalk works. Calls `grabbed` once if the user moves it.
pub fn watch_mouse(working: std::sync::Arc<AtomicBool>, grabbed: impl FnOnce() + Send + 'static) {
    thread::spawn(move || {
        let (mut last, mut travel, mut since) = (mouse(), 0, Instant::now());
        while working.load(Ordering::Relaxed) {
            thread::sleep(Duration::from_millis(15));
            let now = mouse();
            if OURS.load(Ordering::Relaxed) || since.elapsed() > Duration::from_millis(400) {
                (travel, since) = (0, Instant::now());
            }
            if !OURS.load(Ordering::Relaxed) {
                travel += (now.x - last.x).abs() + (now.y - last.y).abs();
            }
            last = now;
            if travel > 45 {
                return grabbed();
            }
        }
    });
}

// ---------- the worker: every UI Automation call happens on one thread ----------

type Job = Box<dyn FnOnce(&mut Worker) + Send>;

#[derive(Clone)]
pub struct Desktop(mpsc::Sender<Job>);

impl Desktop {
    pub fn new() -> Self {
        let (send, receive) = mpsc::channel::<Job>();
        thread::Builder::new()
            .name("desktop".into())
            .spawn(move || {
                let mut worker = Worker::new().expect("UI Automation is part of Windows");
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
    uia: IUIAutomation,
    cache: IUIAutomationCacheRequest,
    condition: IUIAutomationCondition,
    handles: Vec<IUIAutomationElement>,
    pub last: Snapshot,
    apps: Vec<(String, String)>,
    pub cursor: Cursor,
    shot: Option<([i32; 4], f64)>,
}

fn text(result: windows::core::Result<BSTR>, max: usize) -> String {
    let raw = result.map(|b| b.to_string()).unwrap_or_default();
    let clean = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() > max { clean.chars().take(max).collect::<String>() + "…" } else { clean }
}

fn role(kind: UIA_CONTROLTYPE_ID) -> Option<(&'static str, bool)> {
    #[allow(non_upper_case_globals)]
    Some(match kind {
        UIA_ButtonControlTypeId | UIA_SplitButtonControlTypeId => ("button", true),
        UIA_EditControlTypeId => ("edit", true),
        UIA_DocumentControlTypeId => ("document", true),
        UIA_HyperlinkControlTypeId => ("link", true),
        UIA_CheckBoxControlTypeId => ("checkbox", true),
        UIA_RadioButtonControlTypeId => ("radio", true),
        UIA_ComboBoxControlTypeId => ("combo", true),
        UIA_MenuItemControlTypeId => ("menuitem", true),
        UIA_TabItemControlTypeId => ("tab", true),
        UIA_ListItemControlTypeId => ("listitem", true),
        UIA_TreeItemControlTypeId => ("treeitem", true),
        UIA_DataItemControlTypeId => ("row", true),
        UIA_SliderControlTypeId => ("slider", true),
        UIA_SpinnerControlTypeId => ("spinner", true),
        UIA_HeaderItemControlTypeId => ("column", true),
        UIA_TextControlTypeId => ("text", false),
        UIA_ImageControlTypeId => ("image", false),
        UIA_GroupControlTypeId | UIA_CustomControlTypeId | UIA_PaneControlTypeId | UIA_ListControlTypeId => ("group", false),
        _ => return None,
    })
}

fn inside(a: [i32; 4], b: [i32; 4]) -> bool {
    a[0] >= b[0] - 2 && a[1] >= b[1] - 2 && a[2] <= b[2] + 2 && a[3] <= b[3] + 2
}

fn window_rect(window: HWND) -> [i32; 4] {
    let mut r = RECT::default();
    let _ = unsafe { GetWindowRect(window, &mut r) };
    [r.left, r.top, r.right, r.bottom]
}

fn window_title(window: HWND) -> String {
    let mut buffer = [0u16; 200];
    let n = unsafe { GetWindowTextW(window, &mut buffer) } as usize;
    String::from_utf16_lossy(&buffer[..n])
}

fn process_name(window: HWND) -> String {
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid(window)) else { return String::new() };
        let mut buffer = [0u16; 400];
        let mut n = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut n);
        let _ = CloseHandle(process);
        if ok.is_err() { return String::new() }
        let path = String::from_utf16_lossy(&buffer[..n as usize]);
        path.rsplit('\\').next().unwrap_or("").to_lowercase()
    }
}

fn top_windows() -> Vec<HWND> {
    unsafe extern "system" fn each(window: HWND, out: LPARAM) -> BOOL {
        let out = unsafe { &mut *(out.0 as *mut Vec<HWND>) };
        let mut cloaked = 0u32;
        unsafe {
            use windows::Win32::Graphics::Dwm::*;
            let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4);
            if IsWindowVisible(window).as_bool() && cloaked == 0 && pid(window) != std::process::id() {
                out.push(window);
            }
        }
        true.into()
    }
    let mut out: Vec<HWND> = Vec::new();
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut out as *mut _ as isize)) };
    out
}

impl Worker {
    fn new() -> windows::core::Result<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let uia: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
            // A frozen app must not freeze Moonwalk.
            if let Ok(v2) = uia.cast::<IUIAutomation2>() {
                let _ = v2.SetConnectionTimeout(1500);
                let _ = v2.SetTransactionTimeout(1500);
                let _ = v2.SetAutoSetFocus(false);
            }
            let cache = uia.CreateCacheRequest()?;
            for property in [
                UIA_ControlTypePropertyId, UIA_NamePropertyId, UIA_BoundingRectanglePropertyId, UIA_IsEnabledPropertyId,
                UIA_IsPasswordPropertyId, UIA_HasKeyboardFocusPropertyId, UIA_ValueValuePropertyId,
                UIA_ToggleToggleStatePropertyId, UIA_SelectionItemIsSelectedPropertyId, UIA_ExpandCollapseExpandCollapseStatePropertyId,
                UIA_IsInvokePatternAvailablePropertyId,
            ] {
                cache.AddProperty(property)?;
            }
            let on_screen = uia.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
            let condition = uia.CreateAndCondition(&uia.ControlViewCondition()?, &on_screen)?;
            Ok(Self {
                uia, cache, condition,
                handles: vec![], last: Snapshot::default(), apps: vec![], cursor: Cursor::new(), shot: None,
            })
        }
    }

    // ---------- eyes ----------

    /// Everything on screen in the window in front, plus its menus and pop-ups.
    pub fn look(&mut self) -> Snapshot {
        let started = Instant::now();
        let front = target();
        let tops = top_windows();
        let mut snap = Snapshot { title: window_title(front), process: process_name(front), ..Default::default() };
        snap.windows = tops.iter().map(|w| (w.0 as isize, window_title(*w))).filter(|(_, t)| !t.is_empty() && t != "Program Manager").take(20).collect();

        self.handles.clear();
        let popups: Vec<HWND> = tops.iter().copied().filter(|w| *w != front && pid(*w) == pid(front)).take(3).collect();
        for window in popups.into_iter().chain([front]) {
            self.read(window, &mut snap);
        }
        snap.took = started.elapsed();
        self.last = snap.clone();
        snap
    }

    fn read(&mut self, window: HWND, snap: &mut Snapshot) {
        let bounds = window_rect(window);
        let found = unsafe {
            self.uia
                .ElementFromHandle(window)
                .and_then(|root| root.FindAllBuildCache(TreeScope_Descendants, &self.condition, &self.cache))
        };
        let Ok(found) = found else { return };
        let mut parent: Option<Element> = None;
        for i in 0..unsafe { found.Length() }.unwrap_or(0) {
            if snap.elements.len() >= MAX_ELEMENTS {
                break;
            }
            let Ok(item) = (unsafe { found.GetElement(i) }) else { continue };
            let Some(element) = describe(&item, bounds) else { continue };
            // A label inside a button it names adds nothing.
            if let Some(p) = &parent {
                if matches!(element.role, "text" | "image" | "group") && inside(element.rect, p.rect) && p.name.contains(&element.name) {
                    continue;
                }
            }
            if !matches!(element.role, "text" | "image" | "group") {
                parent = Some(element.clone());
            }
            snap.elements.push(element);
            self.handles.push(item);
        }
    }

    /// Waits until the screen stops changing, so the next look is worth having.
    pub fn settle(&mut self) -> Snapshot {
        let started = Instant::now();
        let mut before = self.look();
        while started.elapsed() < Duration::from_millis(1500) {
            thread::sleep(Duration::from_millis(70));
            let now = self.look();
            let same = now.title == before.title
                && now.elements.len() == before.elements.len()
                && now.elements.iter().zip(&before.elements).all(|(a, b)| a.name == b.name && a.value == b.value && a.rect == b.rect);
            if same && !now.elements.is_empty() {
                return now;
            }
            before = now;
        }
        before
    }

    /// A picture, for apps that don't describe themselves.
    pub fn photograph(&mut self) -> Option<Shot> {
        let r = window_rect(target());
        let screen = screen_rect();
        let r = [r[0].max(screen[0]), r[1].max(screen[1]), r[2].min(screen[2]), r[3].min(screen[3])];
        let (w, h) = (r[2] - r[0], r[3] - r[1]);
        if w < 8 || h < 8 {
            return None;
        }
        let scale = (1280.0 / w.max(h) as f64).min(1.0);
        let (width, height) = ((w as f64 * scale) as i32, (h as f64 * scale) as i32);
        let pixels = grab(r, width, height)?;
        let mut jpeg = Vec::new();
        jpeg_encoder::Encoder::new(&mut jpeg, 72)
            .encode(&pixels, width as u16, height as u16, jpeg_encoder::ColorType::Bgra)
            .ok()?;
        self.shot = Some((r, scale));
        Some(Shot { jpeg, width, height })
    }

    // ---------- hands ----------

    pub fn find(&self, step: &Step) -> Option<&Element> {
        self.last.elements.get(step.id?)
    }

    fn handle(&self, step: &Step) -> Result<&IUIAutomationElement, String> {
        let id = step.id.ok_or("no id given")?;
        self.handles.get(id).ok_or(format!("there is no element {id}"))
    }

    fn point(&self, step: &Step) -> Result<POINT, String> {
        if step.id.is_some() {
            let r = self.find(step).ok_or("there is no such element")?.rect;
            return Ok(POINT { x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2 });
        }
        let (Some(x), Some(y), Some((r, scale))) = (step.x, step.y, self.shot) else { return Err("needs an id, or x and y from a picture".into()) };
        let p = POINT { x: r[0] + (x / scale) as i32, y: r[1] + (y / scale) as i32 };
        if p.x < r[0] || p.y < r[1] || p.x >= r[2] || p.y >= r[3] {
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
                if step.id.is_some() && self.activate(self.handle(step)?) {
                    return Ok("clicked".into());
                }
                bring_forward(target());
                click(p, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 1);
                Ok("clicked".into())
            }
            "double_click" | "right_click" => {
                let p = self.point(step)?;
                self.cursor.go(p);
                self.cursor.press();
                bring_forward(target());
                if step.action == "right_click" {
                    click(p, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 1);
                } else {
                    click(p, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 2);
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
                    unsafe {
                        if let Ok(value) = item.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) {
                            if !value.CurrentIsReadOnly().map(|b| b.as_bool()).unwrap_or(true)
                                && value.SetValue(&BSTR::from(said)).is_ok()
                                && value.CurrentValue().map(|v| v.to_string().replace('\r', "") == said).unwrap_or(false)
                            {
                                let _ = item.SetFocus();
                                return Ok("typed".into());
                            }
                        }
                        bring_forward(target());
                        if item.SetFocus().is_err() {
                            click(p, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 1);
                        }
                    }
                    thread::sleep(Duration::from_millis(40));
                    keys::combo("ctrl+a")?;
                } else {
                    bring_forward(target());
                    if self.focus_is_password() {
                        return Err("password boxes are off limits; ask the user to type it".into());
                    }
                }
                keys::write(said);
                Ok("typed".into())
            }
            "keys" => {
                bring_forward(target());
                keys::combo(said)?;
                Ok("pressed".into())
            }
            "scroll" => {
                let p = if step.id.is_some() || step.x.is_some() {
                    self.point(step)?
                } else {
                    let r = window_rect(target());
                    POINT { x: (r[0] + r[2]) / 2, y: (r[1] + r[3]) / 2 }
                };
                self.cursor.go(p);
                scroll(p, if said == "up" { 5 } else { -5 });
                Ok("scrolled".into())
            }
            "focus" => {
                let raw: isize = said.parse().map_err(|_| "needs a window number")?;
                if !self.last.windows.iter().any(|(id, _)| *id == raw) {
                    return Err("there is no such window".into());
                }
                bring_forward(hwnd(raw));
                TARGET.store(raw, Ordering::Relaxed);
                Ok("switched".into())
            }
            "open" => self.open(said),
            "wait" => {
                thread::sleep(Duration::from_millis(800));
                Ok("waited".into())
            }
            other => Err(format!("unknown action {other}")),
        }
    }

    fn focus_is_password(&self) -> bool {
        unsafe { self.uia.GetFocusedElement().and_then(|e| e.CurrentIsPassword()) }.map(|b| b.as_bool()).unwrap_or(false)
    }

    /// Uses the control itself, so the user's mouse stays where it is.
    #[allow(non_upper_case_globals)]
    fn activate(&self, item: &IUIAutomationElement) -> bool {
        unsafe {
            if let Ok(p) = item.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) {
                // A click that opens a dialog can hold this call until it times out. It still clicked.
                return match p.Invoke() {
                    Ok(()) => true,
                    Err(e) => e.code().0 as u32 == UIA_E_TIMEOUT,
                };
            }
            if let Ok(p) = item.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
                return p.Toggle().is_ok();
            }
            if let Ok(p) = item.GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(UIA_ExpandCollapsePatternId) {
                return match p.CurrentExpandCollapseState() {
                    Ok(ExpandCollapseState_Collapsed) => p.Expand().is_ok(),
                    Ok(ExpandCollapseState_Expanded) => p.Collapse().is_ok(),
                    _ => false,
                };
            }
            if let Ok(p) = item.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId) {
                return p.Select().is_ok();
            }
        }
        false
    }

    fn open(&mut self, what: &str) -> Result<String, String> {
        if what.starts_with("https://") || what.starts_with("http://") {
            shell_open(what)?;
            return Ok("opened".into());
        }
        if self.apps.is_empty() {
            self.apps = installed_apps().map_err(|e| e.to_string())?;
        }
        let (name, id) = safety::best_app(&self.apps, what).ok_or(format!("no installed app is called {what}"))?;
        shell_open(&format!("shell:AppsFolder\\{id}"))?;
        // Wait for its window rather than for a fixed time.
        let before = unsafe { GetForegroundWindow() };
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(6) && unsafe { GetForegroundWindow() } == before {
            thread::sleep(Duration::from_millis(40));
        }
        remember_target();
        Ok(format!("opened {name}"))
    }
}

fn describe(item: &IUIAutomationElement, bounds: [i32; 4]) -> Option<Element> {
    unsafe {
        let (kind, useful) = role(item.CachedControlType().ok()?)?;
        let flag = |id| item.GetCachedPropertyValue(id).ok().and_then(|v| bool::try_from(&v).ok()).unwrap_or(false);
        let number = |id| item.GetCachedPropertyValue(id).ok().and_then(|v| i32::try_from(&v).ok());
        let name = text(item.CachedName(), 90);
        if !useful && (name.is_empty() || (kind == "group" && !flag(UIA_IsInvokePatternAvailablePropertyId))) {
            return None;
        }
        let r = item.CachedBoundingRectangle().ok()?;
        let rect = [r.left.max(bounds[0]), r.top.max(bounds[1]), r.right.min(bounds[2]), r.bottom.min(bounds[3])];
        if rect[2] - rect[0] < 3 || rect[3] - rect[1] < 3 {
            return None;
        }
        let password = item.CachedIsPassword().map(|b| b.as_bool()).unwrap_or(false);
        let value = if password {
            String::new()
        } else {
            text(item.GetCachedPropertyValue(UIA_ValueValuePropertyId).and_then(|v| BSTR::try_from(&v)), 200)
        };
        let mut state = Vec::new();
        if item.CachedHasKeyboardFocus().map(|b| b.as_bool()).unwrap_or(false) { state.push("focused") }
        if matches!(kind, "checkbox" | "button") && number(UIA_ToggleToggleStatePropertyId) == Some(1) { state.push("on") }
        if flag(UIA_SelectionItemIsSelectedPropertyId) { state.push("selected") }
        if matches!(kind, "combo" | "treeitem" | "menuitem") && number(UIA_ExpandCollapseExpandCollapseStatePropertyId) == Some(1) { state.push("open") }
        let enabled = item.CachedIsEnabled().map(|b| b.as_bool()).unwrap_or(true);
        if !enabled { state.push("disabled") }
        Some(Element { role: kind, value: if value == name { String::new() } else { value }, name, state: state.join(" "), password, enabled, rect })
    }
}

// ---------- mouse ----------

fn mouse_input(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: flags, mouseData: data as u32, ..Default::default() } } }
}

/// Borrows the real mouse for a moment and puts it back where it was.
fn borrow_mouse(p: POINT, act: impl FnOnce()) {
    let home = mouse();
    OURS.store(true, Ordering::Relaxed);
    let _ = unsafe { SetCursorPos(p.x, p.y) };
    thread::sleep(Duration::from_millis(12));
    act();
    thread::sleep(Duration::from_millis(25));
    let _ = unsafe { SetCursorPos(home.x, home.y) };
    thread::sleep(Duration::from_millis(20));
    OURS.store(false, Ordering::Relaxed);
}

fn click(p: POINT, down: MOUSE_EVENT_FLAGS, up: MOUSE_EVENT_FLAGS, times: usize) {
    borrow_mouse(p, || {
        for _ in 0..times {
            unsafe { SendInput(&[mouse_input(down, 0), mouse_input(up, 0)], size_of::<INPUT>() as i32) };
        }
    });
}

fn scroll(p: POINT, notches: i32) {
    borrow_mouse(p, || {
        unsafe { SendInput(&[mouse_input(MOUSEEVENTF_WHEEL, notches * 120)], size_of::<INPUT>() as i32) };
    });
}

// ---------- apps ----------

pub fn shell_open(what: &str) -> Result<(), String> {
    let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(what), None, None, SW_SHOWNORMAL) };
    if result.0 as isize > 32 { Ok(()) } else { Err(format!("Windows could not open {what}")) }
}

/// Every app in the Start menu, as (name, id).
fn installed_apps() -> windows::core::Result<Vec<(String, String)>> {
    let mut out = Vec::new();
    unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
        let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
        loop {
            let mut next = [None];
            let mut got = 0;
            if items.Next(&mut next, Some(&mut got)).is_err() || got == 0 { break }
            let Some(item) = next[0].take() else { break };
            let read = |kind| -> windows::core::Result<String> {
                let raw = item.GetDisplayName(kind)?;
                let value = raw.to_string().unwrap_or_default();
                CoTaskMemFree(Some(raw.0 as *const _));
                Ok(value)
            };
            if let (Ok(name), Ok(id)) = (read(SIGDN_NORMALDISPLAY), read(SIGDN_PARENTRELATIVEPARSING)) {
                out.push((name, id));
            }
        }
    }
    Ok(out)
}

// ---------- pixels ----------

pub fn screen_rect() -> [i32; 4] {
    unsafe {
        let (x, y) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
        [x, y, x + GetSystemMetrics(SM_CXVIRTUALSCREEN), y + GetSystemMetrics(SM_CYVIRTUALSCREEN)]
    }
}

/// Copies part of the screen, resized, as BGRA rows from the top.
pub fn grab(r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> {
    if width < 1 || height < 1 {
        return None;
    }
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let old = SelectObject(memory, bitmap.into());
        SetStretchBltMode(memory, HALFTONE);
        let copied = StretchBlt(memory, 0, 0, width, height, Some(screen), r[0], r[1], r[2] - r[0], r[3] - r[1], SRCCOPY).as_bool();
        SelectObject(memory, old);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        let rows = GetDIBits(memory, bitmap, 0, height as u32, Some(pixels.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        (copied && rows == height).then_some(pixels)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORM: &str = r#"
        Add-Type -AssemblyName System.Windows.Forms
        $f = New-Object Windows.Forms.Form -Property @{ Text = 'Moonwalk test'; Width = 420; Height = 300; TopMost = $true }
        $name = New-Object Windows.Forms.TextBox -Property @{ AccessibleName = 'Name'; Left = 20; Top = 20; Width = 200 }
        $pin = New-Object Windows.Forms.TextBox -Property @{ AccessibleName = 'Pin'; Left = 20; Top = 60; Width = 200; UseSystemPasswordChar = $true; Text = 'hunter2' }
        $tick = New-Object Windows.Forms.CheckBox -Property @{ Text = 'Loud'; Left = 20; Top = 100 }
        $go = New-Object Windows.Forms.Button -Property @{ Text = 'Greet'; Left = 20; Top = 140 }
        $out = New-Object Windows.Forms.Label -Property @{ Text = 'waiting'; Left = 20; Top = 190; Width = 300 }
        $go.Add_Click({ $out.Text = "Hello $($name.Text) $($tick.Checked)" })
        $f.Controls.AddRange(@($name, $pin, $tick, $go, $out)); $f.Add_Shown({ $f.Activate() }); [void]$f.ShowDialog()
    "#;

    /// Drives a real window: sees the controls, types, ticks, clicks, and leaves the mouse alone.
    #[test]
    fn works_a_real_window() {
        struct Form(std::process::Child);
        impl Drop for Form {
            fn drop(&mut self) { let _ = self.0.kill(); }
        }
        let _form = Form(std::process::Command::new("powershell").args(["-NoProfile", "-STA", "-Command", FORM]).spawn().unwrap());
        let mut worker = Worker::new().unwrap();
        let started = Instant::now();
        let window = loop {
            if let Some(w) = top_windows().into_iter().find(|w| window_title(*w) == "Moonwalk test") { break w }
            assert!(started.elapsed() < Duration::from_secs(40), "the test window never opened");
            thread::sleep(Duration::from_millis(100));
        };
        bring_forward(window);
        thread::sleep(Duration::from_millis(300));
        TARGET.store(window.0 as isize, Ordering::Relaxed);
        let home = mouse();

        let snap = worker.settle();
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
        let now = mouse();
        assert_eq!((now.x, now.y), (home.x, home.y), "the user's mouse did not move");
    }

    #[test]
    fn finds_installed_apps() {
        let _worker = Worker::new().unwrap();
        let apps = installed_apps().unwrap();
        println!("{} apps", apps.len());
        assert!(apps.len() > 5);
    }
}
