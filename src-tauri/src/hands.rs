//! What Deck does to this PC. A trait, so the tests of the server press nothing for real.

use crate::settings::{Action, is_page};
use crate::sound::{self, Devices, Sound, Way};
use crate::{keys, noah};
use serde::Serialize;
use std::path::Path;
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

/// Why a press did nothing, as the page on the phone words it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    /// The program is not where the button looks for it.
    Missing,
    /// Windows did not do it.
    Refused,
    /// There is no microphone or no speaker.
    NoDevice,
    /// The speaker or microphone was unplugged, or Windows did not take it.
    DeviceGone,
    NoahAway,
    NotInstalled,
}

impl From<noah::Trouble> for Failure {
    fn from(trouble: noah::Trouble) -> Self {
        match trouble {
            noah::Trouble::Away => Self::NoahAway,
            noah::Trouble::NotInstalled => Self::NotInstalled,
            noah::Trouble::Failed => Self::Refused,
        }
    }
}

pub type Done = Result<(), Failure>;

/// All of these may take a moment and are called where that is no problem.
pub trait Hands: Send + Sync + 'static {
    /// `past_mic` is explained in `Settings`.
    fn sound(&self, past_mic: Option<&str>) -> Sound;
    fn devices(&self) -> Devices;
    fn toggle_mic(&self, past_mic: Option<&str>) -> Done;
    /// Makes this PC use another speaker or microphone.
    fn choose(&self, way: Way, id: &str) -> Done;
    /// The microphone chosen in NOAH Microphone.
    fn chosen_mic(&self) -> Option<String>;
    fn toggle_speakers(&self) -> Done;
    fn set_volume(&self, percent: u8) -> Done;
    /// Anything but opening a NOAH program, which only NOAH can.
    fn act(&self, action: &Action) -> Done;
}

pub struct ThisPc;

impl Hands for ThisPc {
    fn sound(&self, past_mic: Option<&str>) -> Sound {
        sound::read(past_mic)
    }

    fn devices(&self) -> Devices {
        sound::devices()
    }

    fn toggle_mic(&self, past_mic: Option<&str>) -> Done {
        sound::toggle_mic(past_mic).map_err(|_| Failure::NoDevice)
    }

    fn choose(&self, way: Way, id: &str) -> Done {
        sound::choose(way, id).map_err(|_| Failure::DeviceGone)
    }

    fn chosen_mic(&self) -> Option<String> {
        sound::chosen_mic()
    }

    fn toggle_speakers(&self) -> Done {
        sound::toggle_speakers().map_err(|_| Failure::NoDevice)
    }

    fn set_volume(&self, percent: u8) -> Done {
        sound::set_volume(percent).map_err(|_| Failure::NoDevice)
    }

    fn act(&self, action: &Action) -> Done {
        let done = match action {
            Action::Keys { keys } => keys::send(keys),
            Action::Launch { path, args } => {
                let path = expand(path, |name| std::env::var(name).ok());
                if !Path::new(&path).is_file() {
                    return Err(Failure::Missing);
                }
                open(&path, args)
            }
            Action::Url { url } => is_page(url) && open(url.trim(), ""),
            // SAFETY: a call without arguments.
            Action::Lock => unsafe { LockWorkStation() }.is_ok(),
            Action::Program { .. } => false,
        };
        done.then_some(()).ok_or(Failure::Refused)
    }
}

/// Opens a file or page as a double click does, a program in its own folder.
fn open(target: &str, args: &str) -> bool {
    let folder = Path::new(target).parent().filter(|_| !is_page(target));
    let folder = folder.map(|folder| HSTRING::from(folder.as_os_str()));
    let (target, args) = (HSTRING::from(target), HSTRING::from(args));
    // SAFETY: every text ends in zero and lives until the call returns.
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target,
            &args,
            folder
                .as_ref()
                .map_or(PCWSTR::null(), |folder| PCWSTR(folder.as_ptr())),
            SW_SHOWNORMAL,
        )
    };
    // As documented: a number above 32 means it worked.
    result.0 as usize > 32
}

/// Replaces `%NAME%` with the variable's value; an unknown one stays as it is.
fn expand(text: &str, value: impl Fn(&str) -> Option<String>) -> String {
    let mut parts = text.split('%');
    let mut all = parts.next().unwrap_or_default().to_string();
    let mut may_be_name = true;
    let mut parts = parts.peekable();
    while let Some(part) = parts.next() {
        let found = (may_be_name && parts.peek().is_some())
            .then(|| value(part))
            .flatten();
        match found {
            Some(value) => {
                all.push_str(&value);
                may_be_name = false;
            }
            None => {
                if may_be_name {
                    all.push('%');
                }
                all.push_str(part);
                may_be_name = true;
            }
        }
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variables_in_a_path_are_replaced() {
        let value = |name: &str| (name == "HOME").then(|| r"C:\me".to_string());
        for (text, wanted) in [
            (r"%HOME%\a.exe", r"C:\me\a.exe"),
            (r"C:\100%\a.exe", r"C:\100%\a.exe"),
            (r"%NOPE%\%HOME%", r"%NOPE%\C:\me"),
            (r"%HOME%%HOME%", r"C:\meC:\me"),
            ("plain", "plain"),
            ("", ""),
        ] {
            assert_eq!(expand(text, value), wanted, "{text}");
        }
    }

    #[test]
    fn a_program_that_is_not_there_is_missing() {
        let action = Action::Launch {
            path: r"C:\no\such\program.exe".into(),
            args: String::new(),
        };
        assert_eq!(ThisPc.act(&action), Err(Failure::Missing));
        let page = Action::Url {
            url: "file:///C:/Windows/System32/calc.exe".into(),
        };
        assert_eq!(ThisPc.act(&page), Err(Failure::Refused));
    }
}
