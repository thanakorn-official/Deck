//! The batteries of everything that is connected to this PC, from the Battery program. It writes down what it
//! reads while it runs, and takes the file away when it is quit.

use serde_json::Value;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

/// Battery looks every minute at least. Without a newer word it does not run any more.
const OLD: Duration = Duration::from_secs(5 * 60);

pub struct Batteries {
    file: Option<PathBuf>,
}

impl Batteries {
    pub fn here() -> Self {
        let folder = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        Self {
            file: folder.map(|folder| folder.join("app.noah.battery/devices.json")),
        }
    }

    /// The devices as Battery lists them; null while it does not run.
    pub fn read(&self) -> Value {
        self.look().unwrap_or_default()
    }

    fn look(&self) -> Option<Value> {
        let file = self.file.as_ref()?;
        let written = std::fs::metadata(file).ok()?.modified().ok()?;
        // A clock that was set back makes it one from the future, which is not old.
        let age = SystemTime::now()
            .duration_since(written)
            .unwrap_or_default();
        if age > OLD {
            return None;
        }
        let list: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
        list.is_array().then_some(list)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_what_battery_wrote_lately_counts() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("devices.json");
        let batteries = Batteries {
            file: Some(file.clone()),
        };
        assert_eq!(batteries.read(), Value::Null);
        std::fs::write(&file, r#"[{"id":"m","level":40}]"#).unwrap();
        assert_eq!(batteries.read(), json!([{ "id": "m", "level": 40 }]));
        let old = SystemTime::now() - OLD - Duration::from_secs(5);
        let open = std::fs::File::options().write(true).open(&file).unwrap();
        open.set_modified(old).unwrap();
        drop(open);
        assert_eq!(batteries.read(), Value::Null);
        std::fs::write(&file, "{}").unwrap();
        assert_eq!(batteries.read(), Value::Null);
    }
}
