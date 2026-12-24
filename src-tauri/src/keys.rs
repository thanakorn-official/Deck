//! Key presses, written by the place of the key as browsers name it: `Alt+Shift+KeyV`, `MediaPlayPause`.

use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC, MapVirtualKeyW, SendInput, VIRTUAL_KEY,
};

/// (key, whether it is one of the keys Windows calls extended)
type Key = (u16, bool);

fn key(name: &str) -> Option<Key> {
    let one = |prefix: &str| {
        let rest = name.strip_prefix(prefix)?.as_bytes();
        (rest.len() == 1).then(|| rest[0])
    };
    if let Some(letter) = one("Key").filter(u8::is_ascii_uppercase) {
        return Some((letter.into(), false));
    }
    if let Some(digit) = one("Digit").filter(u8::is_ascii_digit) {
        return Some((digit.into(), false));
    }
    if let Some(digit) = one("Numpad").filter(u8::is_ascii_digit) {
        return Some((0x60 + u16::from(digit - b'0'), false));
    }
    if let Some(number) = name.strip_prefix('F').and_then(|n| n.parse::<u16>().ok()) {
        return (1..=24).contains(&number).then_some((0x6F + number, false));
    }
    Some(match name {
        "Ctrl" => (0x11, false),
        "Shift" => (0x10, false),
        "Alt" => (0x12, false),
        "Super" => (0x5B, true),
        "Enter" => (0x0D, false),
        "Escape" => (0x1B, false),
        "Tab" => (0x09, false),
        "Space" => (0x20, false),
        "Backspace" => (0x08, false),
        "Delete" => (0x2E, true),
        "Insert" => (0x2D, true),
        "Home" => (0x24, true),
        "End" => (0x23, true),
        "PageUp" => (0x21, true),
        "PageDown" => (0x22, true),
        "ArrowLeft" => (0x25, true),
        "ArrowUp" => (0x26, true),
        "ArrowRight" => (0x27, true),
        "ArrowDown" => (0x28, true),
        "PrintScreen" => (0x2C, true),
        "Semicolon" => (0xBA, false),
        "Equal" => (0xBB, false),
        "Comma" => (0xBC, false),
        "Minus" => (0xBD, false),
        "Period" => (0xBE, false),
        "Slash" => (0xBF, false),
        "Backquote" => (0xC0, false),
        "BracketLeft" => (0xDB, false),
        "Backslash" => (0xDC, false),
        "BracketRight" => (0xDD, false),
        "Quote" => (0xDE, false),
        "NumpadMultiply" => (0x6A, false),
        "NumpadAdd" => (0x6B, false),
        "NumpadSubtract" => (0x6D, false),
        "NumpadDecimal" => (0x6E, false),
        "NumpadDivide" => (0x6F, true),
        "NumpadEnter" => (0x0D, true),
        "MediaTrackNext" => (0xB0, true),
        "MediaTrackPrevious" => (0xB1, true),
        "MediaStop" => (0xB2, true),
        "MediaPlayPause" => (0xB3, true),
        _ => return None,
    })
}

fn parse(keys: &str) -> Option<Vec<Key>> {
    keys.split('+').map(key).collect()
}

/// Whether every key is known.
pub fn are_known(keys: &str) -> bool {
    parse(keys).is_some()
}

/// Presses the keys in order and lets go in the opposite order. False when Windows did not take them,
/// as while a program that runs as administrator is in front.
pub fn send(keys: &str) -> bool {
    let Some(keys) = parse(keys) else {
        return false;
    };
    let event = |&(key, extended): &Key, up: bool| {
        let mut flags = KEYBD_EVENT_FLAGS(0);
        if extended {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        if up {
            flags |= KEYEVENTF_KEYUP;
        }
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: VIRTUAL_KEY(key),
                    // SAFETY: a lookup without side effects.
                    wScan: unsafe { MapVirtualKeyW(key.into(), MAPVK_VK_TO_VSC) } as u16,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        }
    };
    let events: Vec<_> = (keys.iter().map(|key| event(key, false)))
        .chain(keys.iter().rev().map(|key| event(key, true)))
        .collect();
    // SAFETY: the events are whole and their size is given.
    let taken = unsafe { SendInput(&events, size_of::<INPUT>() as i32) };
    taken as usize == events.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_known_by_their_place() {
        assert_eq!(
            parse("Ctrl+Shift+KeyM"),
            Some(vec![(0x11, false), (0x10, false), (0x4D, false)])
        );
        assert_eq!(
            parse("Super+PrintScreen"),
            Some(vec![(0x5B, true), (0x2C, true)])
        );
        assert_eq!(parse("F24"), Some(vec![(0x87, false)]));
        assert_eq!(parse("Numpad7"), Some(vec![(0x67, false)]));
        for wrong in ["", "Ctrl+", "F25", "F0", "KeyAB", "Keya", "Digit", "nope"] {
            assert!(!are_known(wrong), "{wrong}");
        }
    }
}
