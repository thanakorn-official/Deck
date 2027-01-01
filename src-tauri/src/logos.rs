//! The pictures of programs, drawn by Windows (see `noah_kit::apps`) and kept for the phones.

use crate::lock;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A program that has no picture now may be installed later.
const LOOK_AGAIN: Duration = Duration::from_secs(300);

/// Each picture is drawn once. A phone asks for it by a name that changes with the picture.
#[derive(Default)]
pub struct Logos {
    names: Mutex<HashMap<String, (Option<String>, Instant)>>,
    pictures: Mutex<HashMap<String, Vec<u8>>>,
}

impl Logos {
    /// The name of the picture of what is at this path, or none without one.
    pub fn name(&self, path: &str, draw: impl FnOnce(&str) -> Option<Vec<u8>>) -> Option<String> {
        if let Some((name, since)) = lock(&self.names).get(path)
            && (name.is_some() || since.elapsed() < LOOK_AGAIN)
        {
            return name.clone();
        }
        let name = draw(path).map(|picture| {
            let name: String = Sha256::digest(&picture)[..8]
                .iter()
                .map(|byte| format!("{byte:02x}"))
                .collect();
            lock(&self.pictures).insert(name.clone(), picture);
            name
        });
        lock(&self.names).insert(path.into(), (name.clone(), Instant::now()));
        name
    }

    pub fn picture(&self, name: &str) -> Option<Vec<u8>> {
        lock(&self.pictures).get(name).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_drawn_once() {
        let logos = Logos::default();
        let name = logos.name("a", |_| Some(vec![1, 2])).unwrap();
        assert_eq!(
            logos.name("a", |_| panic!("again")).as_deref(),
            Some(&*name)
        );
        assert_eq!(logos.picture(&name), Some(vec![1, 2]));
        assert_eq!(logos.name("b", |_| None), None);
        assert_eq!(logos.name("b", |_| panic!("again")), None);
        assert_eq!(logos.picture("other"), None);
    }
}
