//! Moonwalk's own cursor, in a click-through window. While it thinks it is the logo. To work, it
//! turns and grows a point. The same shape as on the website.

use std::{
    cell::RefCell,
    sync::atomic::{AtomicBool, AtomicIsize, Ordering},
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
use windows::{
    core::w,
    Win32::{
        Foundation::*,
        Graphics::Gdi::*,
        System::LibraryLoader::GetModuleHandleW,
        UI::{HiDpi::GetDpiForSystem, WindowsAndMessaging::*},
    },
};

const TRAVEL: Duration = Duration::from_millis(170);

pub struct Cursor {
    window: Arc<AtomicIsize>,
    size: i32,
    at: POINT,
    shown: bool,
    pub stop: Arc<AtomicBool>,
}

// The logo: a disc of radius 1, a round bite out of it, and rounded horns.
const BITE: (f32, f32) = (0.369_344_16, -0.387_578_92);
const BITE_RADIUS: f32 = 0.827_89;
const HORN: f32 = 0.102_340_74;

/// The cursor at one moment. `point` runs from 0, the logo, to 1, the arrow.
#[derive(Clone, Copy, Default)]
struct Look {
    point: f32,
    /// How far the ring around a click has spread, from 0 to 1. Zero means no ring.
    ring: f32,
}

/// Distance from the edge, negative inside, in units of the disc's radius.
/// The shape lies along the x axis with its tip towards minus x and the middle of the disc at zero.
fn edge(x: f32, y: f32, stretch: f32) -> f32 {
    let y = y.abs();
    // the disc and the tip, with a tight skin around both
    let tip = stretch * (1.0 - HORN);
    let b = (1.0 - HORN) / tip;
    let a = (1.0 - b * b).sqrt();
    let (across, along) = (y, -x);
    let k = -b * across + a * along;
    let body = if k < 0.0 {
        across.hypot(along) - 1.0
    } else if k > a * tip {
        across.hypot(along - tip) - HORN
    } else {
        a * across + b * along - 1.0
    };
    // the bite, and the horns it leaves
    let bite = BITE.0.hypot(BITE.1);
    let (inner, outer) = (1.0 - HORN, BITE_RADIUS + HORN);
    let hx = (inner * inner - outer * outer + bite * bite) / (2.0 * bite);
    let hy = (inner * inner - hx * hx).sqrt();
    let (qx, qy) = (x - hx, y - hy);
    let past_disc = hx * qy - hy * qx <= 0.0;
    let past_bite = (bite - hx) * qy + hy * qx >= 0.0;
    if past_disc && past_bite && qx > 0.0 || past_disc && past_bite && qy > 0.0 {
        return qx.hypot(qy) - HORN;
    }
    body.max(BITE_RADIUS - (x - bite).hypot(y))
}

/// Premultiplied BGRA. The spot the cursor points at is the middle of the picture.
fn paint(size: i32, dpi: f32, look: Look) -> Vec<u8> {
    let point = look.point;
    let stretch = 1.0001 + 1.02 * point;
    let rest = BITE.1.atan2(BITE.0);
    let (sin, cos) = (rest + (1.02 - rest) * point).sin_cos();
    let r = dpi * 11.0 * (1.15 - 0.15 * point) * if look.ring > 0.0 && look.ring < 0.35 { 0.9 } else { 1.0 };
    let middle = stretch * (1.0 - HORN) + HORN - (1.0 - point);
    let distance = |x: f32, y: f32| edge((x * cos + y * sin) / r - middle, (y * cos - x * sin) / r, stretch) * r;
    let ring = (5.0 + 28.0 * (1.0 - (1.0 - look.ring).powi(3))) * dpi;
    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for row in 0..size {
        for column in 0..size {
            let (x, y) = ((column - size / 2) as f32 + 0.5, (row - size / 2) as f32 + 0.5);
            let d = distance(x, y);
            let fill = (0.5 - d).clamp(0.0, 1.0);
            let outline = (0.5 - (d - 0.8 * dpi)).clamp(0.0, 1.0);
            let shadow = 0.42 * (1.0 - distance(x, y - 3.0 * dpi) / (8.0 * dpi)).clamp(0.0, 1.0).powi(2);
            let tap = if look.ring > 0.0 { (0.5 + dpi - (x.hypot(y) - ring).abs()).clamp(0.0, 1.0) * (1.0 - look.ring) * 0.8 } else { 0.0 };
            let white = fill.max(tap);
            let alpha = white + (1.0 - white) * outline.max(shadow);
            let white = (white * 255.0) as u8;
            out.extend([white, white, white, (alpha * 255.0) as u8]);
        }
    }
    out
}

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
            let pixels = paint(size, size as f32 / SIZE_AT_96 as f32, look);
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

const SIZE_AT_96: i32 = 84;
const WORK: u32 = WM_APP + 1;
const TAP: u32 = WM_APP + 2;

/// Lives on the window's own thread, so growing a point never slows the work down.
#[derive(Default)]
struct Motion {
    look: Look,
    worked: Option<Instant>,
    tapped: Option<Instant>,
    drawn: Option<Instant>,
}

impl Motion {
    fn step(&mut self) -> Look {
        let now = Instant::now();
        let dt = self.drawn.replace(now).map_or(0.0, |t| (now - t).as_secs_f32().min(0.05));
        let working = self.worked.is_some_and(|t| now - t < Duration::from_millis(900));
        let speed = if working { 22.0 } else { 9.0 };
        self.look.point += (f32::from(working) - self.look.point) * (1.0 - (-speed * dt).exp());
        self.look.ring = self.tapped.map_or(0.0, |t| (now - t).as_secs_f32() / 0.45);
        if self.look.ring >= 1.0 {
            self.tapped = None;
            self.look.ring = 0.0;
        }
        self.look
    }
}

thread_local!(static MOTION: RefCell<Motion> = RefCell::default());

unsafe extern "system" fn handle(window: HWND, message: u32, a: WPARAM, b: LPARAM) -> LRESULT {
    unsafe {
        match message {
            WORK | TAP => {
                MOTION.with_borrow_mut(|m| {
                    m.worked = Some(Instant::now());
                    if message == TAP { m.tapped = m.worked }
                });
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

impl Cursor {
    pub fn new() -> Self {
        let size = (SIZE_AT_96 * unsafe { GetDpiForSystem() } as i32 / 96).max(SIZE_AT_96);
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
        Self { window, size, at: POINT::default(), shown: false, stop: Arc::default() }
    }

    fn handle(&self) -> Option<HWND> {
        let raw = self.window.load(Ordering::Acquire);
        (raw != 0).then_some(HWND(raw as *mut _))
    }

    fn place(&mut self, p: POINT) {
        self.at = p;
        let Some(window) = self.handle() else { return };
        let half = self.size / 2;
        let _ = unsafe { SetWindowPos(window, Some(HWND_TOPMOST), p.x - half, p.y - half, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS) };
    }

    /// Glides to a point. Starts from the notch the first time.
    pub fn go(&mut self, to: POINT) {
        if !self.shown {
            self.shown = true;
            self.at = POINT { x: unsafe { GetSystemMetrics(SM_CXSCREEN) } / 2, y: 20 };
        }
        self.tell(WORK);
        let (from, started) = (self.at, Instant::now());
        loop {
            let t = (started.elapsed().as_secs_f32() / TRAVEL.as_secs_f32()).min(1.0);
            let e = 1.0 - (1.0 - t).powi(3);
            // a slight arc, so it feels thrown and not dragged
            let lift = (t * std::f32::consts::PI).sin() * ((to.x - from.x).abs().min(500) as f32) * -0.06;
            self.place(POINT { x: from.x + ((to.x - from.x) as f32 * e) as i32, y: from.y + ((to.y - from.y) as f32 * e + lift) as i32 });
            if t >= 1.0 || self.stop.load(Ordering::Relaxed) {
                break;
            }
            thread::sleep(Duration::from_millis(7));
        }
    }

    pub fn press(&self) {
        self.tell(TAP);
    }

    fn tell(&self, message: u32) {
        if let Some(window) = self.handle() {
            let _ = unsafe { PostMessageW(Some(window), message, WPARAM(0), LPARAM(0)) };
        }
    }

    pub fn hide(&mut self) {
        self.shown = false;
        if let Some(window) = self.handle() {
            let _ = unsafe { ShowWindowAsync(window, SW_HIDE) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_the_logo_then_an_arrow() {
        let size = SIZE_AT_96;
        let alpha = |look: Look, x: i32, y: i32| paint(size, 1.0, look)[(((y + size / 2) * size + x + size / 2) * 4) as usize];
        let (moon, arrow) = (Look::default(), Look { point: 1.0, ring: 0.0 });
        assert!(alpha(moon, -7, 7) > 250, "the moon's body is solid");
        assert!(alpha(moon, 5, -5) < 5, "and its bite is empty");
        assert!(alpha(arrow, 1, 2) > 200, "the arrow's tip is on the spot");
        assert!(alpha(arrow, -3, -3) < 5, "with nothing past it");
        assert!(alpha(arrow, 5, 13) > 250, "and a body behind it");
        assert!(paint(size, 1.0, Look { point: 0.5, ring: 0.5 }).chunks(4).all(|p| p[0] <= p[3]), "premultiplied");
        if let Ok(folder) = std::env::var("PICTURES") {
            for (i, look) in [moon, Look { point: 0.5, ring: 0.0 }, arrow, Look { point: 1.0, ring: 0.4 }].into_iter().enumerate() {
                std::fs::write(format!("{folder}/{i}.bgra"), paint(size * 4, 4.0, look)).unwrap();
            }
        }
    }
}
