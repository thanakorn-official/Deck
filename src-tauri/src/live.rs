//! What the phones show of this PC, sent to them the moment it changes. While no phone looks nothing is
//! read, and only what is on some page is read at all.

use crate::deck::Deck;
use crate::media::Player;
use crate::pc::Meter;
use crate::programs::NOAH;
use crate::settings::{Gadget, Part, Settings, Show};
use noah_kit::apps;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, watch};

/// A muted microphone has to show at once; the rest may take a second.
const TICK: Duration = Duration::from_millis(250);
const SLOWLY: u32 = 4;

/// The parts by name. A phone gets those that differ from what it got before.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Now {
    pub revision: u64,
    pub sound: Value,
    pub devices: Value,
    pub pc: Value,
    pub media: Value,
    pub usage: Value,
    pub batteries: Value,
    pub notices: Value,
    pub programs: Value,
    pub brightness: Value,
    pub windows: Value,
}

impl Now {
    pub fn parts(&self) -> [(&'static str, Value); 11] {
        [
            ("revision", json!(self.revision)),
            ("sound", self.sound.clone()),
            ("devices", self.devices.clone()),
            ("pc", self.pc.clone()),
            ("media", self.media.clone()),
            ("usage", self.usage.clone()),
            ("batteries", self.batteries.clone()),
            ("notices", self.notices.clone()),
            ("programs", self.programs.clone()),
            ("brightness", self.brightness.clone()),
            ("windows", self.windows.clone()),
        ]
    }
}

pub struct Live {
    now: watch::Sender<Now>,
    /// Something was pressed or changed, or a phone came: look now.
    wake: Notify,
    pub player: Player,
}

impl Default for Live {
    fn default() -> Self {
        Self {
            now: watch::Sender::default(),
            wake: Notify::new(),
            player: Player::default(),
        }
    }
}

impl Live {
    pub fn follow(&self) -> watch::Receiver<Now> {
        let receiver = self.now.subscribe();
        self.wake.notify_one();
        receiver
    }

    pub fn wake(&self) {
        self.wake.notify_one();
    }

    /// Whether a device looks at the panel now. One in a pocket does not.
    pub fn is_watched(&self) -> bool {
        self.now.receiver_count() > 0
    }
}

/// Reads this PC for as long as the program runs.
pub async fn run(deck: Arc<Deck>) {
    let mut meter = Meter::default();
    let mut count = 0;
    let mut woken = true;
    loop {
        if !deck.live.is_watched() {
            deck.live.wake.notified().await;
            count = 0;
            continue;
        }
        let slowly = count % SLOWLY == 0;
        count += 1;
        let looking = deck.clone();
        let looked = tokio::task::spawn_blocking(move || {
            let now = look(&looking, &mut meter, slowly, woken);
            (now, meter)
        });
        let Ok((now, kept)) = looked.await else {
            meter = Meter::default();
            continue;
        };
        meter = kept;
        deck.live.now.send_if_modified(|before| {
            let changed = *before != now;
            *before = now;
            changed
        });
        if slowly && shows(&deck.settings(), |show| matches!(show, Show::Usage { .. })) {
            let deck = deck.clone();
            tokio::spawn(async move { deck.noah.refresh_usage().await });
        }
        woken = tokio::time::timeout(TICK, deck.live.wake.notified())
            .await
            .is_ok();
    }
}

fn shows(settings: &Settings, what: impl Fn(&Show) -> bool) -> bool {
    let mut tiles = settings.pages.iter().flat_map(|page| &page.tiles);
    tiles.any(|tile| what(&tile.show))
}

/// `woken` is a look right after something was pressed or changed.
fn look(deck: &Deck, meter: &mut Meter, slowly: bool, woken: bool) -> Now {
    let settings = deck.settings();
    let shows = |what: fn(&Show) -> bool| shows(&settings, what);
    let mut now = deck.live.now.borrow().clone();
    now.revision = deck.revision();
    if shows(|show| matches!(show, Show::Mic { .. } | Show::Volume { .. })) {
        let (mics, speakers) = (own_mics(&settings), own_speakers(&settings));
        let past = settings.past_mic.as_deref();
        now.sound = json!(deck.hands.sound(past, &mics, &speakers));
    }
    if slowly || woken {
        // The volume and the switch of the microphone say the names of theirs.
        if shows(|show| {
            matches!(
                show,
                Show::Mic { .. } | Show::Volume { .. } | Show::Output { .. } | Show::Input { .. }
            )
        }) {
            now.devices = json!(deck.hands.devices());
        }
        now.notices = notices(deck, &settings);
        // A video can be looked for in a window of the user's choice.
        now.windows = match shows(|show| matches!(show, Show::Windows | Show::Video)) {
            true => windows(deck),
            false => Value::Null,
        };
        // From the clock and the month, the Calendar can be opened.
        now.programs =
            match shows(|show| matches!(show, Show::Programs { .. } | Show::Clock | Show::Month)) {
                true => json!(deck.hands.programs()),
                false => Value::Null,
            };
    }
    if slowly {
        let battery = shows(|show| matches!(show, Show::Battery { .. }));
        if battery || shows(|show| matches!(show, Show::System { .. })) {
            let gpu =
                shows(|show| matches!(show, Show::System { parts } if parts.contains(&Part::Gpu)));
            now.pc = json!(meter.read(gpu));
        }
        if battery {
            now.batteries = deck.batteries.read();
        }
        if shows(|show| matches!(show, Show::Brightness)) {
            now.brightness = json!(deck.hands.brightness());
        }
        if shows(|show| matches!(show, Show::Media | Show::Video)) {
            now.media = json!(deck.live.player.read());
        }
        now.usage = deck.noah.usage();
        if now.usage.is_null()
            && shows(|show| matches!(show, Show::Usage { .. }))
            && (deck.hands.programs().iter()).any(|one| one.id == NOAH && one.running)
        {
            // NOAH is open and asks the AI programs, which takes a while the first time.
            now.usage = json!("reading");
        }
    }
    now
}

/// The ids of what tiles belong to, each of them once.
fn owned(settings: &Settings, of: fn(&Show) -> Option<&Gadget>) -> Vec<String> {
    let tiles = settings.pages.iter().flat_map(|page| &page.tiles);
    let mut ids: Vec<String> = (tiles.filter_map(|tile| of(&tile.show)))
        .map(|gadget| gadget.id.clone())
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

/// The microphones that have a switch of their own.
pub fn own_mics(settings: &Settings) -> Vec<String> {
    owned(settings, |show| match show {
        Show::Mic { of } => of.as_ref(),
        _ => None,
    })
}

/// The speakers that have a volume of their own.
pub fn own_speakers(settings: &Settings) -> Vec<String> {
    owned(settings, |show| match show {
        Show::Volume { of } => of.as_ref(),
        _ => None,
    })
}

fn windows(deck: &Deck) -> Value {
    let all = deck.hands.windows().into_iter().map(|window| {
        let logo = (!window.path.is_empty())
            .then(|| deck.logo(&window.path))
            .flatten();
        let mut window = json!(window);
        window["logo"] = json!(logo.map(|name| address(&name)));
        window
    });
    Value::Array(all.collect())
}

/// Nothing is even read of them until the user lets Deck show them.
fn notices(deck: &Deck, settings: &Settings) -> Value {
    if settings.notices != Some(true) {
        return Value::Null;
    }
    let Some(all) = deck.hands.notices() else {
        return Value::Null;
    };
    let all = all.into_iter().map(|notice| {
        let logo = (!notice.from.is_empty())
            .then(|| deck.logo(&apps::app(&notice.from)))
            .flatten();
        let mut notice = json!(notice);
        notice["logo"] = json!(logo.map(|name| address(&name)));
        notice
    });
    Value::Array(all.collect())
}

/// Where a phone finds the picture of a program.
pub fn address(logo: &str) -> String {
    format!("/api/logo/{logo}")
}
