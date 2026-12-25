//! What plays on this PC, as Windows knows it from the program that plays it.

use serde::Serialize;
use std::sync::Mutex;
use windows::Media::Control::{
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
    /// Changes with the cover, which the phone asks for by this name.
    pub art: Option<String>,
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
}

impl Player {
    /// None when nothing plays or waits to go on.
    pub fn read(&self) -> Option<Media> {
        self.now().ok()
    }

    fn now(&self) -> Result<Media> {
        let sessions = {
            let mut kept = crate::lock(&self.sessions);
            match &*kept {
                Some(sessions) => sessions.clone(),
                None => kept.insert(Sessions::RequestAsync()?.join()?).clone(),
            }
        };
        let session = sessions.GetCurrentSession()?;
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
        Ok(Media {
            title,
            artist,
            playing: session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing,
            art: has.then_some(name),
        })
    }

    pub fn cover(&self, name: &str) -> Option<(Vec<u8>, String)> {
        let cover = crate::lock(&self.cover);
        let cover = cover.as_ref().filter(|cover| cover.name == name)?;
        Some((cover.bytes.clone(), cover.kind.clone()))
    }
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
        assert!(now.is_none_or(|media| media.art.is_none_or(|art| player.cover(&art).is_some())));
        assert!(player.cover("nothing").is_none());
    }
}
