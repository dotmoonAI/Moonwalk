//! Moonwalk's own cursor, in a click-through window. While it thinks it is the logo. To work, it
//! turns and grows a point. The same shape as on the website.

use crate::os;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

const TRAVEL: Duration = Duration::from_millis(170);
/// How big its picture is, on a screen that isn't scaled.
pub const SIZE: i32 = 84;

pub struct Cursor {
    overlay: os::Overlay,
    at: (i32, i32),
    shown: bool,
    pub stop: Arc<AtomicBool>,
}

// The logo: a disc of radius 1, a round bite out of it, and rounded horns.
const BITE: (f32, f32) = (0.369_344_16, -0.387_578_92);
const BITE_RADIUS: f32 = 0.827_89;
const HORN: f32 = 0.102_340_74;

/// The cursor at one moment. `point` runs from 0, the logo, to 1, the arrow.
#[derive(Clone, Copy, Default)]
pub struct Look {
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
pub fn paint(size: i32, dpi: f32, look: Look) -> Vec<u8> {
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

/// How it moves from one look to the next.
#[derive(Default)]
pub struct Motion {
    look: Look,
    worked: Option<Instant>,
    tapped: Option<Instant>,
    drawn: Option<Instant>,
}

impl Motion {
    pub fn work(&mut self, tap: bool) {
        self.worked = Some(Instant::now());
        if tap { self.tapped = self.worked }
    }

    pub fn step(&mut self) -> Look {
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

impl Cursor {
    pub fn new() -> Self {
        Self { overlay: os::Overlay::new(), at: (0, 0), shown: false, stop: Arc::default() }
    }

    /// Glides to a point. Starts from the notch the first time.
    pub fn go(&mut self, to: (i32, i32)) {
        if !self.shown {
            self.shown = true;
            self.at = (os::middle(), 20);
        }
        self.overlay.work(false);
        let (from, started) = (self.at, Instant::now());
        loop {
            let t = (started.elapsed().as_secs_f32() / TRAVEL.as_secs_f32()).min(1.0);
            let e = 1.0 - (1.0 - t).powi(3);
            // a slight arc, so it feels thrown and not dragged
            let lift = (t * std::f32::consts::PI).sin() * ((to.0 - from.0).abs().min(500) as f32) * -0.06;
            self.at = (from.0 + ((to.0 - from.0) as f32 * e) as i32, from.1 + ((to.1 - from.1) as f32 * e + lift) as i32);
            self.overlay.place(self.at.0, self.at.1);
            if t >= 1.0 || self.stop.load(Ordering::Relaxed) {
                break;
            }
            thread::sleep(Duration::from_millis(7));
        }
    }

    /// Goes along with the mouse while that drags something.
    pub fn along(&mut self, to: (i32, i32)) {
        self.at = to;
        self.overlay.place(to.0, to.1);
        self.overlay.work(false);
    }

    pub fn press(&self) { self.overlay.work(true) }

    pub fn hide(&mut self) {
        self.shown = false;
        self.overlay.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_the_logo_then_an_arrow() {
        let size = SIZE;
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
