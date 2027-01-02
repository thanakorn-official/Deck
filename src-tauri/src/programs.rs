//! NOAH's programs on this PC: which are installed, which are open, and opening them. Deck looks for itself, so that
//! NOAH, too, can be opened from a phone.

use noah_kit::windows_open;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use winreg::RegKey;
use winreg::enums::HKEY_CURRENT_USER;

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
pub const NOAH: &str = "noah";
const DECK: &str = "deck";
pub const CAST: &str = "cast";

/// As NOAH's catalog has them: the id, the name in Windows' list of programs, and the file.
const KNOWN: [(&str, &str, &str); 10] = [
    (NOAH, "NOAH", "noah-hub.exe"),
    ("workspace", "AI Workspace", "noah.exe"),
    ("chat", "NOAH Chat", "noah-chat.exe"),
    (DECK, "NOAH Deck", "noah-deck.exe"),
    ("keeptang", "KeepTang", "keeptang.exe"),
    ("microphone", "NOAH Microphone", "noah-microphone.exe"),
    (CAST, "CastNoah", "castnoah.exe"),
    ("killterminal", "NOAH KillTerminal", "noah-killterminal.exe"),
    ("calendar", "NOAH Calendar", "noah-calendar.exe"),
    ("battery", "NOAH Battery", "noah-battery.exe"),
];

/// Cast is older than the word that the others share.
const CAST_HIDDEN: &str = "--quiet";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Program {
    pub id: &'static str,
    pub running: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    NotInstalled,
    Failed,
}

/// Where a program is, if it is installed.
fn file(id: &str) -> Option<PathBuf> {
    let (_, product, exe) = KNOWN.iter().find(|known| known.0 == id)?;
    let entry = RegKey::predef(HKEY_CURRENT_USER).open_subkey(format!(r"{UNINSTALL}\{product}"));
    let folder: String = entry.ok()?.get_value("InstallLocation").ok()?;
    let file = Path::new(folder.trim().trim_matches('"')).join(exe);
    file.is_file().then_some(file)
}

pub fn is_installed(id: &str) -> bool {
    file(id).is_some()
}

/// The files of the programs that run now and have one of our names, in small letters.
fn open_files() -> Vec<String> {
    let mut files = Vec::new();
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    // SAFETY: the snapshot is closed after its last use, and `entry` says how large it is.
    unsafe {
        let Ok(all) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return files;
        };
        let mut more = Process32FirstW(all, &mut entry);
        while more.is_ok() {
            let length = entry.szExeFile.iter().position(|unit| *unit == 0);
            let name = String::from_utf16_lossy(&entry.szExeFile[..length.unwrap_or_default()]);
            if KNOWN
                .iter()
                .any(|(_, _, exe)| exe.eq_ignore_ascii_case(&name))
            {
                files.extend(
                    windows_open::file_of(entry.th32ProcessID).map(|file| file.to_lowercase()),
                );
            }
            more = Process32NextW(all, &mut entry);
        }
        let _ = CloseHandle(all);
    }
    files
}

fn is_among(files: &[String], file: &Path) -> bool {
    files.contains(&file.to_string_lossy().to_lowercase())
}

/// Those that are installed. Deck itself is left out: who sees this has it open.
pub fn list() -> Vec<Program> {
    let open = open_files();
    (KNOWN.iter())
        .filter(|(id, ..)| *id != DECK)
        .filter_map(|(id, ..)| {
            let running = is_among(&open, &file(id)?);
            Some(Program { id, running })
        })
        .collect()
}

/// Opens a program, or brings up its window if it is open. `hidden` is for one that is only wanted for what it
/// knows: it stays without a window.
pub fn open(id: &str, hidden: bool) -> Result<(), Trouble> {
    let file = match id {
        DECK => std::env::current_exe().ok(),
        id => file(id),
    };
    let file = file.ok_or(Trouble::NotInstalled)?;
    // Told once more, it would show its window.
    if hidden && is_among(&open_files(), &file) {
        return Ok(());
    }
    let mut command = Command::new(file);
    // What it leaves running would hold on to its own folder, and uninstalling could not remove that.
    if let Some(home) = std::env::home_dir() {
        command.current_dir(home);
    }
    if hidden {
        command.arg(if id == CAST {
            CAST_HIDDEN
        } else {
            noah_kit::HIDDEN_ARG
        });
    }
    (command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn())
    .map(drop)
    .map_err(|_| Trouble::Failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_that_is_unknown_or_not_installed_does_not_open() {
        assert_eq!(open("no-such", true), Err(Trouble::NotInstalled));
        assert_eq!(open("../noah", false), Err(Trouble::NotInstalled));
        assert!(list().iter().all(|program| program.id != DECK));
    }

    #[test]
    fn a_process_is_known_by_its_file() {
        let me = std::env::current_exe().unwrap();
        let found = windows_open::file_of(std::process::id())
            .unwrap()
            .to_lowercase();
        assert!(is_among(&[found], &me));
        assert!(!is_among(&[r"c:\other\noah.exe".into()], &me));
    }
}
