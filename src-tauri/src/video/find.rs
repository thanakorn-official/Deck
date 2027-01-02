//! Which window the video is in.

use crate::media::Source;
use noah_kit::apps;
use noah_kit::windows_open::{self, Window};
use std::path::Path;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongPtrW, HWND_BOTTOM, SW_SHOWNOACTIVATE, SWP_ASYNCWINDOWPOS,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SetWindowPos, ShowWindowAsync, WS_EX_TOPMOST,
};

/// Titles are compared as far as this: a browser may cut a long one off.
const TITLE: usize = 80;

/// What tells the windows apart.
struct Candidate {
    /// It is one of the program that plays.
    belongs: bool,
    /// It bears the title of what plays.
    titled: bool,
    /// It stays above all others, as the small window does that a browser lets a video float in.
    above: bool,
}

/// The window named, or the one in which something plays. All of them come from the front to the back.
pub fn target(all: &[Window], wanted: Option<&str>, source: Option<&Source>) -> Option<usize> {
    if let Some(wanted) = wanted {
        return all.iter().position(|window| window.id == wanted);
    }
    let source = source?;
    let candidates = all.iter().map(|window| Candidate {
        belongs: is_of(
            &source.app,
            windows_open::app_of(&window.id).as_deref(),
            &window.path,
        ),
        titled: is_titled(&window.title, &source.title),
        above: is_above(window),
    });
    best(candidates)
}

fn best(candidates: impl Iterator<Item = Candidate>) -> Option<usize> {
    let worth = |one: &Candidate| {
        let floats = one.belongs && one.above && !one.titled;
        (floats, one.belongs && one.titled, one.titled, one.belongs)
    };
    let mut best = None;
    for (at, one) in candidates.enumerate() {
        let worth = worth(&one);
        let some = one.belongs || one.titled;
        if some && best.is_none_or(|(_, most)| worth > most) {
            best = Some((at, worth));
        }
    }
    best.map(|(at, _)| at)
}

/// Whether a window is of the program that Windows calls `app`: by the name the window says, or by its file.
fn is_of(app: &str, known_as: Option<&str>, path: &str) -> bool {
    let app = app.to_lowercase();
    if app.is_empty() {
        return false;
    }
    let known = known_as.is_some_and(|name| {
        let name = name.to_lowercase();
        // A browser adds the profile to it.
        name == app || name.starts_with(&format!("{app}."))
    });
    let path = path.to_lowercase();
    let file = Path::new(&path);
    let is_file = |name: Option<&std::ffi::OsStr>| name.is_some_and(|name| *name == *app);
    known
        || path == apps::app(&app).to_lowercase()
        || is_file(file.file_name())
        || is_file(file.file_stem())
}

fn is_titled(window: &str, title: &str) -> bool {
    let start: String = title.trim().chars().take(TITLE).collect();
    start.chars().count() >= 3 && window.contains(&start)
}

pub fn handle(window: &Window) -> HWND {
    HWND(usize::from_str_radix(&window.id, 16).unwrap_or_default() as _)
}

/// Takes a minimized window out of the taskbar and puts it below all others, as large as it was. Whoever works on this PC
/// goes on in the window in front.
pub fn bring_behind(window: &Window) -> bool {
    let order = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    // SAFETY: plain calls that do not wait for the other program; a window that is gone is an error and nothing worse.
    unsafe {
        let _ = ShowWindowAsync(handle(window), SW_SHOWNOACTIVATE);
        SetWindowPos(handle(window), Some(HWND_BOTTOM), 0, 0, 0, 0, order).is_ok()
    }
}

fn is_above(window: &Window) -> bool {
    // SAFETY: a plain call; a window that is gone answers with nothing.
    let style = unsafe { GetWindowLongPtrW(handle(window), GWL_EXSTYLE) } as u32;
    style & WS_EX_TOPMOST.0 != 0
}

fn place(window: &Window) -> Option<RECT> {
    let mut place = RECT::default();
    // SAFETY: Windows writes as many bytes as it is told there are.
    unsafe {
        DwmGetWindowAttribute(
            handle(window),
            DWMWA_EXTENDED_FRAME_BOUNDS,
            (&raw mut place).cast(),
            size_of::<RECT>() as u32,
        )
    }
    .ok()?;
    Some(place)
}

/// Whether one window lies over all of that one. Browsers stop drawing then.
pub fn is_covered(all: &[Window], at: usize) -> bool {
    let Some(mine) = place(&all[at]) else {
        return false;
    };
    (all[..at].iter().filter(|window| !window.small))
        .filter_map(place)
        .any(|over| covers(&over, &mine))
}

fn covers(over: &RECT, mine: &RECT) -> bool {
    /// A window that fills the screen may reach a little beyond it.
    const SLACK: i32 = 16;
    over.left <= mine.left + SLACK
        && over.top <= mine.top + SLACK
        && over.right >= mine.right - SLACK
        && over.bottom >= mine.bottom - SLACK
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_that_plays_is_chosen() {
        let one = |belongs, titled, above| Candidate {
            belongs,
            titled,
            above,
        };
        let choose = |all: Vec<Candidate>| best(all.into_iter());
        assert_eq!(choose(vec![]), None);
        assert_eq!(choose(vec![one(false, false, true)]), None);
        // The one in front, if they are alike.
        assert_eq!(
            choose(vec![one(true, false, false), one(true, false, false)]),
            Some(0)
        );
        assert_eq!(
            choose(vec![
                one(false, false, false),
                one(true, false, false),
                one(false, true, false),
                one(true, true, false)
            ]),
            Some(3)
        );
        // The floating one before the page it came from.
        assert_eq!(
            choose(vec![one(true, true, false), one(true, false, true)]),
            Some(1)
        );
    }

    #[test]
    fn a_program_is_known_by_its_name_or_its_file() {
        let edge = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
        assert!(is_of("MSEdge", None, edge));
        assert!(is_of("MSEdge", Some("MSEdge.UserData.Profile1"), ""));
        assert!(is_of("vlc.exe", None, r"C:\VLC\vlc.exe"));
        assert!(is_of("A_b!App", None, &apps::app("A_b!App")));
        assert!(!is_of("Chrome", Some("MSEdge"), edge));
        assert!(!is_of("", None, ""));
    }

    #[test]
    fn a_browser_names_its_window_after_the_video() {
        let window = "(3) A certain film - YouTube - Microsoft Edge";
        assert!(is_titled(window, "A certain film"));
        assert!(!is_titled(window, "Another film"));
        assert!(!is_titled(window, ""));
    }

    #[test]
    fn a_window_over_all_of_another_covers_it() {
        let rect = |left, top, right, bottom| RECT {
            left,
            top,
            right,
            bottom,
        };
        let mine = rect(100, 100, 900, 700);
        assert!(covers(&rect(0, 0, 1920, 1080), &mine));
        assert!(!covers(&rect(200, 0, 1920, 1080), &mine));
    }
}
