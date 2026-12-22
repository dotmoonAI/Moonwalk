//! Everything that is different on each system: eyes, hands, windows, and Moonwalk's own cursor.
//! Each file here offers the same names, and the rest of Moonwalk doesn't know which one it got.

#[cfg_attr(windows, path = "windows.rs")]
#[cfg_attr(target_os = "linux", path = "linux.rs")]
#[cfg_attr(target_os = "macos", path = "mac.rs")]
mod here;
pub use here::*;

#[cfg(unix)]
pub mod vault;
