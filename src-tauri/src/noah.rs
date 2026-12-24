//! What NOAH offers while it runs: the usage of the AI plans and the installed programs. NOAH writes
//! where it is and its pass to a file only this user can read.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// NOAH itself asks the AI programs at most every few minutes.
const USAGE_AGE: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Program {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    /// NOAH does not run, or is too old to know the question.
    Away,
    NotInstalled,
    Failed,
}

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

    fn ask(
        &self,
        method: reqwest::Method,
        path: &str,
        wait: u64,
    ) -> Result<reqwest::RequestBuilder, Trouble> {
        let text = (self.file.as_ref())
            .and_then(|file| std::fs::read(file).ok())
            .ok_or(Trouble::Away)?;
        let door: Door = serde_json::from_slice(&text).map_err(|_| Trouble::Away)?;
        if !door.url.starts_with("http://127.0.0.1:") {
            return Err(Trouble::Away);
        }
        Ok(self
            .http
            .request(method, format!("{}{path}", door.url))
            .bearer_auth(door.token)
            .timeout(Duration::from_secs(wait)))
    }

    async fn get(&self, path: &str, wait: u64) -> Option<Value> {
        let answer = self.ask(reqwest::Method::GET, path, wait).ok()?;
        let answer = answer.send().await.ok()?.error_for_status().ok()?;
        answer.json().await.ok()
    }

    /// The installed programs; none while NOAH is away.
    pub async fn programs(&self) -> Option<Vec<Program>> {
        let mut answer = self.get("/programs", 5).await?;
        serde_json::from_value(answer["programs"].take()).ok()
    }

    pub async fn open(&self, id: &str) -> Result<(), Trouble> {
        let ask = self.ask(reqwest::Method::POST, &format!("/programs/{id}/open"), 10)?;
        let answer = ask.send().await.map_err(|_| Trouble::Away)?;
        match answer.status().as_u16() {
            200..300 => Ok(()),
            404 => Err(Trouble::NotInstalled),
            _ => Err(Trouble::Failed),
        }
    }

    /// The last known usage, at once.
    pub fn usage(&self) -> Value {
        crate::lock(&self.usage).0.clone()
    }

    /// Asks again when the answer is old. The first one takes a while, as NOAH starts each AI program.
    pub async fn refresh_usage(&self) {
        let fresh = |asked: Option<Instant>| asked.is_some_and(|at| at.elapsed() < USAGE_AGE);
        let Ok(_asking) = self.asking.try_lock() else {
            return;
        };
        if fresh(crate::lock(&self.usage).1) {
            return;
        }
        let answer = self.get("/usage", 90).await;
        let providers = answer.map(|mut answer| answer["providers"].take());
        *crate::lock(&self.usage) = (providers.unwrap_or_default(), Some(Instant::now()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::Path;
    use axum::http::{HeaderMap, StatusCode};
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use serde_json::json;

    #[tokio::test]
    async fn noah_is_asked_with_its_pass() {
        let router = Router::new()
            .route(
                "/v1/usage",
                get(|headers: HeaderMap| async move {
                    Json(json!({ "providers": [headers["authorization"].to_str().unwrap()] }))
                }),
            )
            .route(
                "/v1/programs",
                get(|| async { Json(json!({ "programs": [{ "id": "cast", "name": "Cast" }] })) }),
            )
            .route(
                "/v1/programs/{id}/open",
                post(|Path(id): Path<String>| async move {
                    match id.as_str() {
                        "cast" => StatusCode::NO_CONTENT,
                        "broken" => StatusCode::INTERNAL_SERVER_ERROR,
                        _ => StatusCode::NOT_FOUND,
                    }
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, router).await });
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("service.json");
        let noah = Noah::new(Some(file.clone()));
        assert_eq!(noah.open("cast").await, Err(Trouble::Away));
        assert_eq!(noah.programs().await, None);

        let door = json!({ "url": format!("http://{address}/v1"), "token": "x" });
        std::fs::write(&file, door.to_string()).unwrap();
        assert_eq!(noah.programs().await.unwrap()[0].name, "Cast");
        assert_eq!(noah.open("cast").await, Ok(()));
        assert_eq!(noah.open("broken").await, Err(Trouble::Failed));
        assert_eq!(noah.open("other").await, Err(Trouble::NotInstalled));
        assert_eq!(noah.usage(), Value::Null);
        noah.refresh_usage().await;
        assert_eq!(noah.usage(), json!(["Bearer x"]));

        // A file that names another computer is not believed.
        let door = json!({ "url": "http://192.0.2.1/v1", "token": "x" });
        std::fs::write(&file, door.to_string()).unwrap();
        assert_eq!(noah.open("cast").await, Err(Trouble::Away));
    }
}
