//! What Deck does to this PC. A trait, so the tests of the server press nothing for real.

use crate::notices::{self, Notice};
use crate::programs::{self, Program, Trouble};
use crate::settings::{Action, Power, is_page};
use crate::sound::{self, Devices, Sound, Way};
use crate::{brightness, keys};
use noah_kit::apps;
use noah_kit::windows_open::{self, Window};
use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::path::Path;
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::Power::SetSuspendState;
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::System::Threading::CREATE_NO_WINDOW;
use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_MOUSE, SendInput};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    ASFW_ANY, AllowSetForegroundWindow, HWND_BROADCAST, PostMessageW, SC_MONITORPOWER,
    SW_SHOWNORMAL, WM_SYSCOMMAND,
};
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
    NotInstalled,
    /// The screen does not let itself be told how bright to be.
    NoScreen,
    WindowGone,
}

impl From<Trouble> for Failure {
    fn from(trouble: Trouble) -> Self {
        match trouble {
            Trouble::NotInstalled => Self::NotInstalled,
            Trouble::Failed => Self::Refused,
        }
    }
}

/// What can be done with a notification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Act {
    /// Opens the program it is from, and puts it away.
    Open,
    Dismiss,
}

pub type Done = Result<(), Failure>;

/// All of these may take a moment and are called where that is no problem.
pub trait Hands: Send + Sync + 'static {
    /// `past_mic` is explained in `Settings`, and the others in `sound::read`.
    fn sound(&self, past_mic: Option<&str>, mics: &[String], speakers: &[String]) -> Sound;
    fn devices(&self) -> Devices;
    fn toggle_mic(&self, past_mic: Option<&str>) -> Done;
    fn toggle_this_mic(&self, id: &str) -> Done;
    /// Makes this PC use another speaker or microphone.
    fn choose(&self, way: Way, id: &str) -> Done;
    /// The microphone chosen in NOAH Microphone.
    fn chosen_mic(&self) -> Option<String>;
    /// Of one speaker by its id, or of the one in use.
    fn toggle_speakers(&self, of: Option<&str>) -> Done;
    fn set_volume(&self, of: Option<&str>, percent: u8) -> Done;
    /// Percent; none where the screen cannot be told.
    fn brightness(&self) -> Option<u8>;
    fn set_brightness(&self, percent: u8) -> Done;
    fn windows(&self) -> Vec<Window>;
    /// Brings a window up, or puts it away if it is in front.
    fn turn_to(&self, window: &str) -> Done;
    fn act(&self, action: &Action) -> Done;
    /// NOAH's programs that are installed.
    fn programs(&self) -> Vec<Program>;
    /// Opens one of them, without its window if only what it knows is wanted.
    fn open(&self, program: &str, hidden: bool) -> Done;
    /// The newest first; none at all where Windows does not let programs read them.
    fn notices(&self) -> Option<Vec<Notice>>;
    fn notice(&self, id: u32, act: Act) -> Done;
    /// The picture of a program by its path, as PNG.
    fn logo(&self, path: &str) -> Option<Vec<u8>>;
}

pub struct ThisPc;

/// Why a speaker did not do it: that very one is gone, or there is none.
fn silent(of: Option<&str>) -> Failure {
    match of {
        Some(_) => Failure::DeviceGone,
        None => Failure::NoDevice,
    }
}

impl Hands for ThisPc {
    fn sound(&self, past_mic: Option<&str>, mics: &[String], speakers: &[String]) -> Sound {
        sound::read(past_mic, mics, speakers)
    }

    fn devices(&self) -> Devices {
        sound::devices()
    }

    fn toggle_mic(&self, past_mic: Option<&str>) -> Done {
        sound::toggle_mic(past_mic).map_err(|_| Failure::NoDevice)
    }

    fn toggle_this_mic(&self, id: &str) -> Done {
        sound::toggle_this_mic(id).map_err(|_| Failure::DeviceGone)
    }

    fn choose(&self, way: Way, id: &str) -> Done {
        sound::choose(way, id).map_err(|_| Failure::DeviceGone)
    }

    fn chosen_mic(&self) -> Option<String> {
        sound::chosen_mic()
    }

    fn toggle_speakers(&self, of: Option<&str>) -> Done {
        sound::toggle_speakers(of).map_err(|_| silent(of))
    }

    fn set_volume(&self, of: Option<&str>, percent: u8) -> Done {
        sound::set_volume(of, percent).map_err(|_| silent(of))
    }

    fn brightness(&self) -> Option<u8> {
        brightness::read()
    }

    fn set_brightness(&self, percent: u8) -> Done {
        brightness::set(percent).map_err(|_| Failure::NoScreen)
    }

    fn windows(&self) -> Vec<Window> {
        windows_open::list()
    }

    fn turn_to(&self, window: &str) -> Done {
        let_forward();
        windows_open::turn_to(window)
            .then_some(())
            .ok_or(Failure::WindowGone)
    }

    fn act(&self, action: &Action) -> Done {
        let done = match action {
            Action::Keys { keys } => keys::send(keys),
            Action::Launch { path, args } => {
                let path = with_variables(path);
                if !apps::is_there(&path) {
                    return Err(Failure::Missing);
                }
                open(&path, args)
            }
            Action::Url { url } => is_page(url) && open(url.trim(), ""),
            // SAFETY: a call without arguments.
            Action::Lock => unsafe { LockWorkStation() }.is_ok(),
            Action::Power { what } => power(*what),
            Action::Program { id } => return self.open(id, false),
        };
        done.then_some(()).ok_or(Failure::Refused)
    }

    fn programs(&self) -> Vec<Program> {
        programs::list()
    }

    fn open(&self, program: &str, hidden: bool) -> Done {
        if !hidden {
            let_forward();
        }
        programs::open(program, hidden).map_err(Failure::from)
    }

    fn notices(&self) -> Option<Vec<Notice>> {
        notices::read()
    }

    fn notice(&self, id: u32, act: Act) -> Done {
        let opened = act == Act::Dismiss
            || notices::from(id).is_some_and(|known_as| open(&apps::app(&known_as), ""));
        let dismissed = notices::dismiss(id);
        (opened && dismissed).then_some(()).ok_or(Failure::Refused)
    }

    fn logo(&self, path: &str) -> Option<Vec<u8>> {
        apps::draw(&with_variables(path))
    }
}

/// Programs are asked to close, so that none loses what is not saved yet.
fn power(what: Power) -> bool {
    let shutdown = |how: &str| {
        let folder = std::env::var_os("SystemRoot").unwrap_or_default();
        std::process::Command::new(Path::new(&folder).join(r"System32\shutdown.exe"))
            .args([how, "/t", "0"])
            .creation_flags(CREATE_NO_WINDOW.0)
            .status()
            .is_ok_and(|status| status.success())
    };
    match what {
        // SAFETY: a message that nobody has to answer; 2 is off.
        Power::ScreenOff => unsafe {
            PostMessageW(
                Some(HWND_BROADCAST),
                WM_SYSCOMMAND,
                WPARAM(SC_MONITORPOWER as usize),
                LPARAM(2),
            )
        }
        .is_ok(),
        Power::Sleep => {
            // It only returns when the PC wakes up again, and the phone should not wait for that.
            std::thread::spawn(|| {
                // SAFETY: a plain call.
                unsafe { SetSuspendState(false, false, false) }
            });
            true
        }
        Power::Restart => shutdown("/r"),
        Power::ShutDown => shutdown("/s"),
    }
}

/// What a phone opens has to come to the front, although the user last touched something else. Windows lets a program
/// pass that on only if the last input came from it: this one moves the mouse by nothing.
pub fn let_forward() {
    let nothing = INPUT {
        r#type: INPUT_MOUSE,
        ..Default::default()
    };
    // SAFETY: plain calls; the input lives until the first one returns.
    unsafe {
        SendInput(&[nothing], size_of::<INPUT>() as i32);
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

/// Opens a file, a page or a program of the Start menu as a double click does, a file in its own folder.
fn open(target: &str, args: &str) -> bool {
    let_forward();
    let folder = Path::new(target).parent().filter(|folder| folder.is_dir());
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

/// Opens a page of Windows' settings.
pub fn open_settings(page: &str) {
    open(&format!("ms-settings:{page}"), "");
}

fn with_variables(path: &str) -> String {
    expand(path.trim(), |name| std::env::var(name).ok())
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
        let action = Action::Launch {
            path: apps::app("no such program"),
            args: String::new(),
        };
        assert_eq!(ThisPc.act(&action), Err(Failure::Missing));
        let action = Action::Program { id: "none".into() };
        assert_eq!(ThisPc.act(&action), Err(Failure::NotInstalled));
        let page = Action::Url {
            url: "file:///C:/Windows/System32/calc.exe".into(),
        };
        assert_eq!(ThisPc.act(&page), Err(Failure::Refused));
    }
}
