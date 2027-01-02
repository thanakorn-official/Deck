//! What plays on this PC, as Windows knows it from the program that plays it.

use serde::Serialize;
use std::sync::Mutex;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Sessions,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
use windows::core::Result;

/// A cover larger than this is not worth the wait.
const LARGEST: u64 = 3_000_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Media {
    pub title: String,
    pub artist: String,
    pub playing: bool,
    /// The address of the cover, which changes with it.
    pub art: Option<String>,
    #[serde(flatten)]
    pub course: Option<Course>,
}

/// How far a song is, in milliseconds: at `position` of its `length` at the time `since`, counted from 1970.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Course {
    pub length: i64,
    pub position: i64,
    pub since: i64,
}

/// Programs say again and again where they are, and never to the millisecond. The phone goes on by itself from what it
/// heard first, and need not hear of less than this.
const SLACK: i64 = 1500;

impl Course {
    fn new(length: i64, position: i64, since: i64, playing: bool) -> Option<Self> {
        let position = position.clamp(0, length.max(0));
        (length > 0).then_some(if playing {
            // When it would have begun: this stays the same for as long as it plays.
            Self {
                length,
                position: 0,
                since: since - position,
            }
        } else {
            Self {
                length,
                position,
                since: 0,
            }
        })
    }

    fn is_near(&self, other: &Self) -> bool {
        self.length == other.length
            && (self.since == 0) == (other.since == 0)
            && (self.position - other.position).abs() < SLACK
            && (self.since - other.since).abs() < SLACK
    }
}

/// Which program plays what.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Source {
    /// How Windows knows the program.
    pub app: String,
    pub title: String,
    pub playing: bool,
}

pub struct Cover {
    pub name: String,
    pub bytes: Vec<u8>,
    pub kind: String,
}

/// Keeps the cover, so it is read once for each song.
#[derive(Default)]
pub struct Player {
    sessions: Mutex<Option<Sessions>>,
    cover: Mutex<Option<Cover>>,
    /// Of which song the phones heard how far it is.
    told: Mutex<Option<(String, Course)>>,
}

impl Player {
    /// None when nothing plays or waits to go on.
    pub fn read(&self) -> Option<Media> {
        self.now().ok()
    }

    /// None when nothing plays or waits to go on.
    pub fn source(&self) -> Option<Source> {
        let session = self.session().ok()?;
        Some(Source {
            app: session.SourceAppUserModelId().ok()?.to_string(),
            title: (session.TryGetMediaPropertiesAsync().ok()?.join())
                .and_then(|properties| properties.Title())
                .map(|title| title.to_string())
                .unwrap_or_default(),
            playing: is_playing(&session).unwrap_or(false),
        })
    }

    fn session(&self) -> Result<Session> {
        let mut kept = crate::lock(&self.sessions);
        let sessions = match &*kept {
            Some(sessions) => sessions,
            None => kept.insert(Sessions::RequestAsync()?.join()?),
        };
        sessions.GetCurrentSession()
    }

    fn now(&self) -> Result<Media> {
        let session = self.session()?;
        let properties = session.TryGetMediaPropertiesAsync()?.join()?;
        let title = properties.Title()?.to_string();
        let artist = properties.Artist()?.to_string();
        let name = name(&title, &artist);
        let known = (crate::lock(&self.cover).as_ref()).is_some_and(|cover| cover.name == name);
        if !known {
            // A program may name the song before it has the cover, so a miss is tried again.
            let found = (properties.Thumbnail().and_then(|art| cover(&art)).ok())
                .filter(|(bytes, _)| !bytes.is_empty());
            *crate::lock(&self.cover) = found.map(|(bytes, kind)| Cover {
                name: name.clone(),
                bytes,
                kind,
            });
        }
        let has = crate::lock(&self.cover).is_some();
        let playing = is_playing(&session)?;
        // Not every program says it.
        let course = course(&session, playing).ok().flatten();
        Ok(Media {
            title,
            artist,
            playing,
            course: self.steady(&name, course),
            art: has.then(|| format!("/api/art/{name}")),
        })
    }

    /// What was told before, unless it is not so any more.
    fn steady(&self, song: &str, course: Option<Course>) -> Option<Course> {
        let mut told = crate::lock(&self.told);
        let same = (told.as_ref())
            .filter(|(of, before)| of == song && course.is_some_and(|now| now.is_near(before)));
        if same.is_none() {
            *told = course.map(|course| (song.into(), course));
        }
        told.as_ref().map(|(_, course)| *course)
    }

    pub fn cover(&self, name: &str) -> Option<(Vec<u8>, String)> {
        let cover = crate::lock(&self.cover);
        let cover = cover.as_ref().filter(|cover| cover.name == name)?;
        Some((cover.bytes.clone(), cover.kind.clone()))
    }
}

fn is_playing(session: &Session) -> Result<bool> {
    Ok(session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing)
}

fn course(session: &Session, playing: bool) -> Result<Option<Course>> {
    /// Windows counts in ten millionths of a second, and from the year 1601.
    const MILLI: i64 = 10_000;
    const BEFORE_1970: i64 = 11_644_473_600_000;
    let line = session.GetTimelineProperties()?;
    let start = line.StartTime()?.Duration;
    let [length, position] =
        [line.EndTime()?, line.Position()?].map(|at| (at.Duration - start) / MILLI);
    let since = line.LastUpdatedTime()?.UniversalTime / MILLI - BEFORE_1970;
    Ok(Course::new(length, position, since, playing))
}

fn name(title: &str, artist: &str) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hash = DefaultHasher::new();
    (title, artist).hash(&mut hash);
    format!("{:016x}", hash.finish())
}

fn cover(art: &IRandomAccessStreamReference) -> Result<(Vec<u8>, String)> {
    let stream = art.OpenReadAsync()?.join()?;
    let size = stream.Size()?;
    if size > LARGEST {
        return Ok(Default::default());
    }
    let reader = DataReader::CreateDataReader(&stream)?;
    reader.LoadAsync(size as u32)?.join()?;
    let mut bytes = vec![0; size as usize];
    reader.ReadBytes(&mut bytes)?;
    // Only a picture goes to the phone as one.
    let kind = match bytes.as_slice() {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [0xff, 0xd8, ..] => "image/jpeg",
        _ => return Ok(Default::default()),
    };
    Ok((bytes, kind.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asking_what_plays_never_fails_loudly() {
        let player = Player::default();
        let now = player.read();
        let cover = |art: String| player.cover(art.trim_start_matches("/api/art/"));
        assert!(now.is_none_or(|media| media.art.is_none_or(|art| cover(art).is_some())));
        assert!(player.cover("nothing").is_none());
    }

    #[test]
    fn a_song_that_goes_on_is_told_once() {
        let player = Player::default();
        let at = |position, since| Course::new(200_000, position, since, true);
        let first = player.steady("a", at(10_000, 1_000_000));
        assert_eq!(
            first,
            Some(Course {
                length: 200_000,
                position: 0,
                since: 990_000
            })
        );
        // Three seconds later, a little early.
        assert_eq!(player.steady("a", at(13_400, 1_003_000)), first);
        // Moved on by hand, then paused, then another song, then none.
        assert_eq!(
            player.steady("a", at(60_000, 1_004_000)).unwrap().since,
            944_000
        );
        let paused = Course::new(200_000, 61_000, 1_005_000, false);
        assert_eq!(player.steady("a", paused).unwrap().position, 61_000);
        assert_eq!(
            player.steady("b", at(10_000, 1_000_000)).unwrap().since,
            990_000
        );
        assert_eq!(player.steady("b", None), None);
        assert_eq!(Course::new(0, 5, 5, true), None);
    }
}
