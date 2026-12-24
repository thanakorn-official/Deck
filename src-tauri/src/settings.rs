use serde::{Deserialize, Serialize};

pub const PORT: u16 = 8765;
/// More than this does not fit on a phone.
pub const MOST_BUTTONS: usize = 30;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    Th,
    En,
}

/// What a button does. It is read from the settings on this PC; a phone only names the button.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Action {
    /// Keys as `keys` writes them.
    Keys {
        keys: String,
    },
    /// A program or shortcut on this PC. The path may hold `%LOCALAPPDATA%` and the like.
    Launch {
        path: String,
        #[serde(default)]
        args: String,
    },
    Url {
        url: String,
    },
    Lock,
    /// A program that NOAH installed, by its id in NOAH.
    Program {
        id: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Button {
    pub id: String,
    pub label: String,
    /// A name in `web/icons.tsx`, or an emoji.
    pub icon: String,
    pub action: Action,
}

impl Button {
    pub fn is_sound(&self) -> bool {
        let action = match &self.action {
            Action::Keys { keys } => crate::keys::are_known(keys),
            Action::Launch { path, .. } => !path.trim().is_empty(),
            Action::Url { url } => is_page(url),
            Action::Lock => true,
            Action::Program { id } => {
                !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            }
        };
        action && !self.id.is_empty() && !self.label.trim().is_empty()
    }
}

/// Only web pages: other schemes start programs.
pub fn is_page(url: &str) -> bool {
    let url = url.trim().to_ascii_lowercase();
    ["http://", "https://"].iter().any(|scheme| {
        url.strip_prefix(scheme)
            .is_some_and(|rest| !rest.is_empty())
    })
}

/// A device that may press buttons over Wi-Fi.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Paired {
    pub id: String,
    pub name: String,
    /// The SHA-256 of its pass, so this file lets nobody in.
    pub pass: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub port: u16,
    pub buttons: Vec<Button>,
    /// Devices on USB that are left alone, by serial number.
    pub usb_off: Vec<String>,
    pub wifi: bool,
    pub paired: Vec<Paired>,
    pub keep_running: bool,
    pub auto_update: bool,
    pub language: Language,
}

impl Default for Settings {
    fn default() -> Self {
        let button = |id: &str, label: &str, icon: &str, action| Button {
            id: id.into(),
            label: label.into(),
            icon: icon.into(),
            action,
        };
        let keys = |keys: &str| Action::Keys { keys: keys.into() };
        Self {
            port: PORT,
            buttons: vec![
                button("prev", "เพลงก่อน", "prev", keys("MediaTrackPrevious")),
                button("play", "เล่น/หยุด", "play", keys("MediaPlayPause")),
                button("next", "เพลงถัดไป", "next", keys("MediaTrackNext")),
                button(
                    "vscode",
                    "VS Code",
                    "code",
                    Action::Launch {
                        path: r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe".into(),
                        args: String::new(),
                    },
                ),
                button(
                    "discord",
                    "Discord",
                    "discord",
                    Action::Launch {
                        path: r"%LOCALAPPDATA%\Discord\Update.exe".into(),
                        args: "--processStart Discord.exe".into(),
                    },
                ),
                button(
                    "browser",
                    "เบราว์เซอร์",
                    "globe",
                    Action::Url {
                        url: "https://www.google.com".into(),
                    },
                ),
                button(
                    "screenshot",
                    "แคปหน้าจอ",
                    "camera",
                    keys("Super+PrintScreen"),
                ),
                button("desktop", "ย่อทุกหน้าต่าง", "desktop", keys("Super+KeyD")),
                button("lock", "ล็อกคอม", "lock", Action::Lock),
            ],
            usb_off: Vec::new(),
            wifi: false,
            paired: Vec::new(),
            keep_running: true,
            auto_update: true,
            language: Language::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_buttons_are_sound_and_survive_saving() {
        let settings = Settings::default();
        assert!(settings.buttons.iter().all(Button::is_sound));
        let text = serde_json::to_string(&settings).unwrap();
        assert_eq!(serde_json::from_str::<Settings>(&text).unwrap(), settings);
        // A file from a version that knew less.
        let old: Settings = serde_json::from_str(r#"{"wifi":true}"#).unwrap();
        assert_eq!((old.wifi, old.port), (true, PORT));
    }

    #[test]
    fn only_web_pages_are_pages() {
        assert!(is_page("https://a.b"));
        assert!(is_page("HTTP://a.b"));
        for wrong in [
            "",
            "https://",
            "file:///c:/x.exe",
            "calc",
            "ms-settings:",
            "javascript:1",
        ] {
            assert!(!is_page(wrong), "{wrong}");
        }
    }
}
