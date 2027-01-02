//! What Deck knows: its settings, the pairing code on show, and which devices are here.

use crate::batteries::Batteries;
use crate::hands::Hands;
use crate::live::Live;
use crate::lock;
use crate::logos::Logos;
use crate::noah::Noah;
use crate::pcs::Pcs;
use crate::quiet::Quiet;
use crate::settings::{Paired, Settings};
use crate::video::Video;
use noah_kit::files;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// How long a QR code can be used.
pub const CODE_AGE: Duration = Duration::from_secs(300);
/// A page that is open asks or listens more often than this.
const HERE: Duration = Duration::from_secs(5);

/// A file of the page: its bytes and type.
pub type File = (Vec<u8>, String);
type Files = Box<dyn Fn(&str) -> Option<File> + Send + Sync>;

pub struct Deck {
    file: PathBuf,
    settings: Mutex<Settings>,
    /// Goes up with every change that the phones must hear of.
    revision: AtomicU64,
    code: Mutex<Option<(String, Instant)>>,
    seen: Mutex<HashMap<String, Instant>>,
    pub hands: Box<dyn Hands>,
    pub noah: Noah,
    pub batteries: Batteries,
    pub files: Files,
    pub live: Live,
    pub logos: Logos,
    pub quiet: Quiet,
    pub video: Video,
    pub pcs: Arc<Pcs>,
}

/// Something nobody can guess.
fn secret() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(hex(&bytes))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn hash(pass: &str) -> String {
    hex(&Sha256::digest(pass))
}

impl Deck {
    pub fn new(
        file: PathBuf,
        hands: impl Hands,
        noah: Noah,
        files: impl Fn(&str) -> Option<File> + Send + Sync + 'static,
    ) -> Self {
        Self {
            settings: Mutex::new(files::load(&file)),
            quiet: Quiet::new(file.with_file_name("quiet")),
            file,
            revision: AtomicU64::new(1),
            code: Mutex::default(),
            seen: Mutex::default(),
            hands: Box::new(hands),
            noah,
            batteries: Batteries::here(),
            files: Box::new(files),
            live: Live::default(),
            logos: Logos::default(),
            video: Video::default(),
            pcs: Arc::new(Pcs::here()),
        }
    }

    /// The name of the picture of a program, which is drawn first if need be.
    pub fn logo(&self, path: &str) -> Option<String> {
        self.logos.name(path, |path| self.hands.logo(path))
    }

    pub fn settings(&self) -> Settings {
        lock(&self.settings).clone()
    }

    pub fn change<T>(&self, change: impl FnOnce(&mut Settings) -> T) -> io::Result<T> {
        let mut settings = lock(&self.settings);
        let mut new = settings.clone();
        let result = change(&mut new);
        if new != *settings {
            files::save(&self.file, &new)?;
            *settings = new;
            self.revision.fetch_add(1, Ordering::Relaxed);
            self.live.wake();
        }
        Ok(result)
    }

    pub fn revision(&self) -> u64 {
        self.revision.load(Ordering::Relaxed)
    }

    /// A new code for one device; the one before stops working.
    pub fn new_code(&self) -> io::Result<String> {
        let code = secret()?;
        *lock(&self.code) = Some((code.clone(), Instant::now()));
        Ok(code)
    }

    /// The code that still waits for its device.
    pub fn code(&self) -> Option<String> {
        let code = lock(&self.code);
        let (code, since) = code.as_ref()?;
        (since.elapsed() < CODE_AGE).then(|| code.clone())
    }

    pub fn drop_code(&self) {
        *lock(&self.code) = None;
    }

    /// Lets the device that shows the right code in, and returns its pass.
    pub fn pair(&self, code: &str, name: &str) -> io::Result<Option<String>> {
        if self.code().as_deref() != Some(code) {
            return Ok(None);
        }
        self.drop_code();
        let (id, pass) = (secret()?[..16].to_string(), secret()?);
        self.change(|settings| {
            let taken = |name: &str| settings.paired.iter().any(|paired| paired.name == name);
            let name = (1..)
                .map(|n| {
                    if n == 1 {
                        name.into()
                    } else {
                        format!("{name} {n}")
                    }
                })
                .find(|name: &String| !taken(name))
                .unwrap_or_default();
            settings.paired.push(Paired {
                id,
                name,
                pass: hash(&pass),
            });
        })?;
        Ok(Some(pass))
    }

    /// Whether a paired device has this pass. It then counts as here.
    pub fn knows(&self, pass: &str) -> bool {
        let pass = hash(pass);
        let id = (lock(&self.settings).paired.iter())
            .find(|paired| paired.pass == pass)
            .map(|paired| paired.id.clone());
        let known = id.is_some();
        if let Some(id) = id {
            lock(&self.seen).insert(id, Instant::now());
        }
        known
    }

    pub fn is_here(&self, id: &str) -> bool {
        lock(&self.seen)
            .get(id)
            .is_some_and(|seen| seen.elapsed() < HERE)
    }
}
