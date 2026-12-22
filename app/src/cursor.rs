//! Moonwalk's own cursor: a small crescent in a click-through window.

use std::{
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

/// How much of a pixel the crescent and its dark outline cover.
fn crescent(x: f32, y: f32, scale: f32) -> (f32, f32) {
    let circle = |cx: f32, cy: f32, r: f32| ((x - cx).powi(2) + (y - cy).powi(2)).sqrt() - r;
    let d = circle(0.46, 0.54, 0.34).max(-circle(0.62, 0.38, 0.27)) * scale;
    ((0.5 - d).clamp(0.0, 1.0), (0.5 - (d - scale * 0.035)).clamp(0.0, 1.0))
}

pub fn paint(size: i32, pressed: bool) -> Vec<u8> {
    let shrink = if pressed { 1.22 } else { 1.0 };
    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..size {
        for x in 0..size {
            let at = |v: i32| ((v as f32 + 0.5) / size as f32 - 0.5) * shrink + 0.5;
            let (fill, outline) = crescent(at(x), at(y), size as f32);
            let white = (fill * 255.0) as u8;
            let alpha = ((fill + (1.0 - fill) * outline * 0.85) * 255.0) as u8;
            out.extend([white, white, white, alpha]); // premultiplied
        }
    }
    out
}

unsafe fn show(window: HWND, size: i32, pressed: bool) {
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: size, biHeight: -size, biPlanes: 1, biBitCount: 32, ..Default::default() },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        if let Ok(bitmap) = CreateDIBSection(Some(memory), &info, DIB_RGB_COLORS, &mut bits, None, 0) {
            let pixels = paint(size, pressed);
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

const REPAINT: u32 = WM_APP + 1;

unsafe extern "system" fn handle(window: HWND, message: u32, a: WPARAM, b: LPARAM) -> LRESULT {
    unsafe {
        if message == REPAINT {
            show(window, b.0 as i32, a.0 == 1);
            return LRESULT(0);
        }
        DefWindowProcW(window, message, a, b)
    }
}

impl Cursor {
    pub fn new() -> Self {
        let size = (34 * unsafe { GetDpiForSystem() } as i32 / 96).max(34);
        let window = Arc::new(AtomicIsize::new(0));
        let slot = window.clone();
        thread::spawn(move || unsafe {
            let instance: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
            let class = WNDCLASSW { lpfnWndProc: Some(handle), hInstance: instance, lpszClassName: w!("MoonwalkCursor"), ..Default::default() };
            RegisterClassW(&class);
            let style = WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
            let Ok(made) = CreateWindowExW(style, w!("MoonwalkCursor"), w!(""), WS_POPUP, 0, 0, size, size, None, None, Some(instance), None) else { return };
            show(made, size, false);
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
        let Some(window) = self.handle() else { return };
        let size = LPARAM(self.size as isize);
        unsafe {
            let _ = PostMessageW(Some(window), REPAINT, WPARAM(1), size);
            thread::sleep(Duration::from_millis(45));
            let _ = PostMessageW(Some(window), REPAINT, WPARAM(0), size);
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
    #[test]
    fn draws_a_crescent() {
        let size = 34;
        let pixels = super::paint(size, false);
        let alpha = |x: i32, y: i32| pixels[((y * size + x) * 4 + 3) as usize];
        assert_eq!(alpha(0, 0), 0);
        assert!(alpha(9, 24) > 200, "the body is solid");
        assert!(alpha(23, 11) < 40, "the bite is empty");
        assert!(pixels.chunks(4).all(|p| p[0] <= p[3]), "premultiplied");
    }
}
