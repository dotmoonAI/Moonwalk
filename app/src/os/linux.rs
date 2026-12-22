//! Linux: the accessibility bus for eyes, X11 for hands. Wayland keeps apps from seeing and using
//! each other, so there Moonwalk can only talk.

use crate::{
    cursor::{paint, Motion, SIZE},
    desktop::{inside, tidy, Element, Snapshot, MAX_ELEMENTS},
};
use futures_util::future::{join, join_all};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{mpsc, OnceLock},
    thread,
    time::{Duration, Instant},
};
use tauri::WebviewWindow;
use x11rb::{
    connection::Connection as _,
    protocol::{
        randr::ConnectionExt as _,
        shape::{ConnectionExt as _, SK, SO},
        xproto::*,
        xtest::ConnectionExt as _,
    },
    rust_connection::RustConnection,
    wrapper::ConnectionExt as _,
    CURRENT_TIME, NONE,
};
use zbus::zvariant::{OwnedObjectPath, OwnedValue};

pub const SELECT_ALL: &str = "ctrl+a";
/// What the brain is told about this computer.
pub const ABOUT: &str = "Linux, not Windows";

// ---------- the X server ----------

struct X {
    conn: RustConnection,
    root: Window,
    screen: usize,
    atoms: HashMap<&'static str, Atom>,
}

const ATOMS: [&str; 15] = [
    "_NET_SUPPORTING_WM_CHECK", "_NET_ACTIVE_WINDOW", "_NET_CLIENT_LIST_STACKING", "_NET_CLIENT_LIST", "_NET_WM_PID", "_NET_WM_NAME", "UTF8_STRING", "_GTK_FRAME_EXTENTS",
    "_NET_WM_WINDOW_TYPE", "_NET_WM_WINDOW_TYPE_DESKTOP", "_NET_WM_WINDOW_TYPE_DOCK", "WM_STATE", "_XROOTPMAP_ID", "_NET_WM_STATE", "_NET_WM_STATE_HIDDEN",
];

fn x() -> Option<&'static X> {
    static X: OnceLock<Option<X>> = OnceLock::new();
    X.get_or_init(|| {
        let (conn, screen) = x11rb::connect(None).ok()?;
        let root = conn.setup().roots[screen].root;
        let atoms = ATOMS.iter().filter_map(|n| Some((*n, conn.intern_atom(false, n.as_bytes()).ok()?.reply().ok()?.atom))).collect();
        Some(X { conn, root, screen, atoms })
    })
    .as_ref()
}

impl X {
    fn numbers(&self, window: Window, name: &str) -> Vec<u32> {
        let Some(atom) = self.atoms.get(name) else { return vec![] };
        let Ok(asked) = self.conn.get_property(false, window, *atom, AtomEnum::ANY, 0, 4096) else { return vec![] };
        asked.reply().ok().and_then(|r| r.value32().map(|v| v.collect())).unwrap_or_default()
    }

    fn text(&self, window: Window, atom: Atom) -> Option<String> {
        let r = self.conn.get_property(false, window, atom, AtomEnum::ANY, 0, 4096).ok()?.reply().ok()?;
        (!r.value.is_empty()).then(|| String::from_utf8_lossy(&r.value).into_owned())
    }

    fn pid(&self, window: Window) -> u32 { self.numbers(window, "_NET_WM_PID").first().copied().unwrap_or(0) }

    /// A window's own place and size, without its shadow.
    fn rect(&self, window: Window) -> Option<[i32; 4]> {
        let size = self.conn.get_geometry(window).ok()?.reply().ok()?;
        let at = self.conn.translate_coordinates(window, self.root, 0, 0).ok()?.reply().ok()?;
        let mut r = [at.dst_x as i32, at.dst_y as i32, at.dst_x as i32 + size.width as i32, at.dst_y as i32 + size.height as i32];
        if let [left, right, top, bottom] = self.numbers(window, "_GTK_FRAME_EXTENTS")[..] {
            r = [r[0] + left as i32, r[1] + top as i32, r[2] - right as i32, r[3] - bottom as i32];
        }
        Some(r)
    }

    fn shows(&self, window: Window) -> bool {
        self.conn.get_window_attributes(window).ok().and_then(|c| c.reply().ok()).is_some_and(|a| a.map_state == MapState::VIEWABLE)
    }

    /// Whether a window manager is there to say which window is in front.
    fn managed(&self) -> bool {
        self.numbers(self.root, "_NET_SUPPORTING_WM_CHECK").first().is_some_and(|w| self.conn.get_window_attributes(*w).ok().and_then(|c| c.reply().ok()).is_some())
    }

    /// The apps' windows, from the bottom to the top. Without a window manager, whatever is on the screen.
    fn clients(&self) -> Vec<Window> {
        for list in ["_NET_CLIENT_LIST_STACKING", "_NET_CLIENT_LIST"] {
            let all = self.numbers(self.root, list);
            if !all.is_empty() { return all }
        }
        let all = self.conn.query_tree(self.root).ok().and_then(|c| c.reply().ok()).map(|t| t.children).unwrap_or_default();
        all.into_iter().filter(|w| self.shows(*w) && !window_title(*w as isize).is_empty()).collect()
    }

    /// Whether it is the desktop or a panel, and not an app.
    fn furniture(&self, window: Window) -> bool {
        let kinds = self.numbers(window, "_NET_WM_WINDOW_TYPE");
        ["_NET_WM_WINDOW_TYPE_DESKTOP", "_NET_WM_WINDOW_TYPE_DOCK"].iter().filter_map(|n| self.atoms.get(n)).any(|a| kinds.contains(a))
    }

    /// Something that blends see-through windows with what is behind them.
    fn blends(&self) -> bool {
        let name = format!("_NET_WM_CM_S{}", self.screen);
        self.conn.intern_atom(false, name.as_bytes()).ok().and_then(|c| c.reply().ok())
            .and_then(|a| self.conn.get_selection_owner(a.atom).ok()?.reply().ok())
            .is_some_and(|o| o.owner != NONE)
    }
}

// ---------- windows ----------

/// The window in front, unless it is Moonwalk's own.
pub fn front() -> isize {
    let Some(x) = x() else { return 0 };
    let mut front = x.numbers(x.root, "_NET_ACTIVE_WINDOW").first().copied().unwrap_or(0);
    // With a window manager this means no app is in front. Whatever has the keyboard then is a helper window of its own.
    if front == 0 && !x.managed() {
        // no window manager: climb from whatever has the keyboard
        front = x.conn.get_input_focus().ok().and_then(|c| c.reply().ok()).map_or(0, |f| f.focus);
        while front > 1 && front != x.root {
            let Some(tree) = x.conn.query_tree(front).ok().and_then(|c| c.reply().ok()) else { return 0 };
            if tree.parent == x.root { break }
            front = tree.parent;
        }
    }
    if front <= 1 || front == x.root || x.pid(front) == std::process::id() || x.furniture(front) { 0 } else { front as isize }
}

pub fn exists(window: isize) -> bool {
    window != 0 && x().is_some_and(|x| x.conn.get_window_attributes(window as Window).ok().and_then(|c| c.reply().ok()).is_some())
}

/// What there is to look at when the window from before is gone: the one on top now.
pub fn nothing() -> isize {
    let Some(x) = x() else { return 0 };
    x.clients().into_iter().rev().find(|w| x.shows(*w) && x.pid(*w) != std::process::id() && !x.furniture(*w)).map_or(0, |w| w as isize)
}

/// Gives the keyboard to a nameless little window, the way a desktop does when no app has it.
#[cfg(test)]
pub fn distract() {
    use x11rb::wrapper::ConnectionExt as _;
    let x = x().unwrap();
    let window = x.conn.generate_id().unwrap();
    x.conn.create_window(0, window, x.root, -10, -10, 1, 1, 0, WindowClass::INPUT_ONLY, 0, &CreateWindowAux::new().override_redirect(1)).unwrap();
    x.conn.map_window(window).unwrap();
    x.conn.sync().unwrap();
    x.conn.set_input_focus(InputFocus::PARENT, window, CURRENT_TIME).unwrap();
    x.conn.change_property32(PropMode::REPLACE, x.root, x.atoms["_NET_ACTIVE_WINDOW"], AtomEnum::WINDOW, &[0]).unwrap();
    x.conn.sync().unwrap();
}

/// Menus are read together with the window they belong to.
pub fn popups(_: isize) -> Vec<isize> { vec![] }

pub fn windows() -> Vec<(isize, String)> {
    let Some(x) = x() else { return vec![] };
    x.clients().into_iter().rev()
        .filter(|w| x.pid(*w) != std::process::id() && !x.furniture(*w))
        .map(|w| (w as isize, window_title(w as isize)))
        .filter(|(_, title)| !title.is_empty())
        .take(20)
        .collect()
}

pub fn bring_forward(window: isize) {
    let Some(x) = x() else { return };
    if window == 0 || front() == window { return }
    let window = window as Window;
    let _ = if x.numbers(x.root, "_NET_CLIENT_LIST").is_empty() {
        let _ = x.conn.configure_window(window, &ConfigureWindowAux::new().stack_mode(StackMode::ABOVE));
        x.conn.set_input_focus(InputFocus::PARENT, window, CURRENT_TIME).map(|_| ())
    } else {
        // 2 says a person's tool is asking, so the window manager doesn't refuse
        let ask = ClientMessageEvent::new(32, window, x.atoms["_NET_ACTIVE_WINDOW"], [2, CURRENT_TIME, 0, 0, 0]);
        x.conn.send_event(false, x.root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, ask).map(|_| ())
    };
    let _ = x.conn.flush();
    let started = Instant::now();
    while front() != window as isize && started.elapsed() < Duration::from_millis(400) {
        thread::sleep(Duration::from_millis(8));
    }
}

pub fn window_rect(window: isize) -> [i32; 4] {
    if window == 0 { return screen_rect() }
    x().and_then(|x| x.rect(window as Window)).unwrap_or_default()
}

pub fn window_title(window: isize) -> String {
    let Some(x) = x().filter(|_| window != 0) else { return String::new() };
    let title = x.atoms.get("_NET_WM_NAME").and_then(|a| x.text(window as Window, *a)).or_else(|| x.text(window as Window, AtomEnum::WM_NAME.into()));
    tidy(&title.unwrap_or_default(), 200)
}

pub fn process_name(window: isize) -> String {
    let Some(x) = x().filter(|_| window != 0) else { return String::new() };
    let run = std::fs::read_link(format!("/proc/{}/exe", x.pid(window as Window))).ok();
    let name = run.and_then(|p| Some(p.file_name()?.to_string_lossy().trim_end_matches(" (deleted)").to_lowercase()));
    // an app from another sandbox, or one that doesn't say: its class is "name\0Name\0"
    name.unwrap_or_else(|| x.text(window as Window, AtomEnum::WM_CLASS.into()).unwrap_or_default().split('\0').next().unwrap_or("").to_lowercase())
}

// ---------- eyes ----------

#[derive(Clone)]
pub struct Node {
    bus: String,
    path: OwnedObjectPath,
    role: &'static str,
}

pub struct Eyes {
    run: tokio::runtime::Runtime,
    bus: Option<zbus::Connection>,
}

const ACCESSIBLE: &str = "org.a11y.atspi.Accessible";
const COMPONENT: &str = "org.a11y.atspi.Component";
const TEXT: &str = "org.a11y.atspi.Text";
/// A frozen app must not freeze Moonwalk.
const PATIENCE: Duration = Duration::from_millis(1500);
/// Enough of a list to work with. Some have thousands of rows.
const MANY: usize = 200;

type Ref = (String, OwnedObjectPath);

/// What one call to an app found out about one thing in it.
struct Thing {
    at: Ref,
    parent: Option<usize>,
    children: Vec<usize>,
    role: u32,
    state: u64,
    rect: [i32; 4],
    name: String,
}

mod state {
    pub const ACTIVE: u64 = 1;
    pub const CHECKED: u64 = 4;
    pub const EDITABLE: u64 = 7;
    pub const ENABLED: u64 = 8;
    pub const EXPANDED: u64 = 10;
    pub const FOCUSED: u64 = 12;
    pub const PRESSED: u64 = 20;
    pub const SELECTED: u64 = 23;
    pub const SENSITIVE: u64 = 24;
    pub const SHOWING: u64 = 25;
}

async fn call<T>(bus: &zbus::Connection, at: &Ref, face: &str, method: &str, body: &(impl serde::Serialize + zbus::zvariant::DynamicType)) -> Option<T>
where T: for<'d> zbus::zvariant::DynamicDeserialize<'d> {
    let asked = bus.call_method(Some(at.0.as_str()), at.1.as_str(), Some(face), method, body);
    let answer = tokio::time::timeout(PATIENCE, asked).await.ok()?.ok()?;
    answer.body().deserialize::<T>().ok()
}

async fn get(bus: &zbus::Connection, at: &Ref, face: &str, name: &str) -> Option<OwnedValue> {
    call(bus, at, "org.freedesktop.DBus.Properties", "Get", &(face, name)).await
}

async fn get_text(bus: &zbus::Connection, at: &Ref, name: &str) -> String {
    get(bus, at, ACCESSIBLE, name).await.and_then(|v| String::try_from(v).ok()).unwrap_or_default()
}

async fn thing(bus: &zbus::Connection, at: Ref, parent: Option<usize>) -> Thing {
    let (role, state, rect, name) = futures_util::future::join4(
        call::<u32>(bus, &at, ACCESSIBLE, "GetRole", &()),
        call::<Vec<u32>>(bus, &at, ACCESSIBLE, "GetState", &()),
        call::<((i32, i32, i32, i32),)>(bus, &at, COMPONENT, "GetExtents", &(0u32,)),
        get_text(bus, &at, "Name"),
    ).await;
    let state = state.map_or(0, |s| s.first().copied().unwrap_or(0) as u64 | (s.get(1).copied().unwrap_or(0) as u64) << 32);
    let r = rect.map_or((0, 0, 0, 0), |r| r.0);
    Thing { at, parent, children: vec![], role: role.unwrap_or(0), state, rect: [r.0, r.1, r.0.saturating_add(r.2), r.1.saturating_add(r.3)], name }
}

async fn children(bus: &zbus::Connection, at: &Ref) -> Vec<Ref> {
    call::<Vec<Ref>>(bus, at, ACCESSIBLE, "GetChildren", &()).await.unwrap_or_default()
}

impl Thing {
    fn is(&self, bit: u64) -> bool { self.state >> bit & 1 == 1 }

    fn role(&self) -> Option<(&'static str, bool)> {
        Some(match self.role {
            43 | 62 | 129 => ("button", true),
            40 | 79 | 77 => ("edit", true),
            60 | 61 if self.is(state::EDITABLE) => ("edit", true),
            82 | 92..=96 => ("document", true),
            88 => ("link", true),
            7 | 130 => ("checkbox", true),
            44 => ("radio", true),
            11 => ("combo", true),
            8 | 33 | 35 | 45 | 59 => ("menuitem", true),
            37 => ("tab", true),
            32 => ("listitem", true),
            91 => ("treeitem", true),
            13 | 56 | 90 => ("row", true),
            51 => ("slider", true),
            52 => ("spinner", true),
            10 | 57 => ("column", true),
            29 | 60 | 61 | 73 | 81 | 83 | 101 | 102 | 116 => ("text", false),
            26 | 27 => ("image", false),
            _ => return None,
        })
    }
}

impl Eyes {
    pub fn new() -> Result<Self, String> {
        let run = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| e.to_string())?;
        Ok(Self { run, bus: None })
    }

    /// Joins the bus that apps describe themselves on, and asks them to.
    fn wake(&mut self) -> Option<zbus::Connection> {
        if self.bus.is_none() {
            self.bus = self.run.block_on(async {
                let session = zbus::Connection::session().await.ok()?;
                let desk = ("org.a11y.Bus".to_string(), OwnedObjectPath::try_from("/org/a11y/bus").ok()?);
                let address: String = call(&session, &desk, "org.a11y.Bus", "GetAddress", &()).await?;
                let on = zbus::zvariant::Value::from(true);
                let _: Option<()> = call(&session, &desk, "org.freedesktop.DBus.Properties", "Set", &("org.a11y.Status", "IsEnabled", on)).await;
                zbus::connection::Builder::address(address.as_str()).ok()?.build().await.ok()
            });
        }
        self.bus.clone()
    }

    /// Reads a window and the menus over it.
    pub fn read(&mut self, window: isize, snap: &mut Snapshot, nodes: &mut Vec<Node>) {
        let (Some(bus), Some(x)) = (self.wake(), x()) else { return };
        if window == 0 { return }
        let (pid, title, bounds) = (x.pid(window as Window), window_title(window), window_rect(window));
        let others: Vec<String> = windows().into_iter().filter(|(w, _)| *w != window).map(|(_, t)| t).collect();
        let found = self.run.block_on(async { walk(&bus, pid, &title, &others, bounds).await });
        let mut parent: Option<Element> = None;
        for (element, node) in found {
            if snap.elements.len() >= MAX_ELEMENTS { break }
            if let Some(p) = &parent {
                // A label inside a button it names adds nothing, and neither does the box inside a box.
                let label = matches!(element.role, "text" | "image") && p.name.contains(&element.name);
                if inside(element.rect, p.rect) && (label || element.role == "edit" && matches!(p.role, "edit" | "combo" | "spinner") && !element.password) {
                    continue;
                }
            }
            if !matches!(element.role, "text" | "image") { parent = Some(element.clone()) }
            snap.elements.push(element);
            nodes.push(node);
        }
    }

    fn at(node: &Node) -> Ref { (node.bus.clone(), node.path.clone()) }

    /// Fills a box in one go, if the box allows it.
    pub fn fill(&self, item: &Node, said: &str) -> bool {
        let Some(bus) = &self.bus else { return false };
        let at = Self::at(item);
        self.run.block_on(async {
            let set: Option<bool> = call(bus, &at, "org.a11y.atspi.EditableText", "SetTextContents", &(said,)).await;
            if set != Some(true) { return false }
            let now: Option<String> = call(bus, &at, TEXT, "GetText", &(0i32, -1i32)).await;
            if now.as_deref() != Some(said) { return false }
            let _: Option<bool> = call(bus, &at, COMPONENT, "GrabFocus", &()).await;
            true
        })
    }

    pub fn focus(&self, item: &Node) -> bool {
        let Some(bus) = &self.bus else { return false };
        self.run.block_on(async {
            let at = Self::at(item);
            call::<bool>(bus, &at, COMPONENT, "GrabFocus", &()).await == Some(true)
                && call::<Vec<u32>>(bus, &at, ACCESSIBLE, "GetState", &()).await.is_some_and(|s| s.first().is_some_and(|s| *s as u64 >> state::FOCUSED & 1 == 1))
        })
    }

    pub fn focus_is_password(&mut self) -> bool {
        let mut snap = Snapshot::default();
        self.read(front(), &mut snap, &mut vec![]);
        snap.elements.iter().any(|e| e.password && e.state.split(' ').any(|s| s == "focused"))
    }

    /// Uses the control itself, so the user's mouse stays where it is.
    pub fn activate(&self, item: &Node) -> bool {
        // In a box, the first action is Enter. In a list, it opens. Those get a real click.
        if !matches!(item.role, "button" | "checkbox" | "radio" | "menuitem" | "link" | "combo") { return false }
        let Some(bus) = &self.bus else { return false };
        let at = Self::at(item);
        self.run.block_on(async {
            let face = "org.a11y.atspi.Action";
            let name = call::<String>(bus, &at, face, "GetName", &(0i32,)).await.unwrap_or_default().to_lowercase();
            let known = ["click", "press", "activate", "toggle", "jump", "open", "check", "uncheck", "select", "popup", "expand", "collapse", "dodefault"];
            known.iter().any(|k| name.contains(k)) && call::<bool>(bus, &at, face, "DoAction", &(0i32,)).await == Some(true)
        })
    }
}

/// Everything showing in one window, in reading order. Asks for a whole level of the tree at a time.
async fn walk(bus: &zbus::Connection, pid: u32, title: &str, others: &[String], bounds: [i32; 4]) -> Vec<(Element, Node)> {
    let started = Instant::now();
    let Ok(root) = OwnedObjectPath::try_from("/org/a11y/atspi/accessible/root") else { return vec![] };
    let apps = children(bus, &("org.a11y.atspi.Registry".into(), root)).await;
    let daemon = ("org.freedesktop.DBus".to_string(), OwnedObjectPath::try_from("/org/freedesktop/DBus").expect("a path"));
    let daemon = &daemon;
    let pids = join_all(apps.iter().map(|a| async move { call::<u32>(bus, daemon, "org.freedesktop.DBus", "GetConnectionUnixProcessID", &(a.0.as_str(),)).await })).await;
    let same: Vec<Ref> = apps.iter().zip(&pids).filter(|(_, p)| pid != 0 && **p == Some(pid)).map(|(a, _)| a.clone()).collect();
    let known = !same.is_empty();
    let own = std::process::id();
    let apps = if known { same } else { apps.iter().zip(&pids).filter(|(_, p)| **p != Some(own)).map(|(a, _)| a.clone()).collect() };

    // its windows: the one with this title, and any menus, which have no window of their own
    let tops: Vec<Ref> = join_all(apps.iter().map(|a| children(bus, a))).await.into_iter().flatten().take(60).collect();
    let tops = join_all(tops.into_iter().map(|t| thing(bus, t, None))).await;
    let mut main = tops.iter().position(|t| tidy(&t.name, 200) == title && t.is(state::ACTIVE)).or_else(|| tops.iter().position(|t| tidy(&t.name, 200) == title));
    if main.is_none() && known {
        main = tops.iter().position(|t| t.is(state::ACTIVE)).or_else(|| tops.iter().position(|t| t.role == 23 && t.is(state::SHOWING)));
    }
    let Some(main) = main else { return vec![] };
    let mut menus = Vec::new();
    let mut window = None;
    for (i, t) in tops.into_iter().enumerate() {
        if i == main { window = Some(t) }
        else if known && t.is(state::SHOWING) && t.role != 23 && !others.contains(&tidy(&t.name, 200)) { menus.push(t) }
    }
    let mut all: Vec<Thing> = menus.into_iter().take(3).chain(window).collect();
    let roots: Vec<usize> = (0..all.len()).collect();
    // Newer apps only know where things are inside their own window.
    let home = &all[all.len() - 1].rect;
    let shift = if (home[0], home[1]) != (bounds[0], bounds[1]) && home[0].abs() < 80 && home[1].abs() < 80 { (bounds[0] - home[0].max(0), bounds[1] - home[1].max(0)) } else { (0, 0) };

    let mut level = roots.clone();
    while !level.is_empty() && all.len() < 1800 && started.elapsed() < PATIENCE {
        let below = join_all(level.iter().map(|i| children(bus, &all[*i].at))).await;
        let next: Vec<(usize, Ref)> = level.iter().zip(below).flat_map(|(i, c)| c.into_iter().take(MANY).map(move |c| (*i, c))).take(1500).collect();
        let next = join_all(next.into_iter().map(|(i, c)| thing(bus, c, Some(i)))).await;
        level.clear();
        for t in next {
            if !t.is(state::SHOWING) { continue }
            let (id, up) = (all.len(), t.parent.unwrap_or(0));
            all[up].children.push(id);
            level.push(id);
            all.push(t);
        }
    }

    let mut order = Vec::new();
    let mut stack: Vec<usize> = roots.iter().rev().copied().collect();
    while let Some(i) = stack.pop() {
        order.push(i);
        stack.extend(all[i].children.iter().rev());
    }
    let screen = screen_rect();
    let picked = order.into_iter().filter_map(|i| {
        let t = &all[i];
        let (role, useful) = t.role()?;
        // menus may reach past the window they came from
        let mut top = i;
        while let Some(up) = all[top].parent { top = up }
        let bounds = if top == all_window(&roots) { bounds } else { screen };
        let r = [t.rect[0] + shift.0, t.rect[1] + shift.1, t.rect[2] + shift.0, t.rect[3] + shift.1];
        let rect = [r[0].max(bounds[0]), r[1].max(bounds[1]), r[2].min(bounds[2]), r[3].min(bounds[3])];
        (rect[2] - rect[0] >= 3 && rect[3] - rect[1] >= 3).then_some((t, role, useful, rect))
    }).take(MAX_ELEMENTS + 60);
    join_all(picked.map(|(t, role, useful, rect)| detail(bus, t, role, useful, rect))).await.into_iter().flatten().collect()
}

fn all_window(roots: &[usize]) -> usize { roots.len() - 1 }

/// The parts only some things have: a value, or a name kept on the label next to it.
async fn detail(bus: &zbus::Connection, t: &Thing, role: &'static str, useful: bool, rect: [i32; 4]) -> Option<(Element, Node)> {
    let password = t.role == 40;
    let mut name = t.name.clone();
    let holds_text = matches!(role, "edit" | "document" | "combo" | "spinner") || role == "text" && name.is_empty();
    let value = async {
        if password { return String::new() }
        if role == "slider" {
            let v = get(bus, &t.at, "org.a11y.atspi.Value", "CurrentValue").await.and_then(|v| f64::try_from(v).ok());
            return v.map(|v| format!("{}", (v * 100.0).round() / 100.0)).unwrap_or_default();
        }
        if !holds_text { return String::new() }
        call::<String>(bus, &t.at, TEXT, "GetText", &(0i32, 400i32)).await.unwrap_or_default().replace('\u{fffc}', " ")
    };
    let labelled = async {
        if !useful || !t.name.trim().is_empty() { return String::new() }
        let links = call::<Vec<(u32, Vec<Ref>)>>(bus, &t.at, ACCESSIBLE, "GetRelationSet", &()).await.unwrap_or_default();
        if let Some(label) = links.iter().find(|(kind, _)| *kind == 2).and_then(|(_, to)| to.first()) {
            return get_text(bus, label, "Name").await;
        }
        let hint = get_text(bus, &t.at, "Description").await;
        if !hint.is_empty() || !matches!(role, "button" | "listitem" | "row" | "treeitem" | "menuitem" | "tab") { return hint }
        first_words(bus, &t.at).await
    };
    let (value, label) = join(value, labelled).await;
    if name.trim().is_empty() { name = label }
    let (mut name, mut value) = (tidy(&name, 90), tidy(&value, 200));
    if role == "text" && name.is_empty() { name = std::mem::take(&mut value) }
    if !useful && name.is_empty() { return None }
    if value == name { value.clear() }
    let mut said = Vec::new();
    if t.is(state::FOCUSED) { said.push("focused") }
    if matches!(role, "checkbox" | "button" | "radio" | "menuitem") && (t.is(state::CHECKED) || t.is(state::PRESSED)) { said.push("on") }
    if t.is(state::SELECTED) { said.push("selected") }
    if matches!(role, "combo" | "treeitem" | "menuitem") && t.is(state::EXPANDED) { said.push("open") }
    let enabled = t.is(state::SENSITIVE) || t.is(state::ENABLED);
    if !enabled { said.push("disabled") }
    let node = Node { bus: t.at.0.clone(), path: t.at.1.clone(), role };
    Some((Element { role, name, value, state: said.join(" "), password, enabled, rect }, node))
}

/// A row or button with no name is called by the first words in it.
async fn first_words(bus: &zbus::Connection, at: &Ref) -> String {
    let mut level = vec![at.clone()];
    for _ in 0..3 {
        level = join_all(level.iter().take(6).map(|a| children(bus, a))).await.into_iter().flatten().take(12).collect();
        let names = join_all(level.iter().map(|a| get_text(bus, a, "Name"))).await;
        let words: Vec<String> = names.into_iter().filter(|n| !n.trim().is_empty()).take(3).collect();
        if !words.is_empty() { return words.join(" ") }
    }
    String::new()
}

// ---------- mouse ----------

pub fn mouse() -> (i32, i32) {
    x().and_then(|x| x.conn.query_pointer(x.root).ok()?.reply().ok()).map_or((0, 0), |p| (p.root_x as i32, p.root_y as i32))
}

fn fake(x: &X, kind: u8, detail: u8, at: (i32, i32)) {
    let _ = x.conn.xtest_fake_input(kind, detail, CURRENT_TIME, x.root, at.0 as i16, at.1 as i16, 0);
}

fn sync(x: &X) { let _ = x.conn.sync(); }

pub fn move_mouse(to_x: i32, to_y: i32) {
    if let Some(x) = x() { fake(x, MOTION_NOTIFY_EVENT, 0, (to_x, to_y)); sync(x) }
}

fn button(x: &X, which: u8) {
    fake(x, BUTTON_PRESS_EVENT, which, (0, 0));
    fake(x, BUTTON_RELEASE_EVENT, which, (0, 0));
    sync(x);
}

pub fn click(_: (i32, i32), right: bool, times: usize) {
    let Some(x) = x() else { return };
    for _ in 0..times { button(x, if right { 3 } else { 1 }) }
}

/// The left button, down or up again.
pub fn hold(_: (i32, i32), down: bool) {
    if let Some(x) = x() { fake(x, if down { BUTTON_PRESS_EVENT } else { BUTTON_RELEASE_EVENT }, 1, (0, 0)); sync(x) }
}
/// Moves while it is held.
pub fn pull(to: (i32, i32)) { move_mouse(to.0, to.1) }

/// Up is positive. The wheel is buttons four and five.
pub fn wheel(notches: i32) {
    let Some(x) = x() else { return };
    for _ in 0..notches.abs() { button(x, if notches > 0 { 4 } else { 5 }) }
}

// ---------- keyboard ----------

/// The keys as they are laid out now: for each key, its symbols.
struct Layout { first: u8, wide: usize, symbols: Vec<u32> }

impl Layout {
    fn read(x: &X) -> Option<Self> {
        let (first, last) = (x.conn.setup().min_keycode, x.conn.setup().max_keycode);
        let map = x.conn.get_keyboard_mapping(first, last - first + 1).ok()?.reply().ok()?;
        Some(Self { first, wide: map.keysyms_per_keycode as usize, symbols: map.keysyms })
    }

    /// The key that makes a symbol, and whether it needs Shift. `group` is the layout in use.
    fn find(&self, symbol: u32, group: usize) -> Option<(u8, bool)> {
        (0..2usize).find_map(|level| {
            let column = group * 2 + level;
            if column >= self.wide { return None }
            self.symbols.chunks(self.wide).position(|k| k[column] == symbol).map(|i| (self.first + i as u8, level == 1))
        })
    }

    /// Keys nobody uses, to lend to letters this keyboard doesn't have.
    fn spare(&self) -> Vec<u8> {
        self.symbols.chunks(self.wide).enumerate().filter(|(_, k)| k.iter().all(|s| *s == 0)).map(|(i, _)| self.first + i as u8).collect()
    }
}

fn symbol(c: char) -> u32 {
    match c {
        '\n' => 0xff0d,
        '\t' => 0xff09,
        ' '..='~' | '\u{a0}'..='\u{ff}' => c as u32,
        _ => 0x0100_0000 | c as u32,
    }
}

fn group(x: &X) -> usize {
    x.conn.query_pointer(x.root).ok().and_then(|c| c.reply().ok()).map_or(0, |p| (u16::from(p.mask) >> 13 & 3) as usize)
}

fn strike(x: &X, key: u8, shift: Option<u8>) {
    if let Some(s) = shift { fake(x, KEY_PRESS_EVENT, s, (0, 0)) }
    fake(x, KEY_PRESS_EVENT, key, (0, 0));
    fake(x, KEY_RELEASE_EVENT, key, (0, 0));
    if let Some(s) = shift { fake(x, KEY_RELEASE_EVENT, s, (0, 0)) }
}

pub fn write(text: &str) {
    let Some(x) = x() else { return };
    let Some(layout) = Layout::read(x) else { return };
    let (group, shift) = (group(x), layout.find(0xffe1, 0).map(|k| k.0));
    let (spare, wide) = (layout.spare(), layout.wide as u8);
    let mut lent: HashMap<u32, u8> = HashMap::new();
    let letters: Vec<u32> = text.replace('\r', "").chars().map(symbol).collect();
    for (i, s) in letters.iter().enumerate() {
        if let Some((key, up)) = layout.find(*s, group) {
            strike(x, key, shift.filter(|_| up));
        } else if !spare.is_empty() {
            if !lent.contains_key(s) {
                // Lend keys to as many of the coming letters as fit, all at once.
                let _ = x.conn.sync();
                thread::sleep(Duration::from_millis(if lent.is_empty() { 0 } else { 60 }));
                lent.clear();
                for later in &letters[i..] {
                    if lent.len() < spare.len().min(24) && layout.find(*later, group).is_none() && !lent.contains_key(later) {
                        let key = spare[lent.len()];
                        let _ = x.conn.change_keyboard_mapping(1, key, wide, &vec![*later; wide as usize]);
                        lent.insert(*later, key);
                    }
                }
                sync(x);
                thread::sleep(Duration::from_millis(60)); // apps need a moment to learn the new keys
            }
            strike(x, lent[s], None);
        }
        if i % 40 == 39 { sync(x); thread::sleep(Duration::from_millis(4)) }
    }
    sync(x);
    if !lent.is_empty() {
        thread::sleep(Duration::from_millis(120));
        for key in spare.iter().take(24) {
            let _ = x.conn.change_keyboard_mapping(1, *key, wide, &vec![0; wide as usize]);
        }
        sync(x);
    }
}

fn parse(combo: &str) -> Result<Vec<u32>, String> { combo.split('+').map(|part| code(part.trim())).collect() }

fn code(name: &str) -> Result<u32, String> {
    let name = name.to_lowercase();
    let mut letters = name.chars();
    if let (Some(c), None) = (letters.next(), letters.next()) {
        if c.is_ascii_graphic() { return Ok(c as u32) }
    }
    if let Some(n) = name.strip_prefix('f').and_then(|n| n.parse::<u32>().ok()).filter(|n| (1..=12).contains(n)) {
        return Ok(0xffbe + n - 1);
    }
    Ok(match name.as_str() {
        "ctrl" | "control" => 0xffe3,
        "shift" => 0xffe1,
        "alt" => 0xffe9,
        "win" | "super" | "meta" => 0xffeb,
        "enter" | "return" => 0xff0d,
        "tab" => 0xff09,
        "esc" | "escape" => 0xff1b,
        "space" => 0x20,
        "backspace" => 0xff08,
        "delete" | "del" => 0xffff,
        "home" => 0xff50,
        "end" => 0xff57,
        "pageup" => 0xff55,
        "pagedown" => 0xff56,
        "left" => 0xff51,
        "up" => 0xff52,
        "right" => 0xff53,
        "down" => 0xff54,
        _ => return Err(format!("unknown key {name}")),
    })
}

pub fn combo(text: &str) -> Result<(), String> {
    let codes = parse(text)?;
    let x = x().ok_or("no screen")?;
    let layout = Layout::read(x).ok_or("no keyboard")?;
    let keys = codes.iter().map(|s| layout.find(*s, group(x)).or(layout.find(*s, 0)).map(|k| k.0).ok_or("this keyboard has no such key")).collect::<Result<Vec<_>, _>>()?;
    for key in &keys { fake(x, KEY_PRESS_EVENT, *key, (0, 0)) }
    for key in keys.iter().rev() { fake(x, KEY_RELEASE_EVENT, *key, (0, 0)) }
    sync(x);
    Ok(())
}

// ---------- apps ----------

/// Starts something outside of Moonwalk, without the settings that are only for Moonwalk.
fn start(program: &str, args: &[String]) -> bool {
    let mut run = Command::new(program);
    run.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    std::os::unix::process::CommandExt::process_group(&mut run, 0);
    run.env_remove("GDK_BACKEND").env_remove("WEBKIT_DISABLE_DMABUF_RENDERER");
    if let Some(folder) = std::env::var("APPDIR").ok().filter(|f| !f.is_empty()) {
        // The one-file edition brings its own libraries. Other apps must keep theirs.
        for (name, value) in std::env::vars().filter(|(_, v)| v.contains(&folder)) {
            let rest: Vec<&str> = value.split(':').filter(|p| !p.is_empty() && !p.contains(&folder)).collect();
            if rest.is_empty() { run.env_remove(name) } else { run.env(name, rest.join(":")) };
        }
    }
    let Ok(mut child) = run.spawn() else { return false };
    thread::spawn(move || { let _ = child.wait(); });
    true
}

pub fn shell_open(what: &str) -> Result<(), String> {
    if start("xdg-open", &[what.into()]) || start("gio", &["open".into(), what.into()]) { Ok(()) } else { Err(format!("The computer couldn’t open {what}")) }
}

/// Every folder that lists apps, the user's own first.
fn app_folders() -> Vec<PathBuf> {
    let home = PathBuf::from(std::env::var("HOME").unwrap_or_default());
    let mine = std::env::var("XDG_DATA_HOME").ok().filter(|v| !v.is_empty()).map_or(home.join(".local/share"), PathBuf::from);
    let shared = std::env::var("XDG_DATA_DIRS").ok().filter(|v| !v.is_empty()).unwrap_or("/usr/local/share:/usr/share".into());
    let mut all: Vec<PathBuf> = vec![mine, home.join(".local/share/flatpak/exports/share")];
    all.extend(shared.split(':').map(PathBuf::from));
    all.extend(["/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop"].map(PathBuf::from));
    let mut seen = std::collections::HashSet::new();
    all.into_iter().map(|f| f.join("applications")).filter(|f| seen.insert(f.clone())).collect()
}

struct Entry { names: Vec<String>, exec: String }

/// Reads one .desktop file. Hidden ones, and ones that need a terminal, are not apps to open.
fn read_entry(text: &str, language: &str) -> Option<Entry> {
    let (mut names, mut exec, mut app) = (vec![], None, false);
    let local = [format!("Name[{language}]"), format!("Name[{}]", language.split('_').next().unwrap_or(""))];
    for line in text.lines().skip_while(|l| l.trim() != "[Desktop Entry]").skip(1).take_while(|l| !l.starts_with('[')) {
        let Some((key, value)) = line.split_once('=') else { continue };
        let (key, value) = (key.trim(), value.trim());
        match key {
            "Name" => names.push(value.to_string()),
            "Exec" => exec = Some(value.to_string()),
            "Type" => app = value == "Application",
            "NoDisplay" | "Hidden" | "Terminal" if value == "true" => return None,
            k if local.iter().any(|l| l == k) => names.push(value.to_string()),
            _ => {}
        }
    }
    names.dedup();
    app.then_some(Entry { names, exec: exec? })
}

/// Splits a command the way .desktop files write it, leaving out the places for files.
fn split_command(exec: &str) -> Vec<String> {
    let (mut out, mut word, mut quoted, mut any) = (Vec::new(), String::new(), false, false);
    let mut letters = exec.chars();
    while let Some(c) = letters.next() {
        match c {
            '"' => { quoted = !quoted; any = true }
            '\\' => word.extend(letters.next()),
            '%' => if letters.next() == Some('%') { word.push('%') },
            ' ' if !quoted => {
                if any || !word.is_empty() { out.push(std::mem::take(&mut word)) }
                any = false;
            }
            c => word.push(c),
        }
    }
    if any || !word.is_empty() { out.push(word) }
    out
}

/// Every app in the menus, as (name, file).
pub fn installed_apps() -> Result<Vec<(String, String)>, String> {
    let language = language();
    let (mut out, mut seen) = (Vec::new(), std::collections::HashSet::new());
    for folder in app_folders() {
        let mut files = vec![];
        list(&folder, 0, &mut files);
        for file in files {
            // the first file with a name wins, so the user's own version hides the system's
            if !seen.insert(file.strip_prefix(&folder).unwrap_or(&file).to_path_buf()) { continue }
            let Some(entry) = std::fs::read_to_string(&file).ok().and_then(|t| read_entry(&t, &language)) else { continue };
            out.extend(entry.names.into_iter().map(|n| (n, file.to_string_lossy().into_owned())));
        }
    }
    Ok(out)
}

fn list(folder: &Path, deep: usize, out: &mut Vec<PathBuf>) {
    for item in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = item.path();
        if path.is_dir() { if deep < 3 { list(&path, deep + 1, out) } }
        else if path.extension().is_some_and(|e| e == "desktop") { out.push(path) }
    }
}

pub fn launch(file: &str) -> Result<(), String> {
    let entry = std::fs::read_to_string(file).ok().and_then(|t| read_entry(&t, "")).ok_or("that app is gone")?;
    let command = split_command(&entry.exec);
    let (program, args) = command.split_first().ok_or("that app has no command")?;
    if start(program, args) { Ok(()) } else { Err(format!("The computer couldn’t open {program}")) }
}

// ---------- pixels ----------

pub fn screen_rect() -> [i32; 4] {
    x().and_then(|x| x.conn.get_geometry(x.root).ok()?.reply().ok()).map_or([0, 0, 1280, 720], |g| [0, 0, g.width as i32, g.height as i32])
}

/// The middle of the main screen, where the notch is.
pub fn middle() -> i32 {
    let main = x().and_then(|x| x.conn.randr_get_monitors(x.root, true).ok()?.reply().ok());
    main.and_then(|m| m.monitors.iter().find(|m| m.primary).or(m.monitors.first()).map(|m| m.x as i32 + m.width as i32 / 2)).unwrap_or(screen_rect()[2] / 2)
}

/// BGRA rows of part of a window, or nothing if it has another kind of pixels.
fn pixels(x: &X, from: Drawable, at: [i32; 2], w: i32, h: i32) -> Option<Vec<u8>> {
    let image = x.conn.get_image(ImageFormat::Z_PIXMAP, from, at[0] as i16, at[1] as i16, w as u16, h as u16, !0).ok()?.reply().ok()?;
    (image.data.len() == (w * h * 4) as usize).then_some(image.data)
}

/// Not every Linux keeps the covered parts of a window, so it can only be seen while it is in front.
pub fn grab_window(_: isize) -> Option<(Vec<u8>, i32, i32)> { None }

/// Makes a picture smaller by averaging.
fn shrink(from: &[u8], w: i32, h: i32, width: i32, height: i32) -> Vec<u8> {
    let (w, h, width, height) = (w as usize, h as usize, width as usize, height as usize);
    let mut out = Vec::with_capacity(width * height * 4);
    for row in 0..height {
        let (top, bottom) = (row * h / height, ((row + 1) * h / height).clamp(row * h / height + 1, h));
        for column in 0..width {
            let (left, right) = (column * w / width, ((column + 1) * w / width).clamp(column * w / width + 1, w));
            let (mut sum, mut n) = ([0u32; 3], 0);
            for y in top..bottom.max(top + 1) {
                for p in from[(y * w + left) * 4..(y * w + right) * 4].chunks_exact(4) {
                    for i in 0..3 { sum[i] += p[i] as u32 }
                    n += 1;
                }
            }
            out.extend([(sum[0] / n) as u8, (sum[1] / n) as u8, (sum[2] / n) as u8, 255]);
        }
    }
    out
}

/// Copies part of the screen, resized, as BGRA rows from the top.
pub fn grab(r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> {
    let (x, screen) = (x()?, screen_rect());
    let r = [r[0].max(0), r[1].max(0), r[2].min(screen[2]), r[3].min(screen[3])];
    let (w, h) = (r[2] - r[0], r[3] - r[1]);
    if width < 1 || height < 1 || w < width || h < height { return None }
    Some(shrink(&pixels(x, x.root, [r[0], r[1]], w, h)?, w, h, width, height))
}

/// The picture behind the glass: the wallpaper, then every window under Moonwalk's, from the bottom up.
pub fn grab_behind(_: isize, r: [i32; 4], width: i32, height: i32) -> Option<Vec<u8>> {
    let x = x()?;
    // Windows only keep the parts that others cover while something blends them.
    if !x.blends() || width < 1 || height < 1 { return None }
    let (w, h) = (r[2] - r[0], r[3] - r[1]);
    let mut out = vec![0u8; (w * h * 4) as usize];
    let mut lay = |from: Drawable, place: [i32; 4], deep: bool| {
        let part = [r[0].max(place[0]), r[1].max(place[1]), r[2].min(place[2]), r[3].min(place[3])];
        let (pw, ph) = (part[2] - part[0], part[3] - part[1]);
        if pw < 1 || ph < 1 { return }
        let Some(data) = pixels(x, from, [part[0] - place[0], part[1] - place[1]], pw, ph) else { return };
        for row in 0..ph {
            let to = (((part[1] - r[1] + row) * w + part[0] - r[0]) * 4) as usize;
            let line = &data[(row * pw * 4) as usize..((row + 1) * pw * 4) as usize];
            let under = &mut out[to..to + line.len()];
            if !deep { under.copy_from_slice(line); continue }
            for (p, u) in line.chunks_exact(4).zip(under.chunks_exact_mut(4)) {
                for i in 0..3 { u[i] = p[i].saturating_add((u[i] as u32 * (255 - p[3] as u32) / 255) as u8) }
            }
        }
    };
    if let Some(wallpaper) = x.numbers(x.root, "_XROOTPMAP_ID").first() { lay(*wallpaper, screen_rect(), false) }
    for window in x.conn.query_tree(x.root).ok()?.reply().ok()?.children {
        let Some(at) = x.conn.get_window_attributes(window).ok().and_then(|c| c.reply().ok()) else { continue };
        if at.map_state != MapState::VIEWABLE || at.class == WindowClass::INPUT_ONLY { continue }
        // Moonwalk's own: everything from here up is above the glass.
        let ours = |w| x.pid(w) == std::process::id();
        let below = x.conn.query_tree(window).ok().and_then(|c| c.reply().ok()).map(|t| t.children).unwrap_or_default();
        if ours(window) || below.into_iter().any(ours) { break }
        let Some(g) = x.conn.get_geometry(window).ok().and_then(|c| c.reply().ok()) else { continue };
        lay(window, [g.x as i32, g.y as i32, g.x as i32 + g.width as i32, g.y as i32 + g.height as i32], g.depth == 32);
    }
    Some(shrink(&out, w, h, width, height))
}

// ---------- Moonwalk's own window ----------

pub fn raw(_: &WebviewWindow) -> isize { 0 }

pub fn place(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) -> Result<(), Box<dyn std::error::Error>> {
    window.set_size(tauri::PhysicalSize::new(w, h))?;
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    Ok(())
}

/// Before anything else starts.
pub fn prepare() {
    // Only an X11 window may choose its place on the screen. On Wayland, X11 windows still work.
    if std::env::var_os("DISPLAY").is_some() { std::env::set_var("GDK_BACKEND", "x11") }
    // WebKit's faster path draws an empty window with NVIDIA's own driver, and where nothing blends windows.
    if Path::new("/proc/driver/nvidia/version").exists() || x().is_some_and(|x| !x.blends()) { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") }
}

/// The box with its words is like any other window that stays on top.
pub fn float(_: &WebviewWindow) {}
pub fn ready(window: &WebviewWindow) {
    let _ = window.with_webview(|view| {
        use webkit2gtk::{PermissionRequestExt, SettingsExt, WebViewExt};
        let view = view.inner();
        if let Some(settings) = WebViewExt::settings(&view) {
            settings.set_enable_media_stream(true);
            settings.set_media_playback_requires_user_gesture(false);
            if cfg!(feature = "driven") { settings.set_enable_mock_capture_devices(true) }
        }
        // The page is only ever our own files, so the microphone needs no browser prompt.
        view.connect_permission_request(|_, ask| { ask.allow(); true });
    });
}

/// Only the glass catches the mouse. Everywhere else a click reaches the app underneath.
fn touch(window: &WebviewWindow, solid: &[[f64; 4]]) {
    let (of, solid) = (window.clone(), solid.to_vec());
    let _ = window.run_on_main_thread(move || {
        use gtk::prelude::*;
        let Some(surface) = of.gtk_window().ok().and_then(|w| w.window()) else { return };
        let region = gtk::cairo::Region::create();
        for r in solid { let _ = region.union_rectangle(&gtk::cairo::RectangleInt::new(r[0] as i32, r[1] as i32, (r[2] - r[0]) as i32, (r[3] - r[1]) as i32)); }
        surface.input_shape_combine_region(&region, 0, 0);
        surface.display().flush();
    });
}

/// Without something that blends windows, the see-through parts would be black. So there the window is cut
/// out along the glass. `full` is for the opening, which covers the screen anyway.
pub fn cut(window: &WebviewWindow, solid: &[[f64; 4]], full: bool) {
    use std::sync::Mutex;
    struct Now { blends: bool, looked: Option<Instant>, glass: Vec<[f64; 4]>, before: Vec<[f64; 4]>, moved: Instant, cut: Option<Vec<[f64; 4]>> }
    static NOW: Mutex<std::collections::BTreeMap<String, Now>> = Mutex::new(std::collections::BTreeMap::new());
    let mut now = NOW.lock().unwrap();
    let now = now.entry(window.label().into()).or_insert_with(|| Now { blends: true, looked: None, glass: vec![], before: vec![], moved: Instant::now(), cut: None });
    if now.looked.is_none_or(|t| t.elapsed() > Duration::from_secs(2)) {
        now.blends = x().is_none_or(|x| x.blends());
        now.looked = Some(Instant::now());
        touch(window, solid);
    }
    if now.glass != solid {
        touch(window, solid);
        now.before = std::mem::replace(&mut now.glass, solid.to_vec());
        now.moved = Instant::now();
    }
    // While the glass is on its way, both where it was and where it is going stay.
    let want = (!now.blends && !full).then(|| {
        let mut all = now.glass.clone();
        if now.moved.elapsed() < Duration::from_millis(550) { all.extend(&now.before) }
        all
    });
    if want == now.cut { return }
    now.cut = want.clone();
    // GTK has a way to do this too, but it keeps some of the shapes to itself.
    let (Some(x), Some(own), Ok(size)) = (x(), number(window), window.inner_size()) else { now.cut = None; return };
    let _ = match want {
        None => x.conn.shape_mask(SO::SET, SK::BOUNDING, own, 0, 0, NONE),
        Some(glass) => x.conn.shape_rectangles(SO::SET, SK::BOUNDING, ClipOrdering::UNSORTED, own, 0, 0, &outline(&glass, size.width as f64, size.height as f64)),
    };
    let _ = x.conn.flush();
}
/// The glass in rows. The moon is round, and the bar and its panel have soft corners, except along the screen's edge.
fn outline(glass: &[[f64; 4]], wide: f64, high: f64) -> Vec<Rectangle> {
    let mut rows = vec![];
    for r in glass {
        let (w, h) = (r[2] - r[0], r[3] - r[1]);
        let round = if (w - h).abs() < 2.0 { w / 2.0 } else { (h / 2.0).min(24.0) };
        for row in 0..h.ceil() as i32 {
            let y = row as f64 + 0.5;
            let from = |edge: f64, at_edge: bool| if at_edge || edge > round { 0.0 } else { round - (round * round - (round - edge).powi(2)).max(0.0).sqrt() };
            let inset = |side: bool| from(y, r[1] <= 1.0 || side).max(from(h - y, r[3] >= high - 1.0 || side));
            let (left, right) = (r[0] + inset(r[0] <= 1.0), r[2] - inset(r[2] >= wide - 1.0));
            rows.push(Rectangle { x: left.round() as i16, y: (r[1] as i32 + row) as i16, width: (right - left).round().max(0.0) as u16, height: 1 });
        }
    }
    rows
}
/// The number X knows Moonwalk's window by.
fn number(window: &WebviewWindow) -> Option<Window> {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    match window.window_handle().ok()?.as_raw() { RawWindowHandle::Xlib(w) => Some(w.window as Window), _ => None }
}

/// Whether Moonwalk may see and use other apps.
pub fn allowed() -> Result<(), String> {
    let wayland = std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland") || std::env::var_os("WAYLAND_DISPLAY").is_some();
    if wayland { Err("Wayland doesn’t let me use other apps. Pick Xorg when you log in to your computer.".into()) } else { Ok(()) }
}

fn language() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"].iter().filter_map(|n| std::env::var(n).ok()).find(|v| !v.is_empty()).unwrap_or_default().split('.').next().unwrap_or("").to_string()
}

pub fn portuguese() -> bool { language().to_lowercase().starts_with("pt") }

pub mod autostart {
    use std::path::PathBuf;

    fn file() -> Option<PathBuf> {
        let set = std::env::var("XDG_CONFIG_HOME").ok().filter(|v| !v.is_empty()).map(PathBuf::from);
        Some(set.or_else(|| Some(PathBuf::from(std::env::var("HOME").ok()?).join(".config")))?.join("autostart/moonwalk.desktop"))
    }

    pub fn on() -> bool { file().is_some_and(|f| f.exists()) }

    pub fn set(on: bool) -> Result<(), String> {
        let file = file().ok_or("The computer didn’t allow that.")?;
        let done = if on {
            // the one-file edition runs from a temporary folder, and says where it really is
            let me = std::env::var("APPIMAGE").map(PathBuf::from).or_else(|_| std::env::current_exe()).map_err(|e| e.to_string())?;
            std::fs::create_dir_all(file.parent().expect("it has a folder"))
                .and_then(|_| std::fs::write(&file, format!("[Desktop Entry]\nType=Application\nName=Moonwalk\nExec=\"{}\"\nTerminal=false\n", me.display())))
        } else if file.exists() { std::fs::remove_file(&file) } else { Ok(()) };
        done.map_err(|_| "The computer didn’t allow that.".into())
    }
}

// ---------- Moonwalk's cursor ----------

enum Tell { Place(i32, i32), Work(bool), Hide }

/// A click-through window with a picture in it, on its own thread and its own line to the screen.
pub struct Overlay(mpsc::Sender<Tell>);

impl Overlay {
    pub fn new() -> Self {
        let (send, hear) = mpsc::channel();
        thread::spawn(move || { let _ = show(hear); });
        Self(send)
    }
    pub fn place(&self, x: i32, y: i32) { let _ = self.0.send(Tell::Place(x, y)); }
    pub fn work(&self, tap: bool) { let _ = self.0.send(Tell::Work(tap)); }
    pub fn hide(&self) { let _ = self.0.send(Tell::Hide); }
}

/// How much bigger than usual this screen draws things.
fn scale(x: &X) -> f32 {
    let all = x.text(x.root, AtomEnum::RESOURCE_MANAGER.into()).unwrap_or_default();
    let dpi = all.lines().find_map(|l| l.strip_prefix("Xft.dpi:")).and_then(|v| v.trim().parse::<f32>().ok()).unwrap_or(96.0);
    let gdk = std::env::var("GDK_SCALE").ok().and_then(|v| v.parse::<f32>().ok()).unwrap_or(1.0);
    (dpi / 96.0).max(gdk).clamp(1.0, 4.0)
}

fn show(hear: mpsc::Receiver<Tell>) -> Result<(), Box<dyn std::error::Error>> {
    let shared = x().ok_or("no screen")?;
    let size = (SIZE as f32 * scale(shared)) as i32;
    let (conn, screen) = x11rb::connect(None)?;
    let screen = &conn.setup().roots[screen];
    let visual = screen.allowed_depths.iter().filter(|d| d.depth == 32).flat_map(|d| &d.visuals).find(|v| v.class == VisualClass::TRUE_COLOR).ok_or("no see-through windows")?.visual_id;
    let (colors, window, pen) = (conn.generate_id()?, conn.generate_id()?, conn.generate_id()?);
    conn.create_colormap(ColormapAlloc::NONE, colors, screen.root, visual)?;
    let how = CreateWindowAux::new().override_redirect(1).colormap(colors).border_pixel(0).background_pixel(0);
    conn.create_window(32, window, screen.root, 0, 0, size as u16, size as u16, 0, WindowClass::INPUT_OUTPUT, visual, &how)?;
    conn.create_gc(pen, window, &CreateGCAux::new())?;
    // It is Moonwalk's, so nobody mistakes it for the app in front. And clicks go through it.
    conn.change_property32(PropMode::REPLACE, window, shared.atoms["_NET_WM_PID"], AtomEnum::CARDINAL, &[std::process::id()])?;
    conn.shape_rectangles(SO::SET, SK::INPUT, ClipOrdering::UNSORTED, window, 0, 0, &[])?;
    let (mut motion, mut shown, mut blends) = (Motion::default(), false, true);
    loop {
        let first = if shown { hear.recv_timeout(Duration::from_millis(12)) } else { hear.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected) };
        let mut next = match first {
            Ok(tell) => Some(tell),
            Err(mpsc::RecvTimeoutError::Timeout) => None,
            Err(_) => return Ok(()),
        };
        while let Some(tell) = next {
            match tell {
                Tell::Work(tap) => motion.work(tap),
                Tell::Place(x, y) => {
                    conn.configure_window(window, &ConfigureWindowAux::new().x(x - size / 2).y(y - size / 2).stack_mode(StackMode::ABOVE))?;
                    if !shown { blends = shared.blends(); conn.map_window(window)?; shown = true }
                }
                Tell::Hide => { conn.unmap_window(window)?; shown = false; motion = Motion::default() }
            }
            next = hear.try_recv().ok();
        }
        if shown {
            let picture = paint(size, size as f32 / SIZE as f32, motion.step());
            if !blends { conn.shape_rectangles(SO::SET, SK::BOUNDING, ClipOrdering::UNSORTED, window, 0, 0, &solid_rows(&picture, size))? ; }
            conn.put_image(ImageFormat::Z_PIXMAP, window, pen, size as u16, size as u16, 0, 0, 0, 32, &picture)?;
        }
        conn.flush()?;
    }
}

/// Where nothing blends windows, the cursor is cut out along its edge instead.
fn solid_rows(picture: &[u8], size: i32) -> Vec<Rectangle> {
    let mut out = Vec::new();
    for (y, row) in picture.chunks((size * 4) as usize).enumerate() {
        let mut start = None;
        for x in 0..=size as usize {
            let solid = x < size as usize && row[x * 4 + 3] > 150;
            match (solid, start) {
                (true, None) => start = Some(x),
                (false, Some(s)) => { out.push(Rectangle { x: s as i16, y: y as i16, width: (x - s) as u16, height: 1 }); start = None }
                _ => {}
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_combinations() {
        assert_eq!(parse("Ctrl+Shift+S").unwrap(), [0xffe3, 0xffe1, 's' as u32]);
        assert_eq!(parse("f12").unwrap(), [0xffc9]);
        assert_eq!(parse("f").unwrap(), ['f' as u32]);
        assert!(parse("ctrl+banana").is_err());
        assert!(parse("").is_err());
    }

    #[test]
    fn reads_an_app() {
        let file = "[Desktop Entry]\nType=Application\nName=Files\nName[pt_BR]=Arquivos\nExec=\"/opt/my app/files\" --new %U\n[Desktop Action x]\nName=Other\nExec=no\n";
        let entry = read_entry(file, "pt_BR").unwrap();
        assert_eq!(entry.names, ["Files", "Arquivos"]);
        assert_eq!(split_command(&entry.exec), ["/opt/my app/files", "--new"]);
        assert!(read_entry(&file.replace("Exec=\"", "NoDisplay=true\nExec=\""), "").is_none());
    }

    #[test]
    fn shrinks_a_picture() {
        let two = [[0u8, 0, 0, 255], [200, 100, 50, 255]].concat();
        assert_eq!(shrink(&[two.clone(), two].concat(), 2, 2, 1, 1), [100, 50, 25, 255]);
    }
}
