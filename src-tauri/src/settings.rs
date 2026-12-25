use serde::{Deserialize, Serialize};

pub const PORT: u16 = 8765;
/// More than this does not fit on a phone.
pub const MOST_TILES: usize = 30;
pub const MOST_PAGES: usize = 12;
/// Cells side by side. A device that shows fewer makes a wide tile as wide as itself.
pub const MOST_COLUMNS: u8 = 12;
const HIGHEST: u8 = 8;
/// Screens that are remembered, the latest first.
pub const MOST_SCREENS: usize = 6;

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

/// What a tile shows and does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Show {
    Button {
        label: String,
        /// A name in `web/icons.tsx`, or an emoji.
        icon: String,
        action: Action,
    },
    /// The switch of the microphone.
    Mic,
    Volume,
    Clock,
    /// What plays on this PC.
    Media,
    /// How busy this PC is.
    System,
    Battery,
    /// The limits of the AI plans, from NOAH.
    Usage,
    /// Counts down on the phone itself.
    Timer {
        minutes: u16,
    },
}

/// One place on a page, `w` by `h` cells large.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tile {
    pub id: String,
    pub w: u8,
    pub h: u8,
    #[serde(flatten)]
    pub show: Show,
}

impl Tile {
    pub fn is_sound(&self) -> bool {
        let show = match &self.show {
            Show::Button { label, action, .. } => !label.trim().is_empty() && action.is_sound(),
            Show::Timer { minutes } => (1..=600).contains(minutes),
            _ => true,
        };
        show && !self.id.is_empty()
            && (1..=MOST_COLUMNS).contains(&self.w)
            && (1..=HIGHEST).contains(&self.h)
    }
}

impl Action {
    fn is_sound(&self) -> bool {
        match self {
            Action::Keys { keys } => crate::keys::are_known(keys),
            Action::Launch { path, .. } => !path.trim().is_empty(),
            Action::Url { url } => is_page(url),
            Action::Lock => true,
            Action::Program { id } => {
                !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Page {
    pub id: String,
    pub tiles: Vec<Tile>,
    /// The columns the user chose for screens that lie down and that stand up. Without a choice each
    /// device takes as many as fit it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wide: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tall: Option<u8>,
}

/// The room a device has for a page, in its own pixels, so that the window can show a page as it will be.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Screen {
    pub id: String,
    pub name: String,
    pub width: u16,
    pub height: u16,
}

impl Screen {
    pub fn is_sound(&self) -> bool {
        (8..=40).contains(&self.id.len())
            && self.id.chars().all(|c| c.is_ascii_alphanumeric())
            && (200..=8000).contains(&self.width)
            && (120..=8000).contains(&self.height)
    }
}

/// Where the finger goes to get to the next page.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Swipe {
    #[default]
    Left,
    Right,
    Up,
    Down,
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
#[serde(rename_all = "camelCase", from = "Stored")]
pub struct Settings {
    pub port: u16,
    pub pages: Vec<Page>,
    pub swipe: Swipe,
    pub screens: Vec<Screen>,
    /// Devices on USB that are left alone, by serial number.
    pub usb_off: Vec<String>,
    pub wifi: bool,
    pub paired: Vec<Paired>,
    pub keep_running: bool,
    pub auto_update: bool,
    pub language: Language,
}

/// The settings as a file may hold them. Version 1 had one page, of buttons only, below a microphone and
/// a volume that were always there.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Stored {
    port: u16,
    pages: Option<Vec<Page>>,
    buttons: Option<Vec<OldButton>>,
    swipe: Swipe,
    screens: Vec<Screen>,
    usb_off: Vec<String>,
    wifi: bool,
    paired: Vec<Paired>,
    keep_running: bool,
    auto_update: bool,
    language: Language,
}

#[derive(Deserialize)]
struct OldButton {
    id: String,
    label: String,
    icon: String,
    action: Action,
}

impl Default for Stored {
    fn default() -> Self {
        Self {
            port: PORT,
            pages: None,
            buttons: None,
            swipe: Swipe::default(),
            screens: Vec::new(),
            usb_off: Vec::new(),
            wifi: false,
            paired: Vec::new(),
            keep_running: true,
            auto_update: true,
            language: Language::default(),
        }
    }
}

impl From<Stored> for Settings {
    fn from(stored: Stored) -> Self {
        let buttons = stored.buttons.map(|buttons| {
            (buttons.into_iter())
                .map(|b| button(&b.id, &b.label, &b.icon, b.action))
                .collect()
        });
        Self {
            port: stored.port,
            pages: (stored.pages.filter(|pages| !pages.is_empty()))
                .unwrap_or_else(|| first_pages(buttons.unwrap_or_else(first_buttons))),
            swipe: stored.swipe,
            screens: stored.screens,
            usb_off: stored.usb_off,
            wifi: stored.wifi,
            paired: stored.paired,
            keep_running: stored.keep_running,
            auto_update: stored.auto_update,
            language: stored.language,
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Stored::default().into()
    }
}

fn button(id: &str, label: &str, icon: &str, action: Action) -> Tile {
    Tile {
        id: id.into(),
        w: 1,
        h: 1,
        show: Show::Button {
            label: label.into(),
            icon: icon.into(),
            action,
        },
    }
}

/// The buttons, with the microphone and the volume above them, and a second page to look at.
fn first_pages(buttons: Vec<Tile>) -> Vec<Page> {
    let tile = |id: &str, w, h, show| Tile {
        id: id.into(),
        w,
        h,
        show,
    };
    let mut tiles = vec![
        tile("mic", 2, 2, Show::Mic),
        tile("volume", 1, 2, Show::Volume),
    ];
    tiles.extend(buttons);
    vec![
        Page {
            id: "main".into(),
            tiles,
            wide: None,
            tall: None,
        },
        Page {
            id: "look".into(),
            tiles: vec![
                tile("clock", 3, 1, Show::Clock),
                tile("media", 3, 1, Show::Media),
                tile("system", 2, 1, Show::System),
                tile("battery", 1, 1, Show::Battery),
                tile("usage", 2, 2, Show::Usage),
                tile("timer", 1, 2, Show::Timer { minutes: 25 }),
            ],
            wide: None,
            tall: None,
        },
    ]
}

fn first_buttons() -> Vec<Tile> {
    let keys = |keys: &str| Action::Keys { keys: keys.into() };
    vec![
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
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_pages_are_sound_and_survive_saving() {
        let settings = Settings::default();
        let mut tiles = settings.pages.iter().flat_map(|page| &page.tiles);
        assert!(tiles.all(Tile::is_sound));
        let text = serde_json::to_string(&settings).unwrap();
        assert_eq!(serde_json::from_str::<Settings>(&text).unwrap(), settings);
    }

    #[test]
    fn the_buttons_of_version_1_become_the_first_page() {
        let old = r#"{"wifi":true,"buttons":[{"id":"a","label":"A","icon":"star","action":{"type":"lock"}}]}"#;
        let old: Settings = serde_json::from_str(old).unwrap();
        assert_eq!((old.wifi, old.port, old.pages.len()), (true, PORT, 2));
        let first: Vec<_> = old.pages[0].tiles.iter().map(|tile| &*tile.id).collect();
        assert_eq!(first, ["mic", "volume", "a"]);
        assert_eq!(
            old.pages[0].tiles[2],
            button("a", "A", "star", Action::Lock)
        );
    }

    #[test]
    fn a_tile_that_is_not_filled_in_is_not_sound() {
        let good = button("a", "A", "star", Action::Lock);
        assert!(good.is_sound());
        for wrong in [
            button("a", " ", "star", Action::Lock),
            Tile {
                w: MOST_COLUMNS + 1,
                ..good.clone()
            },
            Tile {
                h: 0,
                ..good.clone()
            },
            Tile {
                show: Show::Timer { minutes: 0 },
                ..good.clone()
            },
        ] {
            assert!(!wrong.is_sound(), "{wrong:?}");
        }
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
