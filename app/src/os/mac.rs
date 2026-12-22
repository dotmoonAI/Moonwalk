//! macOS: the accessibility tree, Quartz events and window pictures.
//!
//! Everywhere outside this file a place on the screen is in real pixels, the way Tauri says it. Apple counts
//! in points, so the numbers change on the way in and out.

use crate::{
    cursor::{paint, Motion, SIZE},
    desktop::{inside, tidy, Element, Snapshot, MAX_ELEMENTS},
};
use objc2::{rc::Retained, AnyThread, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationPolicy, NSBackingStoreType, NSColor, NSImage, NSImageScaling, NSImageView, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_application_services::{AXCopyMultipleAttributeOptions, AXError, AXIsProcessTrustedWithOptions, AXUIElement, AXValue, AXValueType};
use objc2_core_foundation::{CFArray, CFBoolean, CFDictionary, CFLocale, CFNumber, CFRetained, CFString, CFType, CGPoint, CGRect, CGSize, ConcreteType};
use objc2_core_graphics::*;
use objc2_foundation::{NSFileManager, NSPoint, NSRect, NSSize, NSString};
use std::{
    collections::HashMap,
    ffi::c_void,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    ptr::{null, NonNull},
    sync::{atomic::{AtomicIsize, Ordering}, mpsc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;

pub type Node = CFRetained<AXUIElement>;
pub const SELECT_ALL: &str = "cmd+a";
/// What the brain should know about this computer.
pub const ABOUT: &str = "a Mac, not Windows. Shortcuts use cmd where Windows uses ctrl, such as cmd+s, cmd+t and cmd+tab";

// ---------- pixels and points ----------

/// How many pixels a point is on the main screen.
fn scale() -> f64 {
    static KNOWN: Mutex<Option<(Instant, f64)>> = Mutex::new(None);
    let mut known = KNOWN.lock().unwrap();
    if let Some((when, scale)) = *known { if when.elapsed() < Duration::from_secs(2) { return scale } }
    let mode = CGDisplayCopyDisplayMode(CGMainDisplayID());
    let (wide, points) = (CGDisplayMode::pixel_width(mode.as_deref()), CGDisplayMode::width(mode.as_deref()));
    let scale = if points > 0 { (wide as f64 / points as f64).max(1.0) } else { 1.0 };
    *known = Some((Instant::now(), scale));
    scale
}

fn to_pixels(r: CGRect) -> [i32; 4] {
    let s = scale();
    [r.origin.x, r.origin.y, r.origin.x + r.size.width, r.origin.y + r.size.height].map(|v| (v * s).round() as i32)
}

fn to_points(r: [i32; 4]) -> CGRect {
    let [a, b, c, d] = r.map(|v| v as f64 / scale());
    CGRect::new(CGPoint::new(a, b), CGSize::new(c - a, d - b))
}

fn point(x: i32, y: i32) -> CGPoint { CGPoint::new(x as f64 / scale(), y as f64 / scale()) }

// ---------- windows ----------

/// An ordinary window on the screen. The first one in a list is in front.
struct Seen { id: isize, pid: i32, title: String, app: String, rect: [i32; 4] }

fn seen(which: CGWindowListOption, window: u32) -> Vec<Seen> {
    let Some(all) = CGWindowListCopyWindowInfo(which, window) else { return vec![] };
    let all: CFRetained<CFArray<CFDictionary<CFString, CFType>>> = unsafe { CFRetained::cast_unchecked(all) };
    all.iter().filter_map(|w| {
        let number = |key: &CFString| w.get(key).and_then(|v| v.downcast::<CFNumber>().ok()).and_then(|n| n.as_f64());
        let words = |key: &CFString| w.get(key).and_then(|v| v.downcast::<CFString>().ok()).map(|s| s.to_string()).unwrap_or_default();
        let (id, pid) = unsafe { (number(kCGWindowNumber)? as isize, number(kCGWindowOwnerPID)? as i32) };
        if unsafe { number(kCGWindowLayer) } != Some(0.0) || unsafe { number(kCGWindowAlpha) } == Some(0.0) || pid == std::process::id() as i32 { return None }
        let bounds = unsafe { w.get(kCGWindowBounds)?.downcast::<CFDictionary>().ok()? };
        let mut rect = CGRect::default();
        if !unsafe { CGRectMakeWithDictionaryRepresentation(Some(&bounds), &mut rect) } || rect.size.width < 40.0 || rect.size.height < 40.0 { return None }
        Some(Seen { id, pid, title: tidy(&unsafe { words(kCGWindowName) }, 200), app: unsafe { words(kCGWindowOwnerName) }, rect: to_pixels(rect) })
    }).collect()
}

fn on_screen() -> Vec<Seen> { seen(CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements, 0) }

fn one(window: isize) -> Option<Seen> {
    if window == 0 { return None }
    seen(CGWindowListOption::OptionIncludingWindow, window as u32).into_iter().find(|w| w.id == window)
}

/// The window in front. Moonwalk's own floats above all of these.
pub fn front() -> isize { on_screen().first().map_or(0, |w| w.id) }

pub fn exists(window: isize) -> bool { one(window).is_some() }

/// What there is to look at when no window is open.
pub fn nothing() -> isize { 0 }

/// Menus belong to their app here, and are read with it.
pub fn popups(_: isize) -> Vec<isize> { vec![] }

pub fn windows() -> Vec<(isize, String)> {
    let mut names: HashMap<i32, HashMap<isize, String>> = HashMap::new();
    on_screen().into_iter().take(20).map(|w| {
        // Without leave to record the screen, only the app itself says what its windows are called.
        let title = if w.title.is_empty() { names.entry(w.pid).or_insert_with(|| titles(w.pid)).remove(&w.id).unwrap_or_default() } else { w.title };
        (w.id, if title.is_empty() { w.app } else { title })
    }).filter(|(_, t)| !t.is_empty()).collect()
}

pub fn bring_forward(window: isize) {
    let Some(w) = one(window) else { return };
    if front() == window && frontmost(w.pid) { return }
    let app = app(w.pid);
    if let Some(it) = element(w.pid, window) {
        set(&it, "AXMain", CFBoolean::new(true));
        unsafe { it.perform_action(&CFString::from_static_str("AXRaise")) };
    }
    set(&app, "AXFrontmost", CFBoolean::new(true));
    for _ in 0..40 {
        if front() == window && frontmost(w.pid) { break }
        thread::sleep(Duration::from_millis(10));
    }
}

fn frontmost(pid: i32) -> bool { flag(get(&app(pid), "AXFrontmost")) == Some(true) }

pub fn window_rect(window: isize) -> [i32; 4] { one(window).map(|w| w.rect).unwrap_or_default() }

pub fn window_title(window: isize) -> String {
    let Some(w) = one(window) else { return String::new() };
    if !w.title.is_empty() { return w.title }
    titles(w.pid).remove(&window).filter(|t| !t.is_empty()).unwrap_or(w.app)
}

pub fn process_name(window: isize) -> String { one(window).map(|w| w.app.to_lowercase()).unwrap_or_default() }

// ---------- eyes ----------

extern "C-unwind" {
    /// Which window on the screen an element is. Every window tool on the Mac leans on this one.
    fn _AXUIElementGetWindow(element: &AXUIElement, id: *mut u32) -> AXError;
}

/// A frozen app must not freeze Moonwalk.
const PATIENCE: f32 = 1.0;

fn app(pid: i32) -> Node {
    let app = unsafe { AXUIElement::new_application(pid) };
    unsafe { app.set_messaging_timeout(PATIENCE) };
    app
}

fn get(from: &AXUIElement, name: &'static str) -> Option<CFRetained<CFType>> {
    let mut out: *const CFType = null();
    let failed = unsafe { from.copy_attribute_value(&CFString::from_static_str(name), NonNull::from(&mut out)) };
    if failed != AXError::Success { return None }
    NonNull::new(out.cast_mut()).map(|p| unsafe { CFRetained::from_raw(p) })
}

fn set(on: &AXUIElement, name: &'static str, value: &CFType) -> bool {
    unsafe { on.set_attribute_value(&CFString::from_static_str(name), value) == AXError::Success }
}

fn is<T: ConcreteType>(value: Option<CFRetained<CFType>>) -> Option<CFRetained<T>> { value?.downcast::<T>().ok() }
fn flag(value: Option<CFRetained<CFType>>) -> Option<bool> { is::<CFBoolean>(value).map(|b| b.as_bool()) }
fn words(value: Option<CFRetained<CFType>>) -> String { is::<CFString>(value).map(|s| s.to_string()).unwrap_or_default() }

fn elements(value: Option<CFRetained<CFType>>) -> Vec<Node> {
    let Some(all) = is::<CFArray>(value) else { return vec![] };
    let all: CFRetained<CFArray<CFType>> = unsafe { CFRetained::cast_unchecked(all) };
    all.iter().filter_map(|v| v.downcast::<AXUIElement>().ok()).collect()
}

fn number_of(window: &AXUIElement) -> isize {
    let mut id = 0;
    if unsafe { _AXUIElementGetWindow(window, &mut id) } == AXError::Success { id as isize } else { 0 }
}

fn titles(pid: i32) -> HashMap<isize, String> {
    elements(get(&app(pid), "AXWindows")).iter().map(|w| (number_of(w), tidy(&words(get(w, "AXTitle")), 200))).collect()
}

fn element(pid: i32, window: isize) -> Option<Node> {
    let app = app(pid);
    elements(get(&app, "AXWindows")).into_iter().find(|w| number_of(w) == window)
        .or_else(|| ["AXFocusedWindow", "AXMainWindow"].iter().filter_map(|n| is::<AXUIElement>(get(&app, n))).find(|w| number_of(w) == window))
}

/// Everything asked about each element, in one question.
const ASK: [&str; 14] = [
    "AXRole", "AXSubrole", "AXTitle", "AXDescription", "AXValue", "AXPlaceholderValue", "AXPosition", "AXSize", "AXEnabled", "AXFocused", "AXSelected", "AXExpanded", "AXChildren", "AXTitleUIElement",
];

struct Thing { about: Vec<Option<CFRetained<CFType>>> }

impl Thing {
    fn of(node: &AXUIElement, ask: &CFArray) -> Option<Self> {
        let mut out: *const CFArray = null();
        let failed = unsafe { node.copy_multiple_attribute_values(ask, AXCopyMultipleAttributeOptions(0), NonNull::from(&mut out)) };
        if failed != AXError::Success { return None }
        let all: CFRetained<CFArray<CFType>> = unsafe { CFRetained::cast_unchecked(CFRetained::from_raw(NonNull::new(out.cast_mut())?)) };
        Some(Self { about: all.iter().map(Some).collect() })
    }

    fn take(&mut self, name: &str) -> Option<CFRetained<CFType>> {
        self.about.get_mut(ASK.iter().position(|a| *a == name)?)?.take()
    }

    fn rect(&mut self) -> Option<[i32; 4]> {
        let (mut at, mut size) = (CGPoint::default(), CGSize::default());
        let (place, room) = (is::<AXValue>(self.take("AXPosition"))?, is::<AXValue>(self.take("AXSize"))?);
        let good = unsafe {
            place.value(AXValueType::CGPoint, NonNull::from(&mut at).cast::<c_void>()) && room.value(AXValueType::CGSize, NonNull::from(&mut size).cast::<c_void>())
        };
        good.then(|| to_pixels(CGRect::new(at, size)))
    }
}

fn role(kind: &str, sub: &str) -> Option<(&'static str, bool)> {
    Some(match (kind, sub) {
        (_, "AXSwitch" | "AXToggle") => ("checkbox", true),
        (_, "AXTabButton") => ("tab", true),
        (_, "AXOutlineRow") => ("treeitem", true),
        ("AXButton" | "AXMenuButton" | "AXDisclosureTriangle" | "AXColorWell", _) => ("button", true),
        ("AXTextField" | "AXTextArea" | "AXSearchField", _) => ("edit", true),
        ("AXWebArea", _) => ("document", true),
        ("AXLink", _) => ("link", true),
        ("AXCheckBox", _) => ("checkbox", true),
        ("AXRadioButton", _) => ("radio", true),
        ("AXComboBox" | "AXPopUpButton", _) => ("combo", true),
        ("AXMenuItem" | "AXMenuBarItem", _) => ("menuitem", true),
        ("AXRow", _) => ("row", true),
        ("AXSlider", _) => ("slider", true),
        ("AXIncrementor" | "AXStepper", _) => ("spinner", true),
        ("AXStaticText" | "AXHeading", _) => ("text", false),
        ("AXImage", _) => ("image", false),
        _ => return None,
    })
}

pub struct Eyes { woken: Vec<i32> }

impl Eyes {
    pub fn new() -> Result<Self, String> { Ok(Self { woken: vec![] }) }

    /// Reads a window, its app's menus, and any menu that is open.
    pub fn read(&mut self, window: isize, snap: &mut Snapshot, nodes: &mut Vec<Node>) {
        let Some(w) = one(window) else { return };
        let app = app(w.pid);
        if !self.woken.contains(&w.pid) {
            // Browsers, and apps made like them, only describe themselves when asked.
            self.woken.push(w.pid);
            let on = CFBoolean::new(true);
            if !set(&app, "AXManualAccessibility", on) && ["Chrome", "Chromium", "Edge", "Brave", "Arc", "Opera", "Vivaldi"].iter().any(|n| w.app.contains(n)) {
                set(&app, "AXEnhancedUserInterface", on);
            }
        }
        let names: Vec<_> = ASK.iter().map(|n| CFString::from_static_str(n)).collect();
        let ask = CFArray::from_retained_objects(&names);
        let mut walk = Walk { ask: ask.as_opaque(), started: Instant::now(), asked: 0, parent: None, snap, nodes };
        if let Some(it) = element(w.pid, window) { walk.step(&it, w.rect, 0) }
        if frontmost(w.pid) {
            if let Some(bar) = is::<AXUIElement>(get(&app, "AXMenuBar")) {
                walk.parent = None;
                walk.step(&bar, screen_rect(), 0);
            }
        }
    }

    /// Fills a box in one go, if the box allows it.
    pub fn fill(&self, item: &Node, said: &str) -> bool {
        let value = CFString::from_str(said);
        // A page's own code only notices real typing.
        if in_a_page(item) || !set(item, "AXValue", &value) || words(get(item, "AXValue")) != said { return false }
        set(item, "AXFocused", CFBoolean::new(true));
        true
    }

    pub fn focus(&self, item: &Node) -> bool { set(item, "AXFocused", CFBoolean::new(true)) && flag(get(item, "AXFocused")) == Some(true) }

    pub fn focus_is_password(&mut self) -> bool {
        let all = unsafe { AXUIElement::new_system_wide() };
        unsafe { all.set_messaging_timeout(PATIENCE) };
        is::<AXUIElement>(get(&all, "AXFocusedUIElement")).is_some_and(|e| words(get(&e, "AXSubrole")) == "AXSecureTextField")
    }

    /// Uses the control itself, so the user's mouse stays where it is.
    pub fn activate(&self, item: &Node) -> bool {
        let kind = words(get(item, "AXRole"));
        if matches!(kind.as_str(), "AXRow" | "AXTextField" | "AXTextArea" | "AXSearchField" | "AXWebArea" | "AXSlider") { return false }
        // A menu holds this call for as long as it is open. It still opened.
        let menu = matches!(kind.as_str(), "AXMenuBarItem" | "AXPopUpButton" | "AXMenuButton" | "AXComboBox");
        if menu { unsafe { item.set_messaging_timeout(0.3) }; }
        let did = unsafe { item.perform_action(&CFString::from_static_str("AXPress")) };
        did == AXError::Success || did == AXError::CannotComplete && menu
    }
}

fn in_a_page(item: &Node) -> bool {
    let mut at = item.clone();
    for _ in 0..40 {
        let Some(up) = is::<AXUIElement>(get(&at, "AXParent")) else { return false };
        match words(get(&up, "AXRole")).as_str() { "AXWebArea" => return true, "AXWindow" | "AXApplication" => return false, _ => at = up }
    }
    false
}

/// One look at a window, from the top down.
struct Walk<'a> { ask: &'a CFArray, started: Instant, asked: usize, parent: Option<Element>, snap: &'a mut Snapshot, nodes: &'a mut Vec<Node> }

impl Walk<'_> {
    fn step(&mut self, node: &Node, bounds: [i32; 4], deep: usize) {
        if deep > 60 || self.asked > 4000 || self.snap.elements.len() >= MAX_ELEMENTS || self.started.elapsed() > Duration::from_millis(1500) { return }
        self.asked += 1;
        let Some(mut it) = Thing::of(node, self.ask) else { return };
        let (kind, sub) = (words(it.take("AXRole")), words(it.take("AXSubrole")));
        let selected = flag(it.take("AXSelected")) == Some(true);
        let place = it.rect();
        // Outside of what shows there is nothing to see, and nothing inside it either.
        let rect = place.map(|r| [r[0].max(bounds[0]), r[1].max(bounds[1]), r[2].min(bounds[2]), r[3].min(bounds[3])]);
        let empty = rect.is_none_or(|r| r[2] - r[0] < 3 || r[3] - r[1] < 3);
        let menu = matches!(kind.as_str(), "AXMenu" | "AXMenuItem" | "AXMenuBarItem");
        if empty && !menu && place.is_some_and(|r| r[2] > r[0] && r[3] > r[1]) { return }
        if let (Some((role, useful)), Some(rect), false) = (role(&kind, &sub), rect, empty) {
            if let Some(element) = describe(&mut it, role, useful, &sub, selected, rect) { self.keep(element, node) }
        }
        // A closed menu lists everything it would show.
        if kind == "AXMenuBarItem" && !selected { return }
        let inside = if kind == "AXScrollArea" { rect.unwrap_or(bounds) } else if menu { screen_rect() } else { bounds };
        for child in elements(it.take("AXChildren")) { self.step(&child, inside, deep + 1) }
    }

    fn keep(&mut self, element: Element, node: &Node) {
        let quiet = matches!(element.role, "text" | "image");
        // A label inside a button it names adds nothing.
        if quiet && self.parent.as_ref().is_some_and(|p| inside(element.rect, p.rect) && p.name.contains(&element.name)) { return }
        // A row says what is written in it.
        if let Some(row) = self.snap.elements.last_mut().filter(|r| quiet && matches!(r.role, "row" | "treeitem") && r.name.is_empty() && inside(element.rect, r.rect)) {
            row.name = element.name;
            self.parent = Some(row.clone());
            return;
        }
        if !quiet { self.parent = Some(element.clone()) }
        self.snap.elements.push(element);
        self.nodes.push(node.clone());
    }
}

fn describe(it: &mut Thing, role: &'static str, useful: bool, sub: &str, selected: bool, rect: [i32; 4]) -> Option<Element> {
    let password = sub == "AXSecureTextField";
    let raw = if password { None } else { it.take("AXValue") };
    let number = raw.clone().and_then(|v| v.downcast_ref::<CFNumber>().and_then(|n| n.as_f64()).or(v.downcast_ref::<CFBoolean>().map(|b| f64::from(b.as_bool()))));
    let mut value = tidy(&words(raw), 200);
    let mut name = [tidy(&words(it.take("AXTitle")), 90), tidy(&words(it.take("AXDescription")), 90)].into_iter().find(|n| !n.is_empty()).unwrap_or_default();
    if role == "text" && !value.is_empty() { name = tidy(&std::mem::take(&mut value), 90) }
    if name.is_empty() && useful {
        name = is::<AXUIElement>(it.take("AXTitleUIElement")).map(|l| tidy(&[words(get(&l, "AXValue")), words(get(&l, "AXTitle"))].concat(), 90)).unwrap_or_default();
    }
    if name.is_empty() { name = tidy(&words(it.take("AXPlaceholderValue")), 90) }
    if !useful && name.is_empty() { return None }
    let mut state = Vec::new();
    if flag(it.take("AXFocused")) == Some(true) { state.push("focused") }
    if matches!(role, "checkbox" | "radio") && number == Some(1.0) { state.push("on") }
    if selected { state.push("selected") }
    if flag(it.take("AXExpanded")) == Some(true) { state.push("open") }
    if role == "slider" { if let Some(n) = number { value = format!("{n:.2}") } }
    let enabled = flag(it.take("AXEnabled")) != Some(false);
    if !enabled { state.push("disabled") }
    Some(Element { role, value: if value == name { String::new() } else { value }, name, state: state.join(" "), password, enabled, rect })
}

// ---------- mouse ----------

fn source() -> Option<CFRetained<CGEventSource>> {
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState);
    // Otherwise the real mouse stops for a moment after each of these.
    CGEventSource::set_local_events_suppression_interval(source.as_deref(), 0.0);
    source
}

fn post(event: Option<CFRetained<CGEvent>>) { CGEvent::post(CGEventTapLocation::HIDEventTap, event.as_deref()) }

pub fn mouse() -> (i32, i32) {
    let p = CGEvent::location(CGEvent::new(None).as_deref());
    ((p.x * scale()).round() as i32, (p.y * scale()).round() as i32)
}

pub fn move_mouse(x: i32, y: i32) {
    post(CGEvent::new_mouse_event(source().as_deref(), CGEventType::MouseMoved, point(x, y), CGMouseButton::Left));
}

pub fn click(p: (i32, i32), right: bool, times: usize) {
    let (down, up, button) = if right { (CGEventType::RightMouseDown, CGEventType::RightMouseUp, CGMouseButton::Right) } else { (CGEventType::LeftMouseDown, CGEventType::LeftMouseUp, CGMouseButton::Left) };
    for n in 1..=times {
        for kind in [down, up] {
            let event = CGEvent::new_mouse_event(source().as_deref(), kind, point(p.0, p.1), button);
            CGEvent::set_integer_value_field(event.as_deref(), CGEventField::MouseEventClickState, n as i64);
            post(event);
            thread::sleep(Duration::from_millis(8));
        }
    }
}

/// The left button, down or up again.
pub fn hold(p: (i32, i32), down: bool) {
    let event = CGEvent::new_mouse_event(source().as_deref(), if down { CGEventType::LeftMouseDown } else { CGEventType::LeftMouseUp }, point(p.0, p.1), CGMouseButton::Left);
    CGEvent::set_integer_value_field(event.as_deref(), CGEventField::MouseEventClickState, 1);
    post(event);
}
/// Moves while it is held.
pub fn pull(to: (i32, i32)) {
    post(CGEvent::new_mouse_event(source().as_deref(), CGEventType::LeftMouseDragged, point(to.0, to.1), CGMouseButton::Left));
}

pub fn wheel(notches: i32) {
    post(CGEvent::new_scroll_wheel_event2(source().as_deref(), CGScrollEventUnit::Line, 1, notches * 3, 0, 0));
}

// ---------- keyboard ----------

fn strike(key: u16, flags: CGEventFlags, letters: &[u16]) {
    for down in [true, false] {
        let event = CGEvent::new_keyboard_event(source().as_deref(), key, down);
        CGEvent::set_flags(event.as_deref(), flags);
        if !letters.is_empty() { unsafe { CGEvent::keyboard_set_unicode_string(event.as_deref(), letters.len() as _, letters.as_ptr()) } }
        post(event);
    }
}

pub fn write(text: &str) {
    for line in text.replace('\r', "").split_inclusive('\n') {
        // Each event holds up to 20 letters, and an emoji must not be cut in half.
        let mut part: Vec<u16> = Vec::new();
        for c in line.trim_end_matches('\n').chars() {
            if part.len() + c.len_utf16() > 18 { strike(0, CGEventFlags(0), &part); part.clear(); thread::sleep(Duration::from_millis(4)); }
            part.extend(c.encode_utf16(&mut [0; 2]).iter());
        }
        if !part.is_empty() { strike(0, CGEventFlags(0), &part) }
        if line.ends_with('\n') { strike(36, CGEventFlags(0), &[]) }
        thread::sleep(Duration::from_millis(4));
    }
}

/// The modifiers together, and then the key.
fn parse(combo: &str) -> Result<(CGEventFlags, Option<u16>), String> {
    let (mut flags, mut key) = (CGEventFlags(0), None);
    for part in combo.split('+') {
        let name = part.trim().to_lowercase();
        match name.as_str() {
            "cmd" | "command" | "win" | "super" | "meta" => flags |= CGEventFlags::MaskCommand,
            "ctrl" | "control" => flags |= CGEventFlags::MaskControl,
            "alt" | "option" | "opt" => flags |= CGEventFlags::MaskAlternate,
            "shift" => flags |= CGEventFlags::MaskShift,
            "fn" => flags |= CGEventFlags::MaskSecondaryFn,
            _ => key = Some(code(&name)?),
        }
    }
    Ok((flags, key))
}

/// Where a key is on the keyboard.
fn code(name: &str) -> Result<u16, String> {
    const LETTERS: [u16; 26] = [0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6];
    const DIGITS: [u16; 10] = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25];
    const F: [u16; 12] = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111];
    if let [b] = name.as_bytes() {
        if b.is_ascii_lowercase() { return Ok(LETTERS[(b - b'a') as usize]) }
        if b.is_ascii_digit() { return Ok(DIGITS[(b - b'0') as usize]) }
    }
    if let Some(n) = name.strip_prefix('f').and_then(|n| n.parse::<usize>().ok()).filter(|n| (1..=12).contains(n)) { return Ok(F[n - 1]) }
    Ok(match name {
        "enter" | "return" => 36,
        "tab" => 48,
        "space" => 49,
        "backspace" => 51,
        "esc" | "escape" => 53,
        "delete" | "del" => 117,
        "home" => 115,
        "end" => 119,
        "pageup" => 116,
        "pagedown" => 121,
        "left" => 123,
        "right" => 124,
        "down" => 125,
        "up" => 126,
        "-" => 27,
        "=" => 24,
        "," => 43,
        "." => 47,
        "/" => 44,
        "[" => 33,
        "]" => 30,
        ";" => 41,
        "`" => 50,
        _ => return Err(format!("unknown key {name}")),
    })
}

pub fn combo(text: &str) -> Result<(), String> {
    let (flags, key) = parse(text)?;
    strike(key.ok_or("that needs a key too")?, flags, &[]);
    thread::sleep(Duration::from_millis(12));
    Ok(())
}

// ---------- apps ----------

pub fn shell_open(what: &str) -> Result<(), String> {
    let done = Command::new("/usr/bin/open").arg(what).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    if done.is_ok_and(|s| s.success()) { Ok(()) } else { Err(format!("The computer couldn’t open {what}")) }
}

/// Every app, as (name, folder). Under its name in the user's language and its own.
pub fn installed_apps() -> Result<Vec<(String, String)>, String> {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    let mut found = vec![PathBuf::from("/System/Library/CoreServices/Finder.app")];
    for folder in [home.join("Applications"), "/Applications".into(), "/System/Applications".into(), "/System/Cryptexes/App/System/Applications".into()] { list(&folder, 0, &mut found) }
    let files = NSFileManager::defaultManager();
    let mut out = Vec::new();
    for app in found {
        let path = app.to_string_lossy().into_owned();
        let own = app.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        let shown = files.displayNameAtPath(&NSString::from_str(&path)).to_string().trim_end_matches(".app").to_string();
        if shown != own { out.push((shown, path.clone())) }
        out.push((own, path));
    }
    Ok(out)
}

fn list(folder: &Path, deep: usize, out: &mut Vec<PathBuf>) {
    for item in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = item.path();
        if path.extension().is_some_and(|e| e == "app") { out.push(path) }
        else if deep < 2 && path.is_dir() { list(&path, deep + 1, out) }
    }
}

pub fn launch(app: &str) -> Result<(), String> { shell_open(app) }

// ---------- pixels ----------

pub fn screen_rect() -> [i32; 4] {
    let (mut all, mut n) = ([0u32; 16], 0u32);
    unsafe { CGGetActiveDisplayList(16, all.as_mut_ptr(), &mut n) };
    all[..n as usize].iter().map(|d| to_pixels(CGDisplayBounds(*d))).reduce(|a, b| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]).unwrap_or([0, 0, 1280, 720])
}

/// The middle of the main screen, where the notch is.
pub fn middle() -> i32 {
    let main = to_pixels(CGDisplayBounds(CGMainDisplayID()));
    (main[0] + main[2]) / 2
}

/// Copies part of the screen, resized, as BGRA rows from the top.
pub fn grab(r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> { picture(r, width, height, CGWindowListOption::OptionOnScreenOnly, 0) }

/// The picture behind the glass. Asking for leave to record the screen can wait until it is needed.
pub fn grab_behind(raw: isize, r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> {
    if raw == 0 || !CGPreflightScreenCaptureAccess() { return None }
    picture(r, width, height, CGWindowListOption::OptionOnScreenBelowWindow, raw as u32)
}

#[allow(deprecated)] // what replaces it needs macOS 14, and can't leave out everything above one window
fn picture(r: [i32; 4], width: i32, height: i32, which: CGWindowListOption, window: u32) -> Option<Vec<u8>> {
    if width < 1 || height < 1 { return None }
    let image = CGWindowListCreateImage(to_points(r), which, window, CGWindowImageOption::BoundsIgnoreFraming)?;
    let mut out = vec![0u8; (width * height * 4) as usize];
    let colors = CGColorSpace::new_device_rgb()?;
    let how = CGImageAlphaInfo::PremultipliedFirst.0 | CGImageByteOrderInfo::Order32Little.0;
    let page = unsafe { CGBitmapContextCreate(out.as_mut_ptr().cast(), width as usize, height as usize, 8, width as usize * 4, Some(&colors), how) }?;
    CGContext::draw_image(Some(&page), CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(width as f64, height as f64)), Some(&image));
    drop(page);
    Some(out)
}

/// A window by itself, even when others cover it: its pixels as BGRA rows from the top, and its size.
pub fn grab_window(window: isize) -> Option<(Vec<u8>, i32, i32)> {
    if window == 0 || !CGPreflightScreenCaptureAccess() { return None }
    let r = window_rect(window);
    let (w, h) = (r[2] - r[0], r[3] - r[1]);
    picture(r, w, h, CGWindowListOption::OptionIncludingWindow, window as u32).map(|p| (p, w, h))
}

// ---------- Moonwalk's own window ----------

static OWN: AtomicIsize = AtomicIsize::new(0);

pub fn raw(_: &WebviewWindow) -> isize { OWN.load(Ordering::Relaxed) }

pub fn place(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) -> Result<(), Box<dyn std::error::Error>> {
    window.set_size(tauri::PhysicalSize::new(w, h))?;
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    Ok(())
}

pub fn prepare() {}

/// It has no place in the Dock, stays on every desktop, and floats above full-screen apps too.
/// The box with its words.
pub fn float(window: &WebviewWindow) { if let Ok(raw) = window.ns_window() { over_all(unsafe { &*raw.cast::<NSWindow>() }) } }
fn over_all(own: &NSWindow) {
    own.setLevel(OVER_ALL - 1);
    own.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::IgnoresCycle);
    own.setAcceptsMouseMovedEvents(true);
}
pub fn ready(window: &WebviewWindow) {
    let (Some(main), Ok(raw)) = (MainThreadMarker::new(), window.ns_window()) else { return };
    NSApplication::sharedApplication(main).setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    let own: &NSWindow = unsafe { &*raw.cast::<NSWindow>() };
    over_all(own);
    OWN.store(own.windowNumber() as isize, Ordering::Relaxed);
    #[cfg(feature = "driven")]
    let _ = window.with_webview(|view| unsafe {
        // The tests bring a pretend microphone.
        let view: &objc2_web_kit::WKWebView = &*view.inner().cast();
        let settings = view.configuration().preferences();
        let _: () = objc2::msg_send![&settings, _setMockCaptureDevicesEnabled: true];
    });
}

pub fn cut(_: &WebviewWindow, _: &[[f64; 4]], _: bool) {}

/// Whether Moonwalk may see and use other apps. The Mac shows its own question the first time.
pub fn allowed() -> Result<(), String> {
    let ask = CFString::from_static_str("AXTrustedCheckOptionPrompt");
    let options = CFDictionary::<CFString, CFBoolean>::from_slices(&[&*ask], &[CFBoolean::new(true)]);
    if !unsafe { AXIsProcessTrustedWithOptions(Some(options.as_opaque())) } {
        return Err("Your Mac has to let me first. Turn me on in System Settings, Privacy & Security, Accessibility.".into());
    }
    // Pictures are only for apps that don't describe themselves, so it works without this one.
    static ASKED: std::sync::Once = std::sync::Once::new();
    ASKED.call_once(|| if !CGPreflightScreenCaptureAccess() { CGRequestScreenCaptureAccess(); });
    Ok(())
}

pub fn portuguese() -> bool {
    CFLocale::preferred_languages().is_some_and(|all| {
        let all: CFRetained<CFArray<CFString>> = unsafe { CFRetained::cast_unchecked(all) };
        all.get(0).is_some_and(|l| l.to_string().to_lowercase().starts_with("pt"))
    })
}

pub mod autostart {
    use std::path::PathBuf;

    fn file() -> Option<PathBuf> { Some(PathBuf::from(std::env::var("HOME").ok()?).join("Library/LaunchAgents/com.dotmoon.moonwalk.plist")) }

    pub fn on() -> bool { file().is_some_and(|f| f.exists()) }

    pub fn set(on: bool) -> Result<(), String> {
        let file = file().ok_or("The computer didn’t allow that.")?;
        let done = if on {
            let me = std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy().replace('&', "&amp;").replace('<', "&lt;");
            std::fs::create_dir_all(file.parent().expect("it has a folder")).and_then(|_| std::fs::write(&file, format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>com.dotmoon.moonwalk</string><key>ProgramArguments</key><array><string>{me}</string></array><key>RunAtLoad</key><true/></dict></plist>\n"
            )))
        } else if file.exists() { std::fs::remove_file(&file) } else { Ok(()) };
        done.map_err(|_| "The computer didn’t allow that.".into())
    }
}

// ---------- Moonwalk's cursor ----------

/// Above menus and everything else.
const OVER_ALL: isize = 1001;

enum Tell { Place(i32, i32), Work(bool), Hide }

/// A click-through window with a picture in it. Its own thread paints, and the main one shows it.
pub struct Overlay(mpsc::Sender<Tell>);

impl Overlay {
    pub fn new() -> Self {
        let (send, hear) = mpsc::channel();
        thread::spawn(move || show(hear));
        Self(send)
    }
    pub fn place(&self, x: i32, y: i32) { let _ = self.0.send(Tell::Place(x, y)); }
    pub fn work(&self, tap: bool) { let _ = self.0.send(Tell::Work(tap)); }
    pub fn hide(&self) { let _ = self.0.send(Tell::Hide); }
}

/// What the main thread draws next. A new one replaces one that wasn't drawn yet.
#[derive(Default)]
struct Next { at: Option<CGPoint>, picture: Vec<u8>, size: usize, waiting: bool }
static NEXT: Mutex<Next> = Mutex::new(Next { at: None, picture: vec![], size: 0, waiting: false });

fn show(hear: mpsc::Receiver<Tell>) {
    let (mut motion, mut at) = (Motion::default(), None);
    loop {
        let first = if at.is_some() { hear.recv_timeout(Duration::from_millis(12)) } else { hear.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected) };
        let mut next = match first {
            Ok(tell) => Some(tell),
            Err(mpsc::RecvTimeoutError::Timeout) => None,
            Err(_) => return,
        };
        while let Some(tell) = next {
            match tell {
                Tell::Work(tap) => motion.work(tap),
                Tell::Place(x, y) => at = Some((x, y)),
                Tell::Hide => { at = None; motion = Motion::default() }
            }
            next = hear.try_recv().ok();
        }
        let dots = scale();
        let size = (SIZE as f64 * dots) as i32;
        let picture = if at.is_some() { paint(size, dots as f32, motion.step()) } else { vec![] };
        let mut next = NEXT.lock().unwrap();
        next.at = at.map(|(x, y)| point(x, y));
        next.picture = picture;
        next.size = size as usize;
        if !std::mem::replace(&mut next.waiting, true) { dispatch2::DispatchQueue::main().exec_async(draw) }
    }
}

fn draw() {
    thread_local!(static WINDOW: std::cell::OnceCell<(Retained<NSWindow>, Retained<NSImageView>)> = const { std::cell::OnceCell::new() });
    let Some(main) = MainThreadMarker::new() else { return };
    let (at, picture, size) = {
        let mut next = NEXT.lock().unwrap();
        next.waiting = false;
        (next.at, std::mem::take(&mut next.picture), next.size)
    };
    WINDOW.with(|made| {
        let (window, view) = made.get_or_init(|| {
            let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(SIZE as f64, SIZE as f64));
            let window = unsafe { NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(main), frame, NSWindowStyleMask::Borderless, NSBackingStoreType::Buffered, false) };
            unsafe { window.setReleasedWhenClosed(false) };
            window.setOpaque(false);
            window.setBackgroundColor(Some(&NSColor::clearColor()));
            window.setHasShadow(false);
            window.setIgnoresMouseEvents(true);
            window.setLevel(OVER_ALL);
            window.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::IgnoresCycle);
            let view = NSImageView::initWithFrame(NSImageView::alloc(main), frame);
            view.setImageScaling(NSImageScaling::ScaleAxesIndependently);
            window.setContentView(Some(&view));
            (window, view)
        });
        let Some(at) = at else { return window.orderOut(None) };
        if let Some(image) = image(picture, size) {
            view.setImage(Some(&NSImage::initWithCGImage_size(NSImage::alloc(), &image, NSSize::new(SIZE as f64, SIZE as f64))));
        }
        // Here the screen starts at the bottom.
        let high = CGDisplayBounds(CGMainDisplayID()).size.height;
        window.setFrameOrigin(NSPoint::new(at.x - SIZE as f64 / 2.0, high - at.y - SIZE as f64 / 2.0));
        if !window.isVisible() { window.orderFrontRegardless() }
    });
}

fn image(mut picture: Vec<u8>, size: usize) -> Option<CFRetained<CGImage>> {
    if picture.is_empty() { return None }
    let colors = CGColorSpace::new_device_rgb()?;
    let how = CGImageAlphaInfo::PremultipliedFirst.0 | CGImageByteOrderInfo::Order32Little.0;
    let page = unsafe { CGBitmapContextCreate(picture.as_mut_ptr().cast(), size, size, 8, size * 4, Some(&colors), how) }?;
    CGBitmapContextCreateImage(Some(&page))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_combinations() {
        assert_eq!(parse("Cmd+Shift+S").unwrap(), (CGEventFlags::MaskCommand | CGEventFlags::MaskShift, Some(1)));
        assert_eq!(parse("f12").unwrap().1, Some(111));
        assert_eq!(parse("z").unwrap().1, Some(6));
        assert!(parse("cmd+banana").is_err());
        assert!(parse("").is_err());
    }

    #[test]
    fn finds_the_apps() {
        let apps = installed_apps().unwrap();
        for name in ["Finder", "Calculator", "Safari"] { assert!(apps.iter().any(|(n, _)| n == name), "{name} is missing from {apps:?}") }
    }
}
