//! Shows on the panel what plays in a window of this PC. Pictures are taken only while a device asks for them, one
//! after the other, so that each gets as many as it can show and never an old one. The sound stays here.

mod crop;
mod curtain;
mod find;
mod grab;

use crate::deck::Deck;
use crate::lock;
use axum::body::Bytes;
use crop::{ACROSS, Area, Finder};
use curtain::Curtain;
use grab::{Painter, Seen, Size, Watch};
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use noah_kit::windows_open;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;
use windows::Graphics::SizeInt32;
use windows::Win32::System::Com::CoIncrementMTAUsage;

/// Thirty a second. More would cost a game that runs beside it, and films have no more.
const PACE: Duration = Duration::from_millis(32);
/// When nobody has asked for so long, nobody looks any more.
const IDLE: Duration = Duration::from_secs(3);
/// How often the right window is looked for: it may be another one by now.
const SEARCH: Duration = Duration::from_millis(500);
/// A video that stood still for so long behind another window was not drawn: the browser has to be told again.
const MISSED: Duration = Duration::from_millis(900);
const TOLD: Duration = Duration::from_secs(3);
/// How often a window is looked through for the video in it.
const LOOK: Duration = Duration::from_millis(200);
/// Something plays and the picture has stood still for so long.
const STILL: Duration = Duration::from_secs(3);
/// A window that was brought back and is minimized again so soon is to stay there.
const INSISTS: Duration = Duration::from_secs(15);
/// Darker than this is black.
const BLACK: u8 = 20;
const QUALITY: u8 = 78;
/// As many windows are watched at once at most.
const MOST: usize = 4;
pub const LARGEST: Size = (2560, 1600);

/// What a device wants to see.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Wish {
    /// The id of a window, or the one in which something plays.
    pub window: Option<String>,
    /// All of it, and not only the video in it.
    pub whole: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Standing {
    #[default]
    Fine,
    /// Nothing plays in any window.
    Nothing,
    /// The window is minimized, and Windows draws none of it.
    Small,
    /// Another window lies over it, and the browser stopped drawing.
    Covered,
    /// It plays, but nothing moves.
    Still,
    /// It plays, and all of the picture is black: some videos do not let themselves be shown elsewhere.
    Dark,
}

/// The newest picture. The numbers of a stream go up one by one, and begin above those of every stream before it.
#[derive(Debug, Clone, Default)]
pub struct Shot {
    pub number: u64,
    pub jpeg: Bytes,
    pub standing: Standing,
    /// The id of the window that is minimized.
    pub window: Option<String>,
}

struct Stream {
    shot: watch::Sender<Shot>,
    /// When which size was asked for.
    asked: Mutex<Vec<(Instant, Size)>>,
}

impl Stream {
    fn ask(&self, size: Size) {
        let mut asked = lock(&self.asked);
        asked.retain(|(at, known)| *known != size && at.elapsed() < IDLE);
        asked.push((Instant::now(), size));
    }

    /// Large enough for everyone who looks; none when nobody does.
    fn size(&self) -> Option<Size> {
        let asked = lock(&self.asked);
        (asked.iter().filter(|(at, _)| at.elapsed() < IDLE))
            .map(|(_, size)| *size)
            .reduce(|one, two| (one.0.max(two.0), one.1.max(two.1)))
    }

    fn tell(&self, standing: Standing, window: Option<&str>) {
        self.shot.send_if_modified(|shot| {
            let changed = shot.standing != standing || shot.window.as_deref() != window;
            shot.standing = standing;
            shot.window = window.map(Into::into);
            changed
        });
    }
}

#[derive(Default)]
pub struct Video {
    streams: Mutex<HashMap<Wish, Arc<Stream>>>,
}

impl Video {
    /// Follows a window from now on. None if too many are followed already.
    pub fn follow(deck: &Arc<Deck>, which: Wish, size: Size) -> Option<watch::Receiver<Shot>> {
        let size = (size.0.clamp(16, LARGEST.0), size.1.clamp(16, LARGEST.1));
        let mut streams = lock(&deck.video.streams);
        if let Some(stream) = streams.get(&which) {
            stream.ask(size);
            return Some(stream.shot.subscribe());
        }
        if streams.len() >= MOST {
            return None;
        }
        let stream = Arc::new(Stream {
            shot: watch::Sender::default(),
            asked: Mutex::default(),
        });
        stream.ask(size);
        let shot = stream.shot.subscribe();
        let (deck, key, mine) = (deck.clone(), which.clone(), stream.clone());
        let started = std::thread::Builder::new()
            .name("video".into())
            .spawn(move || {
                let _over = Over {
                    deck: &deck,
                    which: &key,
                };
                run(&deck, &key, &mine);
            });
        started.ok()?;
        streams.insert(which, stream);
        Some(shot)
    }
}

/// Makes room for a new one, however the thread ended.
struct Over<'a> {
    deck: &'a Deck,
    which: &'a Wish,
}

impl Drop for Over<'_> {
    fn drop(&mut self) {
        lock(&self.deck.video.streams).remove(self.which);
    }
}

/// A window, and what is known of the video in it.
struct Scene {
    window: String,
    /// What the program calls it. Another video may lie elsewhere.
    title: String,
    watch: Watch,
    finder: Finder,
    cells: Size,
    looked: Option<Instant>,
    /// The place of the video in cells, and in pixels once its edges were found.
    found: Option<Area>,
    video: Option<Area>,
    /// The place around the video as it was the last time.
    around: Option<(Area, Vec<u8>)>,
}

impl Scene {
    fn new(
        painter: &Painter,
        window: &windows_open::Window,
        title: &str,
        known: Option<SizeInt32>,
    ) -> Option<Self> {
        let watch = Watch::new(painter, find::handle(window), known).ok()?;
        let (w, h) = watch.picture().size;
        let down = ((ACROSS as u32 * h) / w).clamp(20, 400);
        Some(Self {
            window: window.id.clone(),
            title: title.into(),
            watch,
            finder: Finder::new(ACROSS, down as usize),
            cells: (ACROSS as u32, down),
            looked: None,
            found: None,
            video: None,
            around: None,
        })
    }

    fn all(&self) -> Area {
        let (w, h) = self.watch.picture().size;
        Area {
            x: 0,
            y: 0,
            w: w as usize,
            h: h as usize,
        }
    }

    /// Looks where the video is, now and then.
    fn search(&mut self, painter: &mut Painter) -> windows::core::Result<()> {
        if self.looked.is_some_and(|at| at.elapsed() < LOOK) {
            return Ok(());
        }
        self.looked = Some(Instant::now());
        let (all, picture) = (self.all(), self.watch.picture());
        let cells = painter.draw(picture, all, self.cells)?;
        let found = self.finder.look(&cells);
        if found != self.found {
            self.found = found;
            self.around = None;
            self.video = found.map(|found| self.in_pixels(found, 0));
        }
        // Until the edges are known to the pixel.
        if let Some(found) = self.found
            && self.video == Some(self.in_pixels(found, 0))
        {
            let place = self.in_pixels(found, 1);
            let now = painter.draw(picture, place, (place.w as u32, place.h as u32))?;
            if let Some((_, before)) = self.around.take_if(|(at, _)| *at == place)
                && let Some(edges) = crop::edges(&before, &now, place.w)
                && edges.reach_the_ends(&place, self.cell())
            {
                self.video = Some(Area {
                    x: place.x + edges.x,
                    y: place.y + edges.y,
                    ..edges
                });
            }
            self.around = Some((place, now));
        }
        Ok(())
    }

    /// How many pixels a cell has at most.
    fn cell(&self) -> (usize, usize) {
        let (w, h) = self.watch.picture().size;
        (
            w.div_ceil(self.cells.0) as usize,
            h.div_ceil(self.cells.1) as usize,
        )
    }

    /// Where cells are in the window, with so many more around them.
    fn in_pixels(&self, cells: Area, more: usize) -> Area {
        let all = self.all();
        let (across, down) = (self.cells.0 as usize, self.cells.1 as usize);
        let left = cells.x.saturating_sub(more) * all.w / across;
        let top = cells.y.saturating_sub(more) * all.h / down;
        let right = (cells.x + cells.w + more).min(across) * all.w / across;
        let bottom = (cells.y + cells.h + more).min(down) * all.h / down;
        Area {
            x: left,
            y: top,
            w: (right - left).max(1),
            h: (bottom - top).max(1),
        }
    }
}

/// As large as it fits, and never larger than it is.
fn fit(of: &Area, into: Size) -> Size {
    let (w, h) = (of.w as f32, of.h as f32);
    let scale = (into.0 as f32 / w).min(into.1 as f32 / h).min(1.0);
    let side = |length: f32| ((length * scale).round() as u32).max(1);
    (side(w), side(h))
}

fn jpeg(pixels: &[u8], size: Size) -> Option<Vec<u8>> {
    let mut jpeg = Vec::with_capacity(pixels.len() / 12);
    let mut encoder = Encoder::new(&mut jpeg, QUALITY);
    encoder.set_sampling_factor(SamplingFactor::R_4_2_0);
    let (w, h) = (size.0 as u16, size.1 as u16);
    encoder.encode(pixels, w, h, ColorType::Bgra).ok()?;
    Some(jpeg)
}

fn is_black(pixels: &[u8]) -> bool {
    (pixels.as_chunks::<4>().0.iter()).all(|pixel| pixel[..3].iter().all(|colour| *colour <= BLACK))
}

/// Windows draws nothing of a minimized window, so the one that is watched is put below the others instead. If the user
/// minimizes it again at once, it is left alone.
#[derive(Default)]
struct Raiser {
    brought: Option<Instant>,
    alone: Option<String>,
}

impl Raiser {
    /// Whether the window is to be brought back now.
    fn may(&mut self, window: &str, now: Instant) -> bool {
        if self.alone.as_deref() == Some(window) {
            return false;
        }
        if (self.brought).is_some_and(|at| now.duration_since(at) < INSISTS) {
            self.alone = Some(window.into());
            return false;
        }
        self.brought = Some(now);
        true
    }

    fn is_open(&mut self, window: &str) {
        self.alone.take_if(|alone| alone == window);
    }
}

fn run(deck: &Deck, which: &Wish, stream: &Stream) {
    // SAFETY: a plain call. Without it there is no Windows Runtime on a thread that nobody made ready for it.
    let _ = unsafe { CoIncrementMTAUsage() };
    let Ok(mut painter) = Painter::new() else {
        stream.tell(Standing::Nothing, None);
        // Else every question would try it again at once.
        std::thread::sleep(IDLE);
        return;
    };
    let curtain = Curtain::open();
    let mut told = Instant::now();
    let mut scene: Option<Scene> = None;
    // The size of the window that is about to be watched anew.
    let mut known: Option<SizeInt32> = None;
    let mut searched: Option<Instant> = None;
    let mut due = Instant::now();
    // What was drawn last, and when it last was something else.
    let mut drawn: (Option<(Area, Size)>, Vec<u8>) = Default::default();
    let mut moved = Instant::now();
    // When the picture last had any light in it.
    let mut lit = Instant::now();
    let mut raiser = Raiser::default();
    // By the clock, which runs faster than pictures come, also when Deck is started again.
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let mut number = now.unwrap_or_default().as_millis() as u64;
    while let Some(size) = stream.size() {
        if searched.is_none_or(|at| at.elapsed() >= SEARCH) {
            searched = Some(Instant::now());
            let source = deck.live.player.source();
            let windows = windows_open::all();
            let at = find::target(&windows, which.window.as_deref(), source.as_ref());
            let Some(at) = at else {
                scene = None;
                stream.tell(Standing::Nothing, None);
                std::thread::sleep(SEARCH);
                continue;
            };
            let window = &windows[at];
            if window.small {
                scene = None;
                if raiser.may(&window.id, Instant::now()) && find::bring_behind(window) {
                    // It is there after a moment.
                    std::thread::sleep(SEARCH);
                    searched = None;
                    continue;
                }
                stream.tell(Standing::Small, Some(&window.id));
                std::thread::sleep(SEARCH);
                continue;
            }
            raiser.is_open(&window.id);
            let title = source.as_ref().map_or("", |source| &source.title);
            if (scene.as_ref())
                .is_none_or(|scene| scene.window != window.id || scene.title != title)
            {
                scene = Scene::new(&painter, window, title, known.take());
                moved = Instant::now();
                (told, lit) = (moved, moved);
            }
            let plays = which.window.is_none() && source.is_some_and(|source| source.playing);
            let still = moved.elapsed();
            let covered = still > MISSED && find::is_covered(&windows, at);
            if covered
                && told.elapsed() > TOLD.min(still)
                && let Some(curtain) = &curtain
            {
                curtain.again();
                told = Instant::now();
            }
            let standing = match plays {
                true if still > STILL && covered => Standing::Covered,
                true if lit.elapsed() > STILL => Standing::Dark,
                true if still > STILL => Standing::Still,
                _ => Standing::Fine,
            };
            stream.tell(standing, None);
        }
        let Some(now) = &mut scene else {
            std::thread::sleep(SEARCH);
            searched = None;
            continue;
        };
        // The newest is taken when it is time for it, so nothing that came meanwhile is shown late.
        std::thread::sleep(due.saturating_duration_since(Instant::now()));
        let seen = match now.watch.look(&painter, Duration::from_millis(100)) {
            Ok(Seen::Resized(size)) => {
                known = Some(size);
                scene = None;
                searched = None;
                continue;
            }
            Ok(seen) => seen,
            Err(_) => {
                // The graphics card may have been reset.
                let Ok(new) = Painter::new() else { return };
                (painter, scene, searched) = (new, None, None);
                std::thread::sleep(SEARCH);
                continue;
            }
        };
        if seen == Seen::New {
            due = Instant::now() + PACE;
            if !which.whole && now.search(&mut painter).is_err() {
                scene = None;
                continue;
            }
        }
        let part = now.video.unwrap_or_else(|| now.all());
        let size = fit(&part, size);
        if seen != Seen::New && drawn.0 == Some((part, size)) {
            continue;
        }
        let Ok(pixels) = painter.draw(now.watch.picture(), part, size) else {
            scene = None;
            continue;
        };
        if pixels == drawn.1 && drawn.0 == Some((part, size)) {
            continue;
        }
        moved = Instant::now();
        if !is_black(&pixels) {
            lit = moved;
        }
        if let Some(jpeg) = jpeg(&pixels, size) {
            number += 1;
            stream.shot.send_replace(Shot {
                number,
                jpeg: jpeg.into(),
                standing: Standing::Fine,
                window: None,
            });
        }
        drawn = (Some((part, size)), pixels);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_fits_the_device_and_is_never_blown_up() {
        let of = |w, h| Area { x: 0, y: 0, w, h };
        assert_eq!(fit(&of(1920, 1080), (1280, 800)), (1280, 720));
        assert_eq!(fit(&of(640, 360), (1280, 800)), (640, 360));
        assert_eq!(fit(&of(1000, 2000), (1280, 800)), (400, 800));
    }

    #[test]
    fn a_window_is_brought_back_unless_the_user_insists() {
        let mut raiser = Raiser::default();
        let start = Instant::now();
        let after = |seconds| start + Duration::from_secs(seconds);
        assert!(raiser.may("a", start));
        raiser.is_open("a");
        // Minimized again at once: it stays there, until the user opens it.
        assert!(!raiser.may("a", after(3)));
        assert!(!raiser.may("a", after(60)));
        raiser.is_open("b");
        assert!(!raiser.may("a", after(61)));
        raiser.is_open("a");
        assert!(raiser.may("a", after(62)));
    }

    #[test]
    fn a_picture_without_any_light_is_black() {
        let mut pixels = [16, 16, 16, 255].repeat(50);
        assert!(is_black(&pixels));
        pixels[81] = 90;
        assert!(!is_black(&pixels));
    }

    #[test]
    fn a_picture_becomes_a_jpeg() {
        let jpeg = jpeg(&[200; 33 * 17 * 4], (33, 17)).unwrap();
        assert!(jpeg.starts_with(&[0xff, 0xd8]));
    }

    #[test]
    fn it_is_drawn_for_the_largest_that_looks() {
        let stream = Stream {
            shot: watch::Sender::default(),
            asked: Mutex::default(),
        };
        assert_eq!(stream.size(), None);
        stream.ask((400, 300));
        stream.ask((1280, 200));
        stream.ask((400, 300));
        assert_eq!(stream.size(), Some((1280, 300)));
        assert_eq!(lock(&stream.asked).len(), 2);
    }
}
