//! Windows' own Do not disturb, for as long as a device shows the notifications instead. What Deck turned on it turns
//! off again, also after it was ended by force, and it never goes against what the user does to it meanwhile.

use crate::deck::Deck;
use crate::lock;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
};
use windows::core::{GUID, HRESULT, HSTRING, PCWSTR, PWSTR, Result};
use winreg::RegKey;
use winreg::enums::HKEY_CURRENT_USER;

/// What the program is started with to do nothing but turn Do not disturb off.
pub const OVER: &str = "--quiet-over";
/// What Windows starts once, when the user signs in the next time.
const RUN_ONCE: &str = r"Software\Microsoft\Windows\CurrentVersion\RunOnce";
const ENTRY: &str = "NOAH Deck quiet";

const LOUD: &str = "Microsoft.QuietHoursProfile.Unrestricted";
/// Do not disturb as its switch in Windows turns it on.
const QUIET: &str = "Microsoft.QuietHoursProfile.PriorityOnly";

const LOOK_EVERY: Duration = Duration::from_secs(2);
/// A device that loads its page anew is back by then.
const PATIENCE: Duration = Duration::from_secs(10);

/// The settings of Do not disturb. Microsoft does not document them, but they have been the same since Windows 10.
const SETTINGS: GUID = GUID::from_u128(0xf53321fa_34f8_4b7f_b9a3_361877cb94cf);
#[windows_core::interface("6bff4732-81ec-4ffb-ae67-b6c1bc29631f")]
unsafe trait IQuietHoursSettings: windows_core::IUnknown {
    fn get_user_selected_profile(&self, profile: *mut PWSTR) -> HRESULT;
    fn put_user_selected_profile(&self, profile: PCWSTR) -> HRESULT;
}

/// The bell of this PC. A trait, so that the tests leave the real one alone.
pub trait Bell {
    fn is_quiet(&self) -> Option<bool>;
    fn hush(&self, on: bool) -> bool;
}

pub struct ThisBell;

fn settings() -> Result<IQuietHoursSettings> {
    // SAFETY: plain COM calls. Setting COM up again on a thread that has it changes nothing.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        CoCreateInstance(&SETTINGS, None, CLSCTX_ALL)
    }
}

fn profile() -> Result<String> {
    let settings = settings()?;
    let mut text = PWSTR::null();
    // SAFETY: a call on a live interface of this thread; the text is ours to free, after it was copied.
    unsafe {
        settings.get_user_selected_profile(&mut text).ok()?;
        let copy = text.to_string();
        CoTaskMemFree(Some(text.0.cast()));
        Ok(copy?)
    }
}

impl Bell for ThisBell {
    fn is_quiet(&self) -> Option<bool> {
        profile().ok().map(|profile| profile != LOUD)
    }

    fn hush(&self, on: bool) -> bool {
        let wanted = HSTRING::from(if on { QUIET } else { LOUD });
        // SAFETY: a call on a live interface of this thread, with a text that lives until it returns.
        let set = settings()
            .map(|settings| unsafe { settings.put_user_selected_profile(PCWSTR(wanted.as_ptr())) });
        set.is_ok_and(|set| set.is_ok())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Turn {
    /// As the user has it.
    Theirs,
    /// Deck turned it on.
    Ours,
    /// The user has it on, or turned it off after Deck had turned it on. Deck leaves it alone until no device looks.
    Kept,
}

pub struct Quiet {
    /// Is there while Deck has it turned on.
    mark: PathBuf,
    turn: Mutex<Turn>,
}

impl Quiet {
    pub fn new(mark: PathBuf) -> Self {
        let turn = if mark.exists() {
            Turn::Ours
        } else {
            Turn::Theirs
        };
        Self {
            mark,
            turn: Mutex::new(turn),
        }
    }

    /// `wanted` is whether the notifications are to be seen on a device and not here.
    pub fn keep(&self, bell: &impl Bell, wanted: bool) {
        let mut turn = lock(&self.turn);
        *turn = match (*turn, wanted) {
            (Turn::Theirs, true) => match bell.is_quiet() {
                Some(false) => {
                    // The mark comes first: without it nobody would turn it off again.
                    if std::fs::write(&self.mark, "").is_ok() && bell.hush(true) {
                        Turn::Ours
                    } else {
                        let _ = std::fs::remove_file(&self.mark);
                        Turn::Kept
                    }
                }
                _ => Turn::Kept,
            },
            (Turn::Ours, true) if bell.is_quiet() == Some(false) => {
                let _ = std::fs::remove_file(&self.mark);
                Turn::Kept
            }
            (Turn::Ours, false) => {
                if bell.is_quiet() == Some(true) && !bell.hush(false) {
                    // Tried again the next time.
                    return;
                }
                let _ = std::fs::remove_file(&self.mark);
                Turn::Theirs
            }
            (Turn::Kept, false) => Turn::Theirs,
            (turn, _) => turn,
        };
    }

    fn is_ours(&self) -> bool {
        *lock(&self.turn) == Turn::Ours
    }
}

/// Should this PC be turned off while it is on, Windows starts Deck once more just to turn it off.
fn remember(on: bool) {
    let once = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN_ONCE);
    let Ok((once, _)) = once else { return };
    if !on {
        let _ = once.delete_value(ENTRY);
    } else if let Ok(exe) = std::env::current_exe() {
        let _ = once.set_value(ENTRY, &format!("\"{}\" {OVER}", exe.display()));
    }
}

/// Turns it off if Deck had turned it on.
pub fn release(quiet: &Quiet) {
    if quiet.is_ours() {
        quiet.keep(&ThisBell, false);
        remember(quiet.is_ours());
    }
}

/// For a start with `OVER`, before there is anything else of the program.
pub fn release_here() {
    if let Some(folder) = std::env::var_os("LOCALAPPDATA") {
        release(&Quiet::new(
            PathBuf::from(folder).join("app.noah.deck/quiet"),
        ));
    }
}

/// Keeps it on while a device shows the notifications, for as long as the program runs.
pub async fn run(deck: Arc<Deck>, starts_with_windows: impl Fn() -> bool + Send + Clone + 'static) {
    let mut last: Option<Instant> = None;
    loop {
        if deck.live.is_watched() {
            last = Some(Instant::now());
        }
        let here = last.is_some_and(|last| last.elapsed() < PATIENCE);
        let asked = deck.clone();
        let autostart = starts_with_windows.clone();
        // Windows may take its time to answer.
        let kept = tokio::task::spawn_blocking(move || {
            let settings = asked.settings();
            let wanted = here && settings.quiet && settings.notices == Some(true);
            let before = asked.quiet.is_ours();
            asked.quiet.keep(&ThisBell, wanted);
            let now = asked.quiet.is_ours();
            // If Deck starts with Windows, it sees to it by itself.
            if now != before {
                remember(now && !autostart());
            }
        });
        let _ = kept.await;
        tokio::time::sleep(LOOK_EVERY).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Whether it is quiet, and how often Deck changed that.
    #[derive(Default)]
    struct Fake(Cell<bool>, Cell<u32>);

    impl Bell for Fake {
        fn is_quiet(&self) -> Option<bool> {
            Some(self.0.get())
        }
        fn hush(&self, on: bool) -> bool {
            self.0.set(on);
            self.1.set(self.1.get() + 1);
            true
        }
    }

    fn quiet() -> (tempfile::TempDir, Quiet, Fake) {
        let dir = tempfile::tempdir().unwrap();
        let quiet = Quiet::new(dir.path().join("quiet"));
        (dir, quiet, Fake::default())
    }

    #[test]
    fn it_is_on_while_a_device_looks_and_off_afterwards() {
        let (_dir, quiet, bell) = quiet();
        for _ in 0..3 {
            quiet.keep(&bell, true);
        }
        assert_eq!(
            (bell.0.get(), bell.1.get(), quiet.is_ours()),
            (true, 1, true)
        );
        for _ in 0..3 {
            quiet.keep(&bell, false);
        }
        assert_eq!(
            (bell.0.get(), bell.1.get(), quiet.is_ours()),
            (false, 2, false)
        );
        assert!(!quiet.mark.exists());
    }

    #[test]
    fn what_the_user_chose_stays() {
        // It was on before.
        let (_dir, one, bell) = quiet();
        bell.0.set(true);
        one.keep(&bell, true);
        one.keep(&bell, false);
        assert_eq!((bell.0.get(), bell.1.get()), (true, 0));

        // It was turned off while a device looked: not again before the next time.
        let (_dir, other, bell) = quiet();
        other.keep(&bell, true);
        bell.0.set(false);
        other.keep(&bell, true);
        other.keep(&bell, true);
        assert_eq!((bell.0.get(), bell.1.get()), (false, 1));
        other.keep(&bell, false);
        other.keep(&bell, true);
        assert!(bell.0.get());
    }

    #[test]
    fn what_was_left_on_is_turned_off_by_the_next_start() {
        let (_dir, quiet, bell) = quiet();
        quiet.keep(&bell, true);
        let next = Quiet::new(quiet.mark.clone());
        assert!(next.is_ours());
        next.keep(&bell, false);
        assert!(!bell.0.get() && !next.mark.exists());
    }
}
