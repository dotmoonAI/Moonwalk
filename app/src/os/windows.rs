//! Windows: UI Automation, SendInput, GDI.

use crate::{
    cursor::{paint, Look, Motion},
    desktop::{inside, tidy, Element, Snapshot, MAX_ELEMENTS},
};
use std::{
    cell::RefCell,
    sync::{atomic::{AtomicIsize, Ordering}, Arc},
    thread,
};
use tauri::WebviewWindow;
use windows::{
    core::{w, Interface, BOOL, BSTR, HSTRING, PWSTR},
    Win32::{
        Foundation::*,
        Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS},
        Globalization::GetUserDefaultUILanguage,
        Graphics::{Dwm::DwmFlush, Gdi::*},
        System::{Com::*, LibraryLoader::GetModuleHandleW, Threading::*, Variant::VARIANT},
        UI::{
            Accessibility::*,
            HiDpi::GetDpiForSystem,
            Input::KeyboardAndMouse::*,
            Shell::*,
            WindowsAndMessaging::*,
        },
    },
};

pub type Node = IUIAutomationElement;
pub const SELECT_ALL: &str = "ctrl+a";
/// The brain already knows Windows.
pub const ABOUT: &str = "";

// ---------- windows ----------

fn hwnd(raw: isize) -> HWND {
    HWND(raw as *mut _)
}

fn pid(window: HWND) -> u32 {
    let mut id = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut id)) };
    id
}

/// The window in front, unless it is Moonwalk's own.
pub fn front() -> isize {
    let front = unsafe { GetForegroundWindow() };
    if !front.is_invalid() && pid(front) != std::process::id() { front.0 as isize } else { 0 }
}

pub fn exists(window: isize) -> bool { unsafe { IsWindow(Some(hwnd(window))) }.as_bool() }

/// What there is to look at when no window is open.
pub fn nothing() -> isize { unsafe { GetDesktopWindow() }.0 as isize }

/// Its own menus and pop-ups, which are windows too.
pub fn popups(front: isize) -> Vec<isize> {
    top_windows().into_iter().filter(|w| w.0 as isize != front && pid(*w) == pid(hwnd(front))).take(3).map(|w| w.0 as isize).collect()
}

pub fn windows() -> Vec<(isize, String)> {
    top_windows().iter().map(|w| (w.0 as isize, window_title(w.0 as isize))).filter(|(_, t)| !t.is_empty() && t != "Program Manager").take(20).collect()
}

pub fn bring_forward(window: isize) {
    let window = hwnd(window);
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        if GetForegroundWindow() == window || SetForegroundWindow(window).as_bool() {
            return;
        }
        // Windows refuses background focus changes unless input was just seen.
        tap(VK_MENU);
        let _ = SetForegroundWindow(window);
    }
}

pub fn window_rect(window: isize) -> [i32; 4] {
    let mut r = RECT::default();
    let _ = unsafe { GetWindowRect(hwnd(window), &mut r) };
    [r.left, r.top, r.right, r.bottom]
}

pub fn window_title(window: isize) -> String {
    let mut buffer = [0u16; 200];
    let n = unsafe { GetWindowTextW(hwnd(window), &mut buffer) } as usize;
    String::from_utf16_lossy(&buffer[..n])
}

pub fn process_name(window: isize) -> String {
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid(hwnd(window))) else { return String::new() };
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

// ---------- eyes ----------

pub struct Eyes {
    uia: IUIAutomation,
    cache: IUIAutomationCacheRequest,
    condition: IUIAutomationCondition,
}

impl Eyes {
    pub fn new() -> Result<Self, String> { Self::make().map_err(|e| e.to_string()) }

    fn make() -> windows::core::Result<Self> {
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
            Ok(Self { uia, cache, condition })
        }
    }

    /// Reads the real interface tree in one cached call.
    pub fn read(&mut self, window: isize, snap: &mut Snapshot, nodes: &mut Vec<Node>) {
        let bounds = window_rect(window);
        let found = unsafe {
            self.uia
                .ElementFromHandle(hwnd(window))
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
            nodes.push(item);
        }
    }

    /// Fills a box in one go, if the box allows it.
    pub fn fill(&self, item: &Node, said: &str) -> bool {
        unsafe {
            let Ok(value) = item.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId) else { return false };
            let filled = !value.CurrentIsReadOnly().map(|b| b.as_bool()).unwrap_or(true)
                && value.SetValue(&BSTR::from(said)).is_ok()
                && value.CurrentValue().map(|v| v.to_string().replace('\r', "") == said).unwrap_or(false);
            if filled {
                let _ = item.SetFocus();
            }
            filled
        }
    }

    pub fn focus(&self, item: &Node) -> bool { unsafe { item.SetFocus() }.is_ok() }

    pub fn focus_is_password(&self) -> bool {
        unsafe { self.uia.GetFocusedElement().and_then(|e| e.CurrentIsPassword()) }.map(|b| b.as_bool()).unwrap_or(false)
    }

    /// Uses the control itself, so the user's mouse stays where it is.
    #[allow(non_upper_case_globals)]
    pub fn activate(&self, item: &Node) -> bool {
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

fn text(result: windows::core::Result<BSTR>, max: usize) -> String {
    tidy(&result.map(|b| b.to_string()).unwrap_or_default(), max)
}

// ---------- mouse ----------

pub fn mouse() -> (i32, i32) {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    (p.x, p.y)
}

pub fn move_mouse(x: i32, y: i32) {
    let _ = unsafe { SetCursorPos(x, y) };
}

fn mouse_input(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dwFlags: flags, mouseData: data as u32, ..Default::default() } } }
}

pub fn click(_: (i32, i32), right: bool, times: usize) {
    let (down, up) = if right { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
    for _ in 0..times {
        unsafe { SendInput(&[mouse_input(down, 0), mouse_input(up, 0)], size_of::<INPUT>() as i32) };
    }
}

/// The left button, down or up again.
pub fn hold(_: (i32, i32), down: bool) {
    unsafe { SendInput(&[mouse_input(if down { MOUSEEVENTF_LEFTDOWN } else { MOUSEEVENTF_LEFTUP }, 0)], size_of::<INPUT>() as i32) };
}
/// Moves while it is held. Some apps only follow a mouse that really moves, so it isn't just put there.
pub fn pull(to: (i32, i32)) {
    let [x, y, w, h] = [SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN].map(|m| unsafe { GetSystemMetrics(m) });
    let share = |at: i32, size: i32| ((at as i64 * 65536 + 32768) / size.max(1) as i64) as i32;
    let mut input = mouse_input(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, 0);
    (input.Anonymous.mi.dx, input.Anonymous.mi.dy) = (share(to.0 - x, w), share(to.1 - y, h));
    unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
}

pub fn wheel(notches: i32) {
    unsafe { SendInput(&[mouse_input(MOUSEEVENTF_WHEEL, notches * 120)], size_of::<INPUT>() as i32) };
}

// ---------- keyboard ----------

fn key(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, ..Default::default() } } }
}

fn send(inputs: &[INPUT]) {
    unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
}

fn tap(vk: VIRTUAL_KEY) {
    send(&[key(vk, 0, KEYBD_EVENT_FLAGS(0)), key(vk, 0, KEYEVENTF_KEYUP)]);
}

pub fn write(text: &str) {
    for line in text.replace('\r', "").split_inclusive('\n') {
        let inputs: Vec<INPUT> = line
            .trim_end_matches('\n')
            .encode_utf16()
            .flat_map(|unit| [key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE), key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)])
            .collect();
        for part in inputs.chunks(200) {
            send(part);
        }
        if line.ends_with('\n') {
            tap(VK_RETURN);
        }
    }
}

fn parse(combo: &str) -> Result<Vec<VIRTUAL_KEY>, String> {
    combo.split('+').map(|part| code(part.trim())).collect()
}

fn code(name: &str) -> Result<VIRTUAL_KEY, String> {
    let name = name.to_lowercase();
    let mut letters = name.chars();
    if let (Some(c), None) = (letters.next(), letters.next()) {
        if c.is_ascii_alphanumeric() {
            return Ok(VIRTUAL_KEY(c.to_ascii_uppercase() as u16));
        }
    }
    if let Some(n) = name.strip_prefix('f').and_then(|n| n.parse::<u16>().ok()).filter(|n| (1..=12).contains(n)) {
        return Ok(VIRTUAL_KEY(VK_F1.0 + n - 1));
    }
    Ok(match name.as_str() {
        "ctrl" | "control" => VK_CONTROL,
        "shift" => VK_SHIFT,
        "alt" => VK_MENU,
        "win" => VK_LWIN,
        "enter" | "return" => VK_RETURN,
        "tab" => VK_TAB,
        "esc" | "escape" => VK_ESCAPE,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" | "del" => VK_DELETE,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" => VK_PRIOR,
        "pagedown" => VK_NEXT,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "-" => VK_OEM_MINUS,
        "=" => VK_OEM_PLUS,
        "," => VK_OEM_COMMA,
        "." => VK_OEM_PERIOD,
        "/" => VK_OEM_2,
        _ => return Err(format!("unknown key {name}")),
    })
}

pub fn combo(text: &str) -> Result<(), String> {
    let codes = parse(text)?;
    let extended = |vk: VIRTUAL_KEY| {
        let arrows = [VK_DELETE, VK_HOME, VK_END, VK_PRIOR, VK_NEXT, VK_UP, VK_DOWN, VK_LEFT, VK_RIGHT, VK_LWIN];
        if arrows.contains(&vk) { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) }
    };
    let down = codes.iter().map(|vk| key(*vk, 0, extended(*vk)));
    let up = codes.iter().rev().map(|vk| key(*vk, 0, extended(*vk) | KEYEVENTF_KEYUP));
    send(&down.chain(up).collect::<Vec<_>>());
    Ok(())
}

// ---------- apps ----------

pub fn shell_open(what: &str) -> Result<(), String> {
    let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(what), None, None, SW_SHOWNORMAL) };
    if result.0 as isize > 32 { Ok(()) } else { Err(format!("The computer couldn’t open {what}")) }
}

/// Every app in the Start menu, as (name, id).
pub fn installed_apps() -> Result<Vec<(String, String)>, String> { apps_folder().map_err(|e| e.to_string()) }

pub fn launch(id: &str) -> Result<(), String> { shell_open(&format!("shell:AppsFolder\\{id}")) }

fn apps_folder() -> windows::core::Result<Vec<(String, String)>> {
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

/// A window by itself, even when others cover it: its pixels as BGRA rows from the top, and its size.
pub fn grab_window(window: isize) -> Option<(Vec<u8>, i32, i32)> {
    let r = window_rect(window);
    let (w, h) = (r[2] - r[0], r[3] - r[1]);
    if w < 8 || h < 8 || unsafe { IsIconic(hwnd(window)) }.as_bool() { return None }
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(memory, bitmap.into());
        // 2 also gets what apps draw with the graphics card.
        let printed = PrintWindow(hwnd(window), memory, PRINT_WINDOW_FLAGS(2)).as_bool();
        SelectObject(memory, old);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() },
            ..Default::default()
        };
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        let rows = GetDIBits(memory, bitmap, 0, h as u32, Some(pixels.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        // Some apps answer with nothing but black.
        (printed && rows == h && pixels.chunks_exact(4).any(|p| p[..3] != [0, 0, 0])).then_some((pixels, w, h))
    }
}

/// The middle of the main screen, where the notch is.
pub fn middle() -> i32 { unsafe { GetSystemMetrics(SM_CXSCREEN) / 2 } }

// ---------- Moonwalk's own window ----------

/// The picture behind the glass. Leaves Moonwalk out of it for an instant. The rest of the time it
/// shows up in screenshots and recordings like any other app.
pub fn grab_behind(raw: isize, r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> {
    let own = [raw, BOX.load(std::sync::atomic::Ordering::Relaxed)].into_iter().filter(|w| exists(*w)).map(hwnd).collect::<Vec<_>>();
    unsafe {
        for window in &own { let _ = SetWindowDisplayAffinity(*window, WDA_EXCLUDEFROMCAPTURE); }
        let _ = DwmFlush();
        let _ = DwmFlush();
        let result = grab(r, width, height);
        for window in &own { let _ = SetWindowDisplayAffinity(*window, WDA_NONE); }
        result
    }
}

pub fn raw(window: &WebviewWindow) -> isize { window.hwnd().map(|h| h.0 as isize).unwrap_or(0) }

/// Moves and resizes in one go, so it never shows up halfway.
pub fn place(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) -> Result<(), Box<dyn std::error::Error>> {
    unsafe { SetWindowPos(HWND(window.hwnd()?.0), None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE)? };
    Ok(())
}

/// Windows needs no setting up.
pub fn prepare() {}
pub fn ready(_: &WebviewWindow) {}
/// The box with its words. It never takes the keyboard from the app you are in, and it isn't in the pictures the model gets.
pub fn float(window: &WebviewWindow) { BOX.store(raw(window), std::sync::atomic::Ordering::Relaxed) }
static BOX: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
pub fn cut(_: &WebviewWindow, _: &[[f64; 4]], _: bool) {}
/// Whether Moonwalk may see and use other apps. Windows lets every app.
pub fn allowed() -> Result<(), String> { Ok(()) }

pub fn portuguese() -> bool { is_portuguese(unsafe { GetUserDefaultUILanguage() }) }

/// The low ten bits are the language, and the rest say which country's.
fn is_portuguese(id: u16) -> bool { id & 0x3ff == 0x16 }

pub mod autostart {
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
        if result == ERROR_SUCCESS { Ok(()) } else { Err("The computer didn’t allow that.".into()) }
    }
}

/// Encrypts with the user's Windows account.
pub mod vault {
    use windows::Win32::{Foundation::*, Security::Cryptography::*};

    fn run(data: &[u8], seal: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        unsafe {
            if seal {
                CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            } else {
                CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            }
            let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            LocalFree(Some(HLOCAL(output.pbData as *mut _)));
            Some(out)
        }
    }
    pub fn seal(data: &[u8]) -> Option<Vec<u8>> { run(data, true) }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> { run(data, false) }
}

// ---------- Moonwalk's cursor ----------

unsafe fn show(window: HWND, size: i32, look: Look) {
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: size, biHeight: -size, biPlanes: 1, biBitCount: 32, ..Default::default() },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        if let Ok(bitmap) = CreateDIBSection(Some(memory), &info, DIB_RGB_COLORS, &mut bits, None, 0) {
            let pixels = paint(size, size as f32 / crate::cursor::SIZE as f32, look);
            std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits as *mut u8, pixels.len());
            let old = SelectObject(memory, bitmap.into());
            let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8, ..Default::default() };
            let _ = UpdateLayeredWindow(window, None, None, Some(&SIZE { cx: size, cy: size }), Some(memory), Some(&POINT::default()), COLORREF(0), Some(&blend), ULW_ALPHA);
            SelectObject(memory, old);
            let _ = DeleteObject(bitmap.into());
        }
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
    }
}

const WORK: u32 = WM_APP + 1;
const TAP: u32 = WM_APP + 2;

thread_local!(static MOTION: RefCell<Motion> = RefCell::default());

unsafe extern "system" fn handle(window: HWND, message: u32, a: WPARAM, b: LPARAM) -> LRESULT {
    unsafe {
        match message {
            WORK | TAP => {
                MOTION.with_borrow_mut(|m| m.work(message == TAP));
                SetTimer(Some(window), 1, 12, None);
            }
            WM_TIMER => {
                if IsWindowVisible(window).as_bool() {
                    let mut place = RECT::default();
                    let _ = GetWindowRect(window, &mut place);
                    show(window, place.right - place.left, MOTION.with_borrow_mut(Motion::step));
                } else {
                    let _ = KillTimer(Some(window), 1);
                    MOTION.take();
                }
            }
            _ => return DefWindowProcW(window, message, a, b),
        }
        LRESULT(0)
    }
}

/// A click-through window with a picture in it. It lives on its own thread, so growing a point never slows the work down.
pub struct Overlay { window: Arc<AtomicIsize>, size: i32 }

impl Overlay {
    pub fn new() -> Self {
        let size = (crate::cursor::SIZE * unsafe { GetDpiForSystem() } as i32 / 96).max(crate::cursor::SIZE);
        let window = Arc::new(AtomicIsize::new(0));
        let slot = window.clone();
        thread::spawn(move || unsafe {
            let instance: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
            let class = WNDCLASSW { lpfnWndProc: Some(handle), hInstance: instance, lpszClassName: w!("MoonwalkCursor"), ..Default::default() };
            RegisterClassW(&class);
            let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            let Ok(made) = CreateWindowExW(style, w!("MoonwalkCursor"), w!(""), WS_POPUP, 0, 0, size, size, None, None, Some(instance), None) else { return };
            show(made, size, Look::default());
            slot.store(made.0 as isize, Ordering::Release);
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).as_bool() {
                DispatchMessageW(&message);
            }
        });
        Self { window, size }
    }

    fn handle(&self) -> Option<HWND> {
        let raw = self.window.load(Ordering::Acquire);
        (raw != 0).then_some(HWND(raw as *mut _))
    }

    pub fn place(&self, x: i32, y: i32) {
        let Some(window) = self.handle() else { return };
        let half = self.size / 2;
        let _ = unsafe { SetWindowPos(window, Some(HWND_TOPMOST), x - half, y - half, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS) };
    }

    pub fn work(&self, tap: bool) {
        if let Some(window) = self.handle() {
            let _ = unsafe { PostMessageW(Some(window), if tap { TAP } else { WORK }, WPARAM(0), LPARAM(0)) };
        }
    }

    pub fn hide(&self) {
        if let Some(window) = self.handle() {
            let _ = unsafe { ShowWindowAsync(window, SW_HIDE) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_combinations() {
        assert_eq!(parse("Ctrl+Shift+S").unwrap(), [VK_CONTROL, VK_SHIFT, VK_S]);
        assert_eq!(parse("f12").unwrap(), [VK_F12]);
        assert_eq!(parse("f").unwrap(), [VK_F]);
        assert!(parse("ctrl+banana").is_err());
        assert!(parse("").is_err());
    }

    #[test]
    fn knows_portuguese() {
        assert!(is_portuguese(0x0416) && is_portuguese(0x0816)); // Brazil, Portugal
        assert!(!is_portuguese(0x0409) && !is_portuguese(0x0c0a)); // the United States, Spain
    }

    #[test]
    fn seals_the_session() {
        let sealed = vault::seal(b"secret-token").unwrap();
        assert!(!sealed.windows(12).any(|w| w == b"secret-token"));
        assert_eq!(vault::open(&sealed).unwrap(), b"secret-token");
        assert!(vault::open(b"rubbish").is_none());
    }
}
