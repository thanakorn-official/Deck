use serde::{Deserialize, Serialize};

pub const PORT: u16 = 8765;
/// More than this does not fit on a phone.
pub const MOST_TILES: usize = 30;
pub const MOST_PAGES: usize = 12;
/// Cells side by side. A device that shows fewer makes a wide tile as wide as itself.
pub const MOST_COLUMNS: u8 = 12;
const HIGHEST: u8 = 8;
/// Rows of a page. What is put further down is not worth the scrolling.
pub const MOST_ROWS: u8 = 16;
/// What one tile can be told to show, far more than anyone has.
const MOST_PICKED: usize = 40;
const MOST_LETTERS: usize = 600;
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
    Power {
        what: Power,
    },
    /// A program that NOAH installed, by its id in NOAH.
    Program {
        id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Power {
    ScreenOff,
    Sleep,
    Restart,
    ShutDown,
}

/// A speaker or microphone that a tile belongs to. The name is for while it is unplugged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Gadget {
    pub id: String,
    pub name: String,
}

/// A figure of this PC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Part {
    Cpu,
    Gpu,
    Memory,
    /// How full the disk of Windows is.
    Disk,
    /// What is received and sent.
    Net,
}

/// The battery of this PC. The others are named as the Battery program names them.
pub const THIS_PC: &str = "pc";
/// Every battery there is, whichever they are at the time.
pub const EVERY_BATTERY: &str = "*";

fn busy() -> Vec<Part> {
    vec![Part::Cpu, Part::Memory, Part::Net]
}

fn this_pc() -> Vec<String> {
    vec![THIS_PC.into()]
}

/// What a tile shows and does. What it can be told to leave out has the value it had before it could.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Show {
    Button {
        label: String,
        /// A name in `web/icons.tsx`, or an emoji.
        icon: String,
        action: Action,
    },
    /// The switch of a microphone: of the one that was chosen for it, or else of the one in use.
    Mic {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        of: Option<Gadget>,
    },
    /// How loud a speaker is: the one that was chosen for it, or else the one in use.
    Volume {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        of: Option<Gadget>,
    },
    /// Which speaker this PC uses, and the others to choose from, or a key that turns to one of them.
    Output {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        of: Option<Gadget>,
    },
    /// The same for its microphones.
    Input {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        of: Option<Gadget>,
    },
    /// How bright the screen of this PC is.
    Brightness,
    Clock,
    /// The month.
    Month,
    /// What plays on this PC.
    Media,
    /// The picture of a video that plays in a window of this PC.
    Video,
    /// How busy this PC is.
    System {
        #[serde(default = "busy")]
        parts: Vec<Part>,
    },
    Battery {
        #[serde(default = "this_pc")]
        of: Vec<String>,
    },
    /// The limits of the AI plans, from NOAH. Each is a plan, for its fullest limit, or `plan/limit`; none at
    /// all stands for every plan. `web/phone/usage.ts` names them.
    Usage {
        #[serde(default)]
        of: Vec<String>,
    },
    /// Counts down on the phone itself, or rings there every day at a time, `HH:MM`.
    Timer {
        minutes: u16,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<String>,
    },
    Stopwatch,
    /// Something to be remembered.
    Note {
        #[serde(default)]
        text: String,
    },
    /// The windows that are open on this PC.
    Windows,
    /// The notifications of this PC.
    Notices,
    /// NOAH's programs, to see which are open and to open them, by their ids in NOAH; none at all stands for
    /// every one that is installed.
    Programs {
        #[serde(default)]
        of: Vec<String>,
    },
}

/// The icon of a button that shows what its program itself looks like.
pub const OWN: &str = "own";
/// What a button wore before another icon was chosen for it.
const UNCHOSEN: &str = "star";

/// The cell of a corner, and how many cells wide and high: `x`, `y`, `w`, `h`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Spot(pub u8, pub u8, pub u8, pub u8);

impl Spot {
    fn is_sound(self) -> bool {
        self.0 < MOST_COLUMNS && self.1 < MOST_ROWS && is_size(self.2, self.3)
    }
}

fn is_size(w: u8, h: u8) -> bool {
    (1..=MOST_COLUMNS).contains(&w) && (1..=HIGHEST).contains(&h)
}

/// One place on a page, `w` by `h` cells large.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tile {
    pub id: String,
    pub w: u8,
    pub h: u8,
    /// Where it was put on screens that lie down and that stand up. Without a place it goes to the first gap,
    /// `w` by `h` large.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wide: Option<Spot>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tall: Option<Spot>,
    #[serde(flatten)]
    pub show: Show,
}

impl Tile {
    pub fn is_sound(&self) -> bool {
        let show = match &self.show {
            Show::Button { label, action, .. } => !label.trim().is_empty() && action.is_sound(),
            Show::Timer { minutes, at } => {
                (1..=600).contains(minutes) && at.as_deref().is_none_or(is_time)
            }
            Show::Note { text } => text.chars().count() <= MOST_LETTERS,
            Show::Mic { of } | Show::Volume { of } | Show::Output { of } | Show::Input { of } => of
                .as_ref()
                .is_none_or(|of| are_names(&[of.id.clone(), of.name.clone()])),
            Show::System { parts } => (1..=5).contains(&parts.len()),
            Show::Battery { of } => !of.is_empty() && are_names(of),
            Show::Usage { of } | Show::Programs { of } => are_names(of),
            _ => true,
        };
        let mut spots = self.wide.iter().chain(&self.tall);
        show && !self.id.is_empty() && is_size(self.w, self.h) && spots.all(|spot| spot.is_sound())
    }
}

impl Show {
    /// A button that opens a program shows that program, where no icon was ever chosen for it: before, it could not.
    fn wear_its_own(&mut self) {
        if let Show::Button { icon, action, .. } = self
            && icon == UNCHOSEN
            && matches!(action, Action::Launch { .. } | Action::Program { .. })
        {
            *icon = OWN.into();
        }
    }
}

/// `HH:MM`, as a clock has it.
fn is_time(text: &str) -> bool {
    let number = |part: &str, below: u8| {
        part.len() == 2 && part.parse::<u8>().is_ok_and(|number| number < below)
    };
    text.split_once(':')
        .is_some_and(|(hours, minutes)| number(hours, 24) && number(minutes, 60))
}

fn are_names(of: &[String]) -> bool {
    of.len() <= MOST_PICKED && of.iter().all(|name| (1..=300).contains(&name.len()))
}

impl Action {
    fn is_sound(&self) -> bool {
        match self {
            Action::Keys { keys } => crate::keys::are_known(keys),
            Action::Launch { path, .. } => !path.trim().is_empty(),
            Action::Url { url } => is_page(url),
            Action::Lock | Action::Power { .. } => true,
            Action::Program { id } => {
                !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: String,
    pub tiles: Vec<Tile>,
    /// The columns the user chose for screens that lie down and that stand up. Without a choice each
    /// device takes as many as fit it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wide: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tall: Option<u8>,
    /// The rows there are at least, chosen the same way.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wide_rows: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tall_rows: Option<u8>,
}

impl Page {
    pub fn new(id: String, tiles: Vec<Tile>) -> Self {
        Self {
            id,
            tiles,
            wide: None,
            tall: None,
            wide_rows: None,
            tall_rows: None,
        }
    }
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
    /// What was chosen in NOAH Microphone when a microphone was picked on the panel. The later choice counts, so
    /// this one does not, until another one is chosen there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub past_mic: Option<String>,
    pub keep_running: bool,
    pub auto_update: bool,
    pub language: Language,
    /// The notifications of this PC are shown on the panel. None while nobody has decided.
    pub notices: Option<bool>,
    /// And then they do not come up on this PC as well.
    pub quiet: bool,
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
    past_mic: Option<String>,
    keep_running: bool,
    auto_update: bool,
    language: Language,
    notices: Option<bool>,
    quiet: bool,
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
            past_mic: None,
            keep_running: true,
            auto_update: true,
            language: Language::default(),
            notices: None,
            quiet: true,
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
        let mut pages = (stored.pages.filter(|pages| !pages.is_empty()))
            .unwrap_or_else(|| first_pages(buttons.unwrap_or_else(first_buttons)));
        for tile in pages.iter_mut().flat_map(|page| &mut page.tiles) {
            tile.show.wear_its_own();
        }
        Self {
            port: stored.port,
            pages,
            swipe: stored.swipe,
            screens: stored.screens,
            usb_off: stored.usb_off,
            wifi: stored.wifi,
            paired: stored.paired,
            past_mic: stored.past_mic,
            keep_running: stored.keep_running,
            auto_update: stored.auto_update,
            language: stored.language,
            notices: stored.notices,
            quiet: stored.quiet,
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
        wide: None,
        tall: None,
        show: Show::Button {
            label: label.into(),
            icon: icon.into(),
            action,
        },
    }
}

/// The buttons, with the microphone and the volume above them, then a page to look at, and one for what comes in.
fn first_pages(buttons: Vec<Tile>) -> Vec<Page> {
    let tile = |id: &str, w, h, show| Tile {
        id: id.into(),
        w,
        h,
        wide: None,
        tall: None,
        show,
    };
    let mut tiles = vec![
        tile("mic", 2, 2, Show::Mic { of: None }),
        tile("volume", 1, 2, Show::Volume { of: None }),
    ];
    tiles.extend(buttons);
    vec![
        Page::new("main".into(), tiles),
        Page::new(
            "look".into(),
            vec![
                tile("clock", 3, 1, Show::Clock),
                tile("media", 3, 1, Show::Media),
                tile("system", 2, 1, Show::System { parts: busy() }),
                tile(
                    "battery",
                    1,
                    1,
                    Show::Battery {
                        of: vec![EVERY_BATTERY.into()],
                    },
                ),
                tile("usage", 2, 2, Show::Usage { of: Vec::new() }),
                tile(
                    "timer",
                    1,
                    2,
                    Show::Timer {
                        minutes: 25,
                        at: None,
                    },
                ),
            ],
        ),
        Page::new(
            "news".into(),
            vec![
                tile("notices", 3, 3, Show::Notices),
                tile("programs", 3, 2, Show::Programs { of: Vec::new() }),
            ],
        ),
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
        assert_eq!((old.wifi, old.port, old.pages.len()), (true, PORT, 3));
        assert_eq!((old.notices, old.quiet), (None, true));
        let first: Vec<_> = old.pages[0].tiles.iter().map(|tile| &*tile.id).collect();
        assert_eq!(first, ["mic", "volume", "a"]);
        assert_eq!(
            old.pages[0].tiles[2],
            button("a", "A", "star", Action::Lock)
        );
    }

    #[test]
    fn tiles_from_before_they_had_a_choice_show_what_they_showed() {
        let old = r#"{"pages":[{"id":"p","wide":4,"tiles":[
            {"id":"a","w":2,"h":1,"kind":"system"},{"id":"b","w":1,"h":1,"kind":"battery"},{"id":"c","w":2,"h":2,"kind":"usage"},
            {"id":"d","w":2,"h":2,"kind":"mic"},{"id":"e","w":2,"h":1,"kind":"input"},{"id":"f","w":1,"h":1,"kind":"timer","minutes":5}]}]}"#;
        let old: Settings = serde_json::from_str(old).unwrap();
        let shows: Vec<_> = old.pages[0].tiles.iter().map(|tile| &tile.show).collect();
        assert_eq!(*shows[0], Show::System { parts: busy() });
        assert_eq!(*shows[1], Show::Battery { of: this_pc() });
        assert_eq!(*shows[2], Show::Usage { of: Vec::new() });
        assert_eq!(*shows[3], Show::Mic { of: None });
        assert_eq!(*shows[4], Show::Input { of: None });
        let timer = Show::Timer {
            minutes: 5,
            at: None,
        };
        assert_eq!(*shows[5], timer);
        assert!(old.pages[0].tiles.iter().all(Tile::is_sound));
        assert_eq!((old.pages[0].wide, old.pages[0].wide_rows), (Some(4), None));
    }

    #[test]
    fn a_button_without_a_chosen_icon_shows_its_program() {
        let old = r#"{"pages":[{"id":"p","tiles":[
            {"id":"a","w":1,"h":1,"kind":"button","label":"A","icon":"star","action":{"type":"launch","path":"a.exe"}},
            {"id":"b","w":1,"h":1,"kind":"button","label":"B","icon":"globe","action":{"type":"launch","path":"b.exe"}},
            {"id":"c","w":1,"h":1,"kind":"button","label":"C","icon":"star","action":{"type":"lock"}}]}]}"#;
        let old: Settings = serde_json::from_str(old).unwrap();
        let icons: Vec<_> = (old.pages[0].tiles.iter())
            .map(|tile| match &tile.show {
                Show::Button { icon, .. } => &**icon,
                _ => "",
            })
            .collect();
        assert_eq!(icons, [OWN, "globe", UNCHOSEN]);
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
                show: Show::Timer {
                    minutes: 0,
                    at: None,
                },
                ..good.clone()
            },
            Tile {
                show: Show::Timer {
                    minutes: 5,
                    at: Some("7:60".into()),
                },
                ..good.clone()
            },
            Tile {
                show: Show::Mic {
                    of: Some(Gadget {
                        id: String::new(),
                        name: "A".into(),
                    }),
                },
                ..good.clone()
            },
            Tile {
                show: Show::System { parts: Vec::new() },
                ..good.clone()
            },
            Tile {
                tall: Some(Spot(0, MOST_ROWS, 1, 1)),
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
