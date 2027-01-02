//! Browsers stop drawing a window that others lie over, and the video in it turns black. But while Windows shows the
//! small pictures of the windows above the taskbar, they draw all of them, so that none is black there. Browsers built on
//! Chromium know that by the name of the window in which Windows shows them. Deck has one of that name, out of sight, for
//! as long as somebody looks at a video.

use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::JoinHandle;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW, MSG,
    PM_NOREMOVE, PeekMessageW, PostThreadMessageW, RegisterClassW, SW_HIDE, SW_SHOWNOACTIVATE,
    ShowWindow, WM_APP, WM_QUIT, WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};
use windows::core::{PCWSTR, w};

const NAME: PCWSTR = w!("TaskListThumbnailWnd");
/// Far beyond every screen.
const AWAY: i32 = -32_000;
const AGAIN: u32 = WM_APP + 1;

/// Browsers go on drawing until this is dropped.
pub struct Curtain {
    /// The thread that has the window: every window needs one that answers for it.
    id: u32,
    thread: Option<JoinHandle<()>>,
}

impl Curtain {
    pub fn open() -> Option<Self> {
        let (say, hear): (Sender<u32>, Receiver<u32>) = channel();
        let thread = std::thread::spawn(move || {
            // SAFETY: plain calls for a window of this thread, which is gone before the thread ends.
            unsafe {
                let class = WNDCLASSW {
                    lpfnWndProc: Some(answer),
                    lpszClassName: NAME,
                    ..Default::default()
                };
                // It is known already the second time.
                RegisterClassW(&class);
                let style = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                let window = CreateWindowExW(
                    style, NAME, None, WS_POPUP, AWAY, AWAY, 1, 1, None, None, None, None,
                );
                let Ok(window) = window else { return };
                let mut message = MSG::default();
                // From now on the thread can be told something.
                _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
                _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                _ = say.send(GetCurrentThreadId());
                while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                    if message.hwnd.is_invalid() && message.message == AGAIN {
                        _ = ShowWindow(window, SW_HIDE);
                        _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                    } else {
                        DispatchMessageW(&message);
                    }
                }
                _ = DestroyWindow(window);
            }
        });
        let id = hear.recv().ok()?;
        Some(Self {
            id,
            thread: Some(thread),
        })
    }

    /// For a browser that was opened since, or that heard of the taskbar's own pictures going away.
    pub fn again(&self) {
        // SAFETY: a plain call; a thread that is gone hears nothing.
        _ = unsafe { PostThreadMessageW(self.id, AGAIN, WPARAM(0), LPARAM(0)) };
    }
}

impl Drop for Curtain {
    fn drop(&mut self) {
        // SAFETY: as above.
        _ = unsafe { PostThreadMessageW(self.id, WM_QUIT, WPARAM(0), LPARAM(0)) };
        if let Some(thread) = self.thread.take() {
            _ = thread.join();
        }
    }
}

extern "system" fn answer(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    // SAFETY: what Windows gave is given back to it.
    unsafe { DefWindowProcW(window, message, w, l) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, GetWindowThreadProcessId, IsWindowVisible,
    };

    /// The window of that name of one curtain: other tests and Windows may have some of their own.
    fn window_of(thread: u32) -> Option<HWND> {
        let mut last = None;
        // SAFETY: plain calls.
        while let Ok(window) = unsafe { FindWindowExW(None, last, NAME, None) } {
            if unsafe { GetWindowThreadProcessId(window, None) } == thread {
                return Some(window);
            }
            last = Some(window);
        }
        None
    }

    #[test]
    fn it_is_there_until_nobody_needs_it() {
        for _ in 0..2 {
            let curtain = Curtain::open().unwrap();
            curtain.again();
            let (id, window) = (curtain.id, window_of(curtain.id).unwrap());
            let shown = || unsafe { IsWindowVisible(window) }.as_bool();
            let soon = (0..50).any(|_| {
                std::thread::sleep(std::time::Duration::from_millis(5));
                shown()
            });
            assert!(soon);
            drop(curtain);
            assert!(window_of(id).is_none());
        }
    }
}
