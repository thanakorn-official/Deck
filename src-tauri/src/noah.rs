//! What NOAH knows while it runs: the usage of the AI plans. NOAH writes where it is and its pass to a file only
//! this user can read.

use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// NOAH itself asks the AI programs at most every few minutes.
const USAGE_AGE: Duration = Duration::from_secs(30);
/// Once NOAH is opened its figures are wanted at once, and looking for it costs next to nothing.
const AWAY_AGE: Duration = Duration::from_secs(2);

#[derive(Deserialize)]
struct Door {
    url: String,
    token: String,
}

pub struct Noah {
    file: Option<PathBuf>,
    http: reqwest::Client,
    /// The last answer, and when it was asked for.
    usage: Mutex<(Value, Option<Instant>)>,
    asking: tokio::sync::Mutex<()>,
}

impl Noah {
    pub fn new(file: Option<PathBuf>) -> Self {
        Self {
            file,
            // The proxy settings are for the internet, not for this PC.
            http: reqwest::Client::builder()
                .no_proxy()
                .build()
                .unwrap_or_default(),
            usage: Mutex::new((Value::Null, None)),
            asking: tokio::sync::Mutex::default(),
        }
    }

    pub fn here() -> Self {
        let folder = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        Self::new(folder.map(|folder| folder.join("app.noah.hub/service.json")))
    }

    /// None while NOAH does not run, or is too old to know the question.
    async fn get(&self, path: &str, wait: u64) -> Option<Value> {
        let text = std::fs::read(self.file.as_ref()?).ok()?;
        let door: Door = serde_json::from_slice(&text).ok()?;
        if !door.url.starts_with("http://127.0.0.1:") {
            return None;
        }
        let ask = (self.http.get(format!("{}{path}", door.url)))
            .bearer_auth(door.token)
            .timeout(Duration::from_secs(wait));
        let answer = ask.send().await.ok()?.error_for_status().ok()?;
        answer.json().await.ok()
    }

    /// The last known usage, at once; null while there is none.
    pub fn usage(&self) -> Value {
        crate::lock(&self.usage).0.clone()
    }

    /// Asks again when the answer is old. The first one takes a while, as NOAH starts each AI program.
    pub async fn refresh_usage(&self) {
        let Ok(_asking) = self.asking.try_lock() else {
            return;
        };
        {
            let (known, asked) = &*crate::lock(&self.usage);
            let age = if known.is_null() { AWAY_AGE } else { USAGE_AGE };
            if asked.is_some_and(|at| at.elapsed() < age) {
                return;
            }
        }
        let answer = self.get("/usage", 90).await;
        let providers = answer.map(|mut answer| answer["providers"].take());
        *crate::lock(&self.usage) = (providers.unwrap_or_default(), Some(Instant::now()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderMap;
    use axum::routing::get;
    use axum::{Json, Router};
    use serde_json::json;

    #[tokio::test]
    async fn noah_is_asked_with_its_pass() {
        let router = Router::new().route(
            "/v1/usage",
            get(|headers: HeaderMap| async move {
                Json(json!({ "providers": [headers["authorization"].to_str().unwrap()] }))
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, router).await });
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("service.json");
        let door = json!({ "url": format!("http://{address}/v1"), "token": "x" }).to_string();

        let noah = Noah::new(Some(file.clone()));
        noah.refresh_usage().await;
        assert_eq!(noah.usage(), Value::Null);
        // It was not there a moment ago, so it is looked for again only after a while.
        std::fs::write(&file, &door).unwrap();
        noah.refresh_usage().await;
        assert_eq!(noah.usage(), Value::Null);
        tokio::time::sleep(AWAY_AGE).await;
        noah.refresh_usage().await;
        assert_eq!(noah.usage(), json!(["Bearer x"]));

        // A file that names another computer is not believed.
        let other = json!({ "url": "http://192.0.2.1/v1", "token": "x" });
        std::fs::write(&file, other.to_string()).unwrap();
        let noah = Noah::new(Some(file));
        noah.refresh_usage().await;
        assert_eq!(noah.usage(), Value::Null);
    }
}
