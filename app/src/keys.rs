//! Typing and key combinations.

use windows::Win32::UI::Input::KeyboardAndMouse::*;

fn key(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, ..Default::default() } } }
}

fn send(inputs: &[INPUT]) {
    unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
}

pub fn tap(vk: VIRTUAL_KEY) {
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

pub fn parse(combo: &str) -> Result<Vec<VIRTUAL_KEY>, String> {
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
}
