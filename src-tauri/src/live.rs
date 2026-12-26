//! What the phones show of this PC, sent to them the moment it changes. While no phone looks nothing is
//! read, and only what is on some page is read at all.

use crate::deck::Deck;
use crate::media::Player;
use crate::pc::Meter;
use crate::settings::{Part, Show};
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
}

impl Now {
    pub fn parts(&self) -> [(&'static str, Value); 7] {
        [
            ("revision", json!(self.revision)),
            ("sound", self.sound.clone()),
            ("devices", self.devices.clone()),
            ("pc", self.pc.clone()),
            ("media", self.media.clone()),
            ("usage", self.usage.clone()),
            ("batteries", self.batteries.clone()),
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
}

/// Reads this PC for as long as the program runs.
pub async fn run(deck: Arc<Deck>) {
    let mut meter = Meter::default();
    let mut count = 0;
    let mut woken = true;
    loop {
        if deck.live.now.receiver_count() == 0 {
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
        if slowly && shows(&deck, |show| matches!(show, Show::Usage { .. })) {
            let deck = deck.clone();
            tokio::spawn(async move { deck.noah.refresh_usage().await });
        }
        woken = tokio::time::timeout(TICK, deck.live.wake.notified())
            .await
            .is_ok();
    }
}

fn shows(deck: &Deck, what: impl Fn(&Show) -> bool) -> bool {
    let settings = deck.settings();
    let mut tiles = settings.pages.iter().flat_map(|page| &page.tiles);
    tiles.any(|tile| what(&tile.show))
}

/// `woken` is a look right after something was pressed or changed.
fn look(deck: &Deck, meter: &mut Meter, slowly: bool, woken: bool) -> Now {
    let mut now = deck.live.now.borrow().clone();
    now.revision = deck.revision();
    if shows(deck, |show| matches!(show, Show::Mic | Show::Volume)) {
        let past = deck.settings().past_mic;
        now.sound = json!(deck.hands.sound(past.as_deref()));
    }
    // The volume and the switch of the microphone offer the other devices as well.
    let sounds =
        |show: &Show| matches!(show, Show::Mic | Show::Volume | Show::Output | Show::Input);
    if (slowly || woken) && shows(deck, sounds) {
        now.devices = json!(deck.hands.devices());
    }
    if slowly {
        let battery = shows(deck, |show| matches!(show, Show::Battery { .. }));
        if battery || shows(deck, |show| matches!(show, Show::System { .. })) {
            let gpu = shows(
                deck,
                |show| matches!(show, Show::System { parts } if parts.contains(&Part::Gpu)),
            );
            now.pc = json!(meter.read(gpu));
        }
        if battery {
            now.batteries = deck.batteries.read();
        }
        if shows(deck, |show| matches!(show, Show::Media)) {
            now.media = json!(deck.live.player.read());
        }
        now.usage = deck.noah.usage();
    }
    now
}
