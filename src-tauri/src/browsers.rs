//! Browsers stop drawing a window that lies wholly behind others, and a video in it stands still on the panel. A rule
//! that Chromium has for this lets them go on. Rules are for everyone who uses this PC, so Windows asks first.

use crate::hands;
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
use windows::Win32::UI::Shell::{SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
use windows::core::{HSTRING, PCWSTR, w};
use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE};

/// What the program is started with, as an administrator, to do nothing but set the rule or take it back.
pub const ON: &str = "--browsers-draw";
pub const OFF: &str = "--browsers-rest";

const RULE: &str = "WindowOcclusionEnabled";
/// The file of each browser, and where its rules are.
const BROWSERS: [(&str, &str); 3] = [
    ("msedge.exe", r"SOFTWARE\Policies\Microsoft\Edge"),
    ("chrome.exe", r"SOFTWARE\Policies\Google\Chrome"),
    ("brave.exe", r"SOFTWARE\Policies\BraveSoftware\Brave"),
];

fn is_here(file: &str) -> bool {
    let path = format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{file}");
    [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER]
        .into_iter()
        .any(|root| RegKey::predef(root).open_subkey(&path).is_ok())
}

/// Whether all of them go on drawing; none where there is no browser that knows the rule.
pub fn go_on() -> Option<bool> {
    let mut here = (BROWSERS.iter())
        .filter(|(file, _)| is_here(file))
        .peekable();
    here.peek()?;
    Some(here.all(|(_, rules)| rule(&RegKey::predef(HKEY_LOCAL_MACHINE), rules) == Some(0)))
}

fn rule(root: &RegKey, rules: &str) -> Option<u32> {
    root.open_subkey(rules).ok()?.get_value(RULE).ok()
}

/// For a start with `ON` or `OFF`, before there is anything else of the program. True if it was one.
pub fn set_here(mut args: impl Iterator<Item = String>) -> Option<bool> {
    let on = args.find_map(|arg| match arg.as_str() {
        ON => Some(true),
        OFF => Some(false),
        _ => None,
    })?;
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    let here = BROWSERS.iter().filter(|(file, _)| !on || is_here(file));
    Some(here.fold(true, |all, (_, rules)| set(&root, rules, on).is_ok() && all))
}

fn set(root: &RegKey, rules: &str, on: bool) -> std::io::Result<()> {
    if on {
        return root.create_subkey(rules)?.0.set_value(RULE, &0u32);
    }
    // One that somebody else set to something else is not ours.
    if rule(root, rules) != Some(0) {
        return Ok(());
    }
    let key = root.open_subkey_with_flags(rules, KEY_READ | KEY_WRITE)?;
    key.delete_value(RULE)?;
    // A browser says it is managed for as long as there is a place for rules.
    let empty = key.enum_values().next().is_none() && key.enum_keys().next().is_none();
    drop(key);
    match empty {
        true => root.delete_subkey(rules),
        false => Ok(()),
    }
}

/// Has Windows ask the user, and waits for what comes of it.
pub fn ask(on: bool) -> bool {
    hands::let_forward();
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let (exe, args) = (
        HSTRING::from(exe.as_os_str()),
        HSTRING::from(if on { ON } else { OFF }),
    );
    let mut start = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: w!("runas"),
        lpFile: PCWSTR(exe.as_ptr()),
        lpParameters: PCWSTR(args.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    // SAFETY: the texts live until the call returns, and the handle is closed once, after its last use.
    unsafe {
        if ShellExecuteExW(&mut start).is_err() || start.hProcess.is_invalid() {
            return false;
        }
        let mut code = 1;
        let ended = WaitForSingleObject(start.hProcess, 20_000) == WAIT_OBJECT_0
            && GetExitCodeProcess(start.hProcess, &mut code).is_ok();
        let _ = CloseHandle(start.hProcess);
        ended && code == 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rule_goes_without_a_trace_and_leaves_others_alone() {
        let place = format!(r"Software\noah-deck-test-{}", std::process::id());
        let (root, _) = (RegKey::predef(HKEY_CURRENT_USER).create_subkey(&place)).unwrap();
        set(&root, r"Browser\One", true).unwrap();
        assert_eq!(rule(&root, r"Browser\One"), Some(0));
        set(&root, r"Browser\One", false).unwrap();
        assert!(root.open_subkey(r"Browser\One").is_err());
        // Nothing to take back.
        set(&root, r"Browser\One", false).unwrap();

        let (two, _) = root.create_subkey(r"Browser\Two").unwrap();
        two.set_value("Other", &7u32).unwrap();
        set(&root, r"Browser\Two", true).unwrap();
        set(&root, r"Browser\Two", false).unwrap();
        assert_eq!(rule(&root, r"Browser\Two"), None);
        assert_eq!(two.get_value::<u32, _>("Other").unwrap(), 7);
        two.set_value(RULE, &1u32).unwrap();
        set(&root, r"Browser\Two", false).unwrap();
        assert_eq!(rule(&root, r"Browser\Two"), Some(1));
        drop((two, root));
        (RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(&place)).unwrap();
    }

    #[test]
    fn only_a_start_for_it_sets_the_rule() {
        let args = ["deck.exe", "--hidden"].map(String::from);
        assert_eq!(set_here(args.into_iter()), None);
    }
}
