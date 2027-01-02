//! The page on the phones and what its buttons ask for. Over USB it is reached at the phone's own
//! localhost; over Wi-Fi only by devices that were paired with a code from this PC's screen.

use crate::deck::Deck;
use crate::hands::{Act, Done, Failure};
use crate::live::{address, own_mics, own_speakers};
use crate::pcs::{Guest, Question, read_id};
use crate::programs::CAST;
use crate::settings::{Action, MOST_SCREENS, OWN, Power, Screen, Show};
use crate::sound;
use crate::video::{Shot, Standing, Video, Wish};
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Extension, Json, Router};
use castnoah_share::wire::{Id, Rights};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddrV4;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::watch;

const COOKIE: &str = "deck";
/// 400 days, the longest that browsers keep one.
const COOKIE_AGE: u32 = 34_560_000;
const PAGE_RULES: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-ancestors 'none'";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Way {
    Usb,
    Wifi,
    /// From the Deck of another PC, which Cast leads here.
    Pc,
}

/// Who asks.
#[derive(Clone)]
enum Who {
    /// Whatever is plugged into this PC, and this PC.
    Cable,
    /// A device with this pass, if it has any.
    Paired(Option<String>),
    /// The panels of another PC.
    Pc(Id),
}

#[derive(Clone)]
struct Door {
    deck: Arc<Deck>,
    way: Way,
    port: u16,
}

impl Door {
    /// Whether it may use the panel now. This is asked again for as long as it listens.
    fn admits(&self, who: &Who) -> Result<(), (StatusCode, &'static str)> {
        match who {
            Who::Cable => Ok(()),
            // A connection from before Wi-Fi was turned off may still be open.
            Who::Paired(_) if !self.deck.settings().wifi => Err((StatusCode::FORBIDDEN, "off")),
            Who::Paired(Some(pass)) if self.deck.knows(pass) => Ok(()),
            Who::Paired(_) => Err((StatusCode::UNAUTHORIZED, "unpaired")),
            Who::Pc(id) if self.rights(*id).deck => Ok(()),
            Who::Pc(_) => Err((StatusCode::FORBIDDEN, "pcNotAllowed")),
        }
    }

    /// What the user lets another PC do with this one, as Cast has it.
    fn rights(&self, id: Id) -> Rights {
        self.deck.pcs.allowed(id)
    }
}

/// Whether the browser meant this server. A web page elsewhere can send requests here, but not with our
/// address as its own, and a name that was made to lead here is not an address.
fn is_ours(way: Way, port: u16, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|value| value.to_str().ok());
    let Some(host) = text(header::HOST) else {
        return false;
    };
    let host_is_ours = match way {
        Way::Usb => host == format!("localhost:{port}") || host == format!("127.0.0.1:{port}"),
        Way::Wifi => host
            .parse::<SocketAddrV4>()
            .is_ok_and(|address| address.port() == port),
        Way::Pc => false,
    };
    let origin_is_ours = match headers.get(header::ORIGIN) {
        None => true,
        Some(origin) => origin.as_bytes() == format!("http://{host}").as_bytes(),
    };
    host_is_ours && origin_is_ours
}

fn pass(headers: &HeaderMap) -> Option<&str> {
    (headers.get_all(header::COOKIE).iter())
        .filter_map(|value| value.to_str().ok())
        .flat_map(|cookies| cookies.split(';'))
        .find_map(|cookie| cookie.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

fn refuse(status: StatusCode, error: &str) -> Response {
    (status, Json(json!({ "error": error }))).into_response()
}

async fn guard(State(door): State<Door>, mut request: Request, next: Next) -> Response {
    let headers = request.headers();
    let path = request.uri().path();
    let is_api = path.starts_with("/api/") || path.starts_with("/pc/");
    // No browser comes from another PC, only the Deck there, and Cast knows that it has the key.
    if (door.way != Way::Pc && !is_ours(door.way, door.port, headers))
        // A header of our own cannot be sent from another web page without asking first.
        || (is_api && request.method() != "GET" && !headers.contains_key("x-deck"))
    {
        return refuse(StatusCode::FORBIDDEN, "forbidden");
    }
    let who = match door.way {
        Way::Usb => Who::Cable,
        Way::Wifi => Who::Paired(pass(headers).map(String::from)),
        Way::Pc => match request.extensions().get() {
            Some(ConnectInfo(Guest(id))) => Who::Pc(*id),
            None => return refuse(StatusCode::FORBIDDEN, "forbidden"),
        },
    };
    if let Err((status, why)) = door.admits(&who) {
        // The page itself, and the way to get a pass.
        let open = status == StatusCode::UNAUTHORIZED && (!is_api || path == "/api/pair");
        if !open {
            return refuse(status, why);
        }
    }
    request.extensions_mut().insert(who);
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers
        .entry(header::CACHE_CONTROL)
        .or_insert(HeaderValue::from_static("no-store"));
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(PAGE_RULES),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

async fn file(State(door): State<Door>, uri: Uri) -> Response {
    let path = match uri.path() {
        "/" => "/deck.html",
        // The window on this PC is none of the phones' business.
        "/index.html" => return StatusCode::NOT_FOUND.into_response(),
        path => path,
    };
    let Some((bytes, kind)) = (door.deck.files)(path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut headers = HeaderMap::new();
    if let Ok(kind) = kind.parse() {
        headers.insert(header::CONTENT_TYPE, kind);
    }
    // Vite puts a hash of the content in these names.
    if path.starts_with("/assets/") {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("max-age=31536000, immutable"),
        );
    }
    (headers, bytes).into_response()
}

/// What a phone may see: how the tiles look, never what they do.
async fn layout(State(door): State<Door>) -> Response {
    // The pictures of the programs may have to be drawn first.
    match blocking(&door.deck, seen).await {
        Some(seen) => Json(seen).into_response(),
        None => refuse(StatusCode::INTERNAL_SERVER_ERROR, "refused"),
    }
}

fn seen(deck: &Deck) -> Value {
    let revision = deck.revision();
    let settings = deck.settings();
    let mut pages = json!(settings.pages);
    for (page, known) in (pages.as_array_mut().into_iter().flatten()).zip(&settings.pages) {
        let tiles = page["tiles"].as_array_mut().into_iter().flatten();
        for (tile, known) in tiles.zip(&known.tiles) {
            let Show::Button { icon, action, .. } = &known.show else {
                continue;
            };
            if let Some(tile) = tile.as_object_mut() {
                tile.remove("action");
                if icon == OWN {
                    tile.insert("own".into(), own(deck, action));
                }
                // What ends the work on this PC is not done by a finger that slipped.
                if let Action::Power { what } = action
                    && *what != Power::ScreenOff
                {
                    tile.insert("sure".into(), json!(what));
                }
            }
        }
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    json!({
        "revision": revision, "version": env!("CARGO_PKG_VERSION"),
        // By this a phone whose clock goes wrong still knows how long ago something was.
        "now": now.unwrap_or_default().as_millis() as u64,
        "language": settings.language, "swipe": settings.swipe, "pages": pages,
    })
}

/// What the program of a button looks like.
fn own(deck: &Deck, action: &Action) -> Value {
    match action {
        Action::Program { id } => json!({ "program": id }),
        Action::Launch { path, .. } => deck
            .logo(path)
            .map_or(Value::Null, |name| json!({ "logo": address(&name) })),
        _ => Value::Null,
    }
}

/// How often a phone hears that this PC is still there, and is asked for its pass again.
const BEAT: Duration = Duration::from_secs(2);

/// Tells a phone what changes, for as long as it listens and may.
async fn live(State(door): State<Door>, Extension(who): Extension<Who>) -> Response {
    let follow = door.deck.live.follow();
    let start = (door, follow, who, HashMap::<&str, Value>::new(), true);
    let events =
        futures_util::stream::unfold(start, |(door, mut now, who, mut sent, first)| async move {
            // The first look may be an old one; what is new follows at once.
            let changed = first || tokio::time::timeout(BEAT, now.changed()).await.is_ok();
            door.admits(&who).ok()?;
            let mut parts = serde_json::Map::new();
            if changed {
                for (name, value) in now.borrow_and_update().parts() {
                    if sent.get(name) != Some(&value) {
                        sent.insert(name, value.clone());
                        parts.insert(name.into(), value);
                    }
                }
            }
            let event = Event::default().data(Value::Object(parts).to_string());
            Some((Ok::<_, Infallible>(event), (door, now, who, sent, false)))
        });
    Sse::new(events).into_response()
}

/// The cover of what plays.
async fn art(State(door): State<Door>, Path(name): Path<String>) -> Response {
    let Some((bytes, kind)) = door.deck.live.player.cover(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let keep = "private, max-age=3600".to_string();
    (
        [(header::CONTENT_TYPE, kind), (header::CACHE_CONTROL, keep)],
        bytes,
    )
        .into_response()
}

#[derive(Deserialize)]
struct Look {
    /// The number of the picture that the phone has.
    #[serde(default)]
    after: u64,
    /// So many of the next ones are on their way to it already, and it wants the one after them.
    #[serde(default)]
    ahead: u8,
    w: u32,
    h: u32,
    window: Option<String>,
    #[serde(default)]
    whole: bool,
}

/// How long a phone waits for a new picture before it hears that there is none.
const PATIENCE: Duration = Duration::from_millis(1500);

/// Waits for the picture after the one with that number, or for one of those that follow it, or until there is none to
/// wait for.
async fn next(shots: &mut watch::Receiver<Shot>, after: u64, ahead: u8) -> Option<()> {
    let is_there = |shot: &Shot, after: u64| {
        let none = matches!(shot.standing, Standing::Nothing | Standing::Small);
        none || (shot.number > after && !shot.jpeg.is_empty())
    };
    // A phone that has none yet counts from the first it can get.
    let after = match after {
        0 => {
            let first = shots.wait_for(|shot| is_there(shot, 0)).await.ok()?;
            first.number.saturating_sub(1)
        }
        after => after,
    };
    let after = after + u64::from(ahead.min(4));
    shots.wait_for(|shot| is_there(shot, after)).await.ok()?;
    Some(())
}

/// The next picture of the video, as soon as there is one. A phone asks for the next when it has this one, so they
/// never pile up on the way.
async fn video(
    State(door): State<Door>,
    Extension(who): Extension<Who>,
    Query(look): Query<Look>,
) -> Response {
    // The pictures are of its screen, which Cast lets others see or not.
    if let Who::Pc(id) = who
        && !door.rights(id).see
    {
        return refuse(StatusCode::FORBIDDEN, "pcNotSeen");
    }
    let settings = door.deck.settings();
    let mut tiles = settings.pages.iter().flat_map(|page| &page.tiles);
    if !tiles.any(|tile| tile.show == Show::Video) {
        return refuse(StatusCode::FORBIDDEN, "off");
    }
    let which = Wish {
        window: look.window.filter(|window| !window.is_empty()),
        whole: look.whole,
    };
    let Some(mut shots) = Video::follow(&door.deck, which, (look.w, look.h)) else {
        return refuse(StatusCode::SERVICE_UNAVAILABLE, "refused");
    };
    let wait = next(&mut shots, look.after, look.ahead);
    let new = matches!(tokio::time::timeout(PATIENCE, wait).await, Ok(Some(())));
    let shot = shots.borrow().clone();
    let standing = match shot.standing {
        Standing::Nothing => return refuse(StatusCode::NOT_FOUND, "videoNone"),
        Standing::Small => {
            let about = json!({ "error": "videoSmall", "window": shot.window });
            return (StatusCode::CONFLICT, Json(about)).into_response();
        }
        Standing::Covered => "covered",
        Standing::Still => "still",
        Standing::Dark => "dark",
        Standing::Fine => "fine",
    };
    if !new {
        return (StatusCode::NO_CONTENT, [("x-standing", standing)]).into_response();
    }
    let about = [
        ("content-type", "image/jpeg".to_string()),
        ("x-number", shot.number.to_string()),
        ("x-standing", standing.to_string()),
    ];
    (about, shot.jpeg).into_response()
}

/// What a program looks like. The name changes with the picture, so a phone keeps it.
async fn logo(State(door): State<Door>, Path(name): Path<String>) -> Response {
    let Some(picture) = door.deck.logos.picture(&name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let keep = "private, max-age=31536000, immutable";
    (
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, keep),
        ],
        picture,
    )
        .into_response()
}

async fn blocking<T: Send + 'static>(
    deck: &Arc<Deck>,
    work: impl FnOnce(&Deck) -> T + Send + 'static,
) -> Option<T> {
    let deck = deck.clone();
    tokio::task::spawn_blocking(move || work(&deck)).await.ok()
}

/// Answers a press, and has the phones told what it changed.
fn done(door: &Door, done: Option<Done>) -> Response {
    door.deck.live.wake();
    match done.unwrap_or(Err(Failure::Refused)) {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(failure) => {
            let error = json!({ "error": failure });
            (StatusCode::INTERNAL_SERVER_ERROR, Json(error)).into_response()
        }
    }
}

#[derive(Deserialize)]
struct Press {
    id: String,
}

async fn press(State(door): State<Door>, Json(Press { id }): Json<Press>) -> Response {
    let settings = door.deck.settings();
    let mut tiles = settings.pages.into_iter().flat_map(|page| page.tiles);
    let Some(Show::Button { action, .. }) = tiles.find(|tile| tile.id == id).map(|tile| tile.show)
    else {
        return refuse(StatusCode::NOT_FOUND, "gone");
    };
    done(&door, perform(&door.deck, action).await)
}

/// Does what a button is for.
pub async fn perform(deck: &Arc<Deck>, action: Action) -> Option<Done> {
    blocking(deck, move |deck| deck.hands.act(&action)).await
}

#[derive(Deserialize)]
struct Open {
    program: String,
    hidden: bool,
}

/// Opens one of NOAH's programs, which a tile may be waiting for.
async fn open(State(door): State<Door>, Json(Open { program, hidden }): Json<Open>) -> Response {
    let open = move |deck: &Deck| deck.hands.open(&program, hidden);
    done(&door, blocking(&door.deck, open).await)
}

#[derive(Deserialize)]
struct One {
    id: u32,
    act: Act,
}

/// What a phone does not get to see it cannot touch either.
fn shows_notices(door: &Door) -> bool {
    door.deck.settings().notices == Some(true)
}

async fn notice(State(door): State<Door>, Json(One { id, act }): Json<One>) -> Response {
    if !shows_notices(&door) {
        return refuse(StatusCode::FORBIDDEN, "off");
    }
    done(
        &door,
        blocking(&door.deck, move |deck| deck.hands.notice(id, act)).await,
    )
}

#[derive(Deserialize)]
struct Clear {
    ids: Vec<u32>,
}

/// Puts away those that the phone showed, and not one that came meanwhile.
async fn clear(State(door): State<Door>, Json(Clear { ids }): Json<Clear>) -> Response {
    if !shows_notices(&door) {
        return refuse(StatusCode::FORBIDDEN, "off");
    }
    let clear = move |deck: &Deck| {
        // All of them are tried, whatever happens to one.
        let done = ids.iter().map(|id| deck.hands.notice(*id, Act::Dismiss));
        done.fold(Ok(()), Done::and)
    };
    done(&door, blocking(&door.deck, clear).await)
}

#[derive(Deserialize)]
struct Which {
    /// The microphone or speaker that the tile belongs to, if not to the one in use.
    of: Option<String>,
}

async fn mic(State(door): State<Door>, Json(Which { of }): Json<Which>) -> Response {
    done(
        &door,
        blocking(&door.deck, move |deck| {
            let settings = deck.settings();
            match of {
                None => deck.hands.toggle_mic(settings.past_mic.as_deref()),
                Some(of) if own_mics(&settings).contains(&of) => deck.hands.toggle_this_mic(&of),
                Some(_) => Err(Failure::Refused),
            }
        })
        .await,
    )
}

#[derive(Deserialize)]
struct Turn {
    id: String,
}

async fn window(State(door): State<Door>, Json(Turn { id }): Json<Turn>) -> Response {
    done(
        &door,
        blocking(&door.deck, move |deck| {
            // What a phone does not get to see it cannot touch either.
            let settings = deck.settings();
            let mut tiles = settings.pages.iter().flat_map(|page| &page.tiles);
            match tiles.any(|tile| matches!(tile.show, Show::Windows | Show::Video)) {
                true => deck.hands.turn_to(&id),
                false => Err(Failure::Refused),
            }
        })
        .await,
    )
}

#[derive(Deserialize)]
struct Bright {
    percent: u8,
}

async fn brightness(State(door): State<Door>, Json(Bright { percent }): Json<Bright>) -> Response {
    done(
        &door,
        blocking(&door.deck, move |deck| deck.hands.set_brightness(percent)).await,
    )
}

#[derive(Deserialize)]
struct Choice {
    way: sound::Way,
    id: String,
}

async fn device(State(door): State<Door>, Json(Choice { way, id }): Json<Choice>) -> Response {
    let choose = move |deck: &Deck| {
        deck.hands.choose(way, &id)?;
        if way == sound::Way::Input {
            let past = deck.hands.chosen_mic();
            // It was chosen all the same; only the switch of the microphone may stay with the other one.
            let _ = deck.change(|settings| settings.past_mic = past);
        }
        Ok(())
    };
    done(&door, blocking(&door.deck, choose).await)
}

/// A speaker without a tile of its own is not for a phone to touch.
fn known_speaker(deck: &Deck, of: Option<&str>) -> Done {
    match of {
        Some(of) if !own_speakers(&deck.settings()).iter().any(|own| own == of) => {
            Err(Failure::Refused)
        }
        _ => Ok(()),
    }
}

async fn speakers(State(door): State<Door>, Json(Which { of }): Json<Which>) -> Response {
    let toggle = move |deck: &Deck| {
        known_speaker(deck, of.as_deref())?;
        deck.hands.toggle_speakers(of.as_deref())
    };
    done(&door, blocking(&door.deck, toggle).await)
}

#[derive(Deserialize)]
struct Volume {
    percent: u8,
    of: Option<String>,
}

async fn volume(State(door): State<Door>, Json(Volume { percent, of }): Json<Volume>) -> Response {
    let set = move |deck: &Deck| {
        known_speaker(deck, of.as_deref())?;
        deck.hands.set_volume(of.as_deref(), percent)
    };
    done(&door, blocking(&door.deck, set).await)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Track {
    Previous,
    Play,
    Next,
}

#[derive(Deserialize)]
struct Media {
    track: Track,
}

async fn media(State(door): State<Door>, Json(Media { track }): Json<Media>) -> Response {
    let keys = match track {
        Track::Previous => "MediaTrackPrevious",
        Track::Play => "MediaPlayPause",
        Track::Next => "MediaTrackNext",
    };
    done(
        &door,
        perform(&door.deck, Action::Keys { keys: keys.into() }).await,
    )
}

/// A device says how much room it has, whenever that changes.
async fn screen(State(door): State<Door>, Json(mut screen): Json<Screen>) -> Response {
    if !screen.is_sound() {
        return refuse(StatusCode::BAD_REQUEST, "refused");
    }
    screen.name = screen.name.trim().chars().take(40).collect();
    let saved = door.deck.change(|settings| {
        settings.screens.retain(|known| known.id != screen.id);
        settings.screens.insert(0, screen);
        settings.screens.truncate(MOST_SCREENS);
    });
    match saved {
        Ok(()) => StatusCode::NO_CONTENT.into_response(),
        Err(_) => refuse(StatusCode::INTERNAL_SERVER_ERROR, "disk"),
    }
}

#[derive(Deserialize)]
struct Pair {
    code: String,
    name: String,
}

async fn pair(State(door): State<Door>, Json(Pair { code, name }): Json<Pair>) -> Response {
    let name: String = name.trim().chars().take(40).collect();
    let name = if name.is_empty() {
        "Wi-Fi".into()
    } else {
        name
    };
    match door.deck.pair(&code, &name) {
        Ok(Some(pass)) => {
            let cookie =
                format!("{COOKIE}={pass}; Path=/; HttpOnly; SameSite=Strict; Max-Age={COOKIE_AGE}");
            (StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]).into_response()
        }
        Ok(None) => refuse(StatusCode::FORBIDDEN, "code"),
        Err(_) => refuse(StatusCode::INTERNAL_SERVER_ERROR, "disk"),
    }
}

/// The other PCs that a panel can show the Deck of.
async fn pcs(State(door): State<Door>) -> Response {
    let view = |deck: &Deck| {
        let is_installed = || deck.hands.programs().iter().any(|one| one.id == CAST);
        deck.pcs.view(is_installed)
    };
    match blocking(&door.deck, view).await {
        Some(view) => Json(view).into_response(),
        None => refuse(StatusCode::INTERNAL_SERVER_ERROR, "refused"),
    }
}

/// What is told of the answer of another PC. It shall not set a pass here.
const TOLD: [HeaderName; 4] = [
    header::CONTENT_TYPE,
    header::CACHE_CONTROL,
    HeaderName::from_static("x-number"),
    HeaderName::from_static("x-standing"),
];

/// Data and pictures are passed on, and nothing that a browser would run or show as a page.
fn is_plain(kind: &HeaderValue) -> bool {
    let kind = kind.to_str().unwrap_or_default();
    let kind = kind.split(';').next().unwrap_or_default().trim();
    matches!(
        kind,
        "application/json"
            | "text/event-stream"
            | "image/jpeg"
            | "image/png"
            | "image/webp"
            | "image/gif"
            | "image/bmp"
    )
}

/// Asks the Deck of another PC instead of this one.
async fn elsewhere(
    State(door): State<Door>,
    Path((id, _)): Path<(String, String)>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let whole = uri.path_and_query().map_or("", |path| path.as_str());
    let path = whole.strip_prefix(&format!("/pc/{id}"));
    let path = path.filter(|path| path.starts_with("/api/"));
    let (Some(id), Some(path)) = (read_id(&id), path) else {
        return refuse(StatusCode::NOT_FOUND, "gone");
    };
    let question = Question {
        method,
        path: path.into(),
        headers,
        body,
    };
    let mut answer = match door.deck.pcs.ask(id, question).await {
        Ok(answer) => answer,
        Err(why) => return refuse(StatusCode::BAD_GATEWAY, why.word()),
    };
    let mut told = HeaderMap::new();
    for name in TOLD {
        if let Some(value) = answer.headers().get(&name)
            && (name != header::CONTENT_TYPE || is_plain(value))
        {
            told.insert(name, value.clone());
        }
    }
    *answer.headers_mut() = told;
    answer.into_response()
}

/// Lets in the Decks of other PCs, as far as the user lets them do so in Cast, whose folder this is. It listens to
/// nothing itself: Cast hands over those who come.
pub async fn serve_pcs(deck: Arc<Deck>, cast: PathBuf) {
    let callers = deck.pcs.follow(cast);
    let router = router(deck, Way::Pc, 0);
    let service = router.into_make_service_with_connect_info::<Guest>();
    let _ = axum::serve(callers, service).await;
}

pub fn router(deck: Arc<Deck>, way: Way, port: u16) -> Router {
    let mut router = Router::new()
        .route("/api/layout", get(layout))
        .route("/api/live", get(live))
        .route("/api/art/{name}", get(art))
        .route("/api/logo/{name}", get(logo))
        .route("/api/video", get(video))
        .route("/api/press", post(press))
        .route("/api/mic", post(mic))
        .route("/api/speakers", post(speakers))
        .route("/api/device", post(device))
        .route("/api/volume", post(volume))
        .route("/api/brightness", post(brightness))
        .route("/api/window", post(window))
        .route("/api/media", post(media))
        .route("/api/open", post(open))
        .route("/api/notice", post(notice))
        .route("/api/clear", post(clear))
        .route("/api/screen", post(screen));
    if way == Way::Wifi {
        router = router.route("/api/pair", post(pair));
    }
    // Another PC gets what is here, not the page, nor what lies behind this one.
    if way != Way::Pc {
        router = router
            .route("/api/pcs", get(pcs))
            .route("/pc/{id}/{*path}", any(elsewhere))
            .fallback(get(file));
    }
    let door = Door { deck, way, port };
    router
        .layer(DefaultBodyLimit::max(2048))
        .layer(middleware::from_fn_with_state(door.clone(), guard))
        .with_state(door)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hands::Hands;
    use crate::lock;
    use crate::noah::Noah;
    use crate::notices::Notice;
    use crate::pcs::{Pcs, callers};
    use crate::programs::Program;
    use crate::sound::{Device, Devices, Loud, Shape, Sound};
    use castnoah_share::door::{self, Door as CastDoor, House};
    use castnoah_share::key::Key;
    use castnoah_share::mesh::{Event as Seen, Mesh, Options};
    use castnoah_share::visit::{self, Within};
    use castnoah_share::wire::{Around, Closed, Near, Place};
    use noah_kit::windows_open::Window;
    use reqwest::{Client, Method, RequestBuilder};
    use std::net::Ipv4Addr;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[derive(Clone, Default)]
    struct Fake(Arc<Mutex<Vec<String>>>);

    impl Fake {
        fn did(&self, what: String) -> Done {
            lock(&self.0).push(what);
            Ok(())
        }
    }

    impl Hands for Fake {
        fn sound(&self, _: Option<&str>, mics: &[String], speakers: &[String]) -> Sound {
            let loud = Loud {
                volume: 25,
                muted: false,
            };
            Sound {
                volume: Some(40),
                sound_muted: false,
                mic_muted: Some(true),
                mics: mics.iter().map(|id| (id.clone(), false)).collect(),
                speakers: speakers.iter().map(|id| (id.clone(), loud)).collect(),
            }
        }
        fn devices(&self) -> Devices {
            let device = |id: &str, current| Device {
                id: id.into(),
                name: format!("Speakers ({id})"),
                shape: Shape::Speaker,
                current,
            };
            Devices {
                output: vec![device("a", true), device("b", false)],
                input: Vec::new(),
            }
        }
        fn toggle_mic(&self, past_mic: Option<&str>) -> Done {
            self.did(past_mic.map_or("mic".into(), |past| format!("mic but not {past}")))
        }
        fn toggle_this_mic(&self, id: &str) -> Done {
            self.did(format!("mic {id}"))
        }
        fn brightness(&self) -> Option<u8> {
            Some(70)
        }
        fn set_brightness(&self, percent: u8) -> Done {
            self.did(format!("brightness {percent}"))
        }
        fn windows(&self) -> Vec<Window> {
            vec![Window {
                id: "1a".into(),
                title: "Notes".into(),
                front: true,
                small: false,
                path: "notes.exe".into(),
                process: 7,
            }]
        }
        fn turn_to(&self, window: &str) -> Done {
            self.did(format!("window {window}"))
        }
        fn choose(&self, way: sound::Way, id: &str) -> Done {
            if id == "gone" {
                return Err(Failure::DeviceGone);
            }
            self.did(format!("{way:?} {id}"))
        }
        fn chosen_mic(&self) -> Option<String> {
            Some("old".into())
        }
        fn toggle_speakers(&self, of: Option<&str>) -> Done {
            match of {
                Some(of) => self.did(format!("speaker {of}")),
                None => Err(Failure::NoDevice),
            }
        }
        fn set_volume(&self, of: Option<&str>, percent: u8) -> Done {
            let of = of.map_or(String::new(), |of| format!(" of {of}"));
            self.did(format!("volume{of} {percent}"))
        }
        fn act(&self, action: &Action) -> Done {
            self.did(format!("{action:?}"))
        }
        fn programs(&self) -> Vec<Program> {
            vec![Program {
                id: "noah",
                running: true,
            }]
        }
        fn open(&self, program: &str, hidden: bool) -> Done {
            if program == "none" {
                return Err(Failure::NotInstalled);
            }
            self.did(format!("open {program} {hidden}"))
        }
        fn notices(&self) -> Option<Vec<Notice>> {
            let notice = |id, from: &str| Notice {
                id,
                app: "Chat".into(),
                from: from.into(),
                title: "Hello".into(),
                text: String::new(),
                at: 5,
            };
            Some(vec![notice(2, "chat.app"), notice(1, "")])
        }
        fn notice(&self, id: u32, act: Act) -> Done {
            self.did(format!("{act:?} {id}"))
        }
        fn logo(&self, path: &str) -> Option<Vec<u8>> {
            (!path.contains("Update.exe")).then(|| path.as_bytes().to_vec())
        }
    }

    struct Test {
        deck: Arc<Deck>,
        did: Fake,
        url: String,
        http: Client,
        _dir: tempfile::TempDir,
    }

    impl Test {
        /// A server on this PC only, that behaves as if it were reached this way.
        async fn new(way: Way) -> Self {
            Self::with(way, Pcs::new(|_| Err(Closed::Away))).await
        }

        async fn with(way: Way, pcs: Pcs) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let did = Fake::default();
            let files = |path: &str| {
                (path == "/deck.html" || path == "/assets/a.js" || path == "/index.html")
                    .then(|| (path.as_bytes().to_vec(), "text/html".to_string()))
            };
            let file = dir.path().join("settings.json");
            let mut deck = Deck::new(file, did.clone(), Noah::new(None), files);
            deck.pcs = Arc::new(pcs);
            let deck = Arc::new(deck);
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let router = router(deck.clone(), way, port);
            tokio::spawn(async move { axum::serve(listener, router).await });
            Self {
                deck,
                did,
                url: format!("http://127.0.0.1:{port}"),
                http: Client::builder().no_proxy().build().unwrap(),
                _dir: dir,
            }
        }

        fn ask(&self, method: Method, path: &str) -> RequestBuilder {
            self.http.request(method, format!("{}{path}", self.url))
        }

        fn post(&self, path: &str, body: Value) -> RequestBuilder {
            self.ask(Method::POST, path)
                .header("x-deck", "1")
                .json(&body)
        }
    }

    async fn status(request: RequestBuilder) -> u16 {
        request.send().await.unwrap().status().as_u16()
    }

    #[tokio::test]
    async fn a_press_does_what_the_settings_say() {
        let test = Test::new(Way::Usb).await;
        assert_eq!(
            status(test.post("/api/press", json!({ "id": "play" }))).await,
            204
        );
        assert_eq!(status(test.post("/api/mic", json!({}))).await, 204);
        assert_eq!(
            status(test.post("/api/volume", json!({ "percent": 33 }))).await,
            204
        );
        assert_eq!(
            *lock(&test.did.0),
            [r#"Keys { keys: "MediaPlayPause" }"#, "mic", "volume 33"]
        );
        assert_eq!(
            status(test.post("/api/press", json!({ "id": "x" }))).await,
            404
        );
        let failed = test.post("/api/speakers", json!({})).send().await.unwrap();
        assert_eq!(failed.status(), 500);
        assert_eq!(
            failed.json::<Value>().await.unwrap(),
            json!({ "error": "noDevice" })
        );
    }

    /// Puts a page with these tiles in front of the others.
    fn lay(test: &Test, tiles: Value) {
        let page = json!({ "id": "new", "tiles": tiles });
        let page = serde_json::from_value(page).unwrap();
        (test.deck)
            .change(|settings| settings.pages.insert(0, page))
            .unwrap();
    }

    #[tokio::test]
    async fn only_what_lies_on_a_page_can_be_touched() {
        let test = Test::new(Way::Usb).await;
        let mic = |of: &str| test.post("/api/mic", json!({ "of": of }));
        let window = || test.post("/api/window", json!({ "id": "1a" }));
        assert_eq!(status(mic("one")).await, 500);
        assert_eq!(status(window()).await, 500);
        lay(
            &test,
            json!([
                { "id": "m", "w": 1, "h": 1, "kind": "mic", "of": { "id": "one", "name": "One" } },
                { "id": "w", "w": 2, "h": 2, "kind": "windows" }]),
        );
        assert_eq!(status(mic("one")).await, 204);
        assert_eq!(status(mic("two")).await, 500);
        assert_eq!(status(window()).await, 204);
        let bright = test.post("/api/brightness", json!({ "percent": 50 }));
        assert_eq!(status(bright).await, 204);
        assert_eq!(
            *lock(&test.did.0),
            ["mic one", "window 1a", "brightness 50"]
        );
    }

    #[tokio::test]
    async fn a_video_is_only_seen_where_a_tile_shows_it() {
        let test = Test::new(Way::Usb).await;
        let ask = || test.ask(Method::GET, "/api/video?w=320&h=200&window=0");
        lay(
            &test,
            json!([{ "id": "a", "kind": "media", "w": 3, "h": 1 }]),
        );
        assert_eq!(status(ask()).await, 403);
        lay(
            &test,
            json!([{ "id": "a", "kind": "video", "w": 3, "h": 2 }]),
        );
        // There is no such window.
        let answer = ask().send().await.unwrap();
        assert_eq!(answer.status(), 404);
        let said: Value = answer.json().await.unwrap();
        assert_eq!(said, json!({ "error": "videoNone" }));
        assert_eq!(status(test.ask(Method::GET, "/api/video")).await, 400);
    }

    #[tokio::test]
    async fn pictures_that_are_asked_for_ahead_are_each_another() {
        let (tell, shots) = watch::channel(Shot::default());
        let show = |number, standing| {
            let jpeg = vec![1].into();
            let window = None;
            tell.send_replace(Shot {
                number,
                jpeg,
                standing,
                window,
            });
        };
        let asks = |after: u64| {
            [0, 1, 2].map(|ahead| {
                let mut shots = shots.clone();
                tokio::spawn(async move {
                    next(&mut shots, after, ahead).await;
                    shots.borrow().number
                })
            })
        };
        let settle = || tokio::time::sleep(Duration::from_millis(30));
        for after in [0, 7] {
            let waiting = asks(after);
            let mut got = vec![];
            for number in 8..11 {
                show(number, Standing::Fine);
                settle().await;
                got.push(waiting.iter().filter(|one| one.is_finished()).count());
            }
            assert_eq!(got, [1, 2, 3], "after {after}");
            // As at the beginning of a stream.
            tell.send_replace(Shot::default());
            tell.send_modify(|shot| shot.standing = Standing::Fine);
        }
        // Nobody waits for one that cannot come.
        let waiting = asks(10);
        show(10, Standing::Small);
        settle().await;
        assert!(waiting.iter().all(|one| one.is_finished()));
    }

    #[tokio::test]
    async fn a_volume_can_belong_to_one_speaker() {
        let test = Test::new(Way::Usb).await;
        let set = || test.post("/api/volume", json!({ "percent": 20, "of": "b" }));
        let mute = || test.post("/api/speakers", json!({ "of": "b" }));
        assert_eq!(status(set()).await, 500);
        assert_eq!(status(mute()).await, 500);
        let own = json!({ "id": "v", "w": 1, "h": 2, "kind": "volume", "of": { "id": "b", "name": "B" } });
        lay(&test, json!([own]));
        assert_eq!(status(set()).await, 204);
        assert_eq!(status(mute()).await, 204);
        assert_eq!(*lock(&test.did.0), ["volume of b 20", "speaker b"]);

        tokio::spawn(crate::live::run(test.deck.clone()));
        let mut answer = test.ask(Method::GET, "/api/live").send().await.unwrap();
        let mut told = String::new();
        while !told.contains(r#""speakers":{"b":{"muted":false,"volume":25}}"#) {
            let more = tokio::time::timeout(Duration::from_secs(10), answer.chunk()).await;
            let more = more.expect(&told).unwrap().unwrap();
            told.push_str(&String::from_utf8_lossy(&more));
        }
    }

    #[tokio::test]
    async fn a_phone_asks_before_it_ends_the_work_on_this_pc() {
        let test = Test::new(Way::Usb).await;
        let button = |id: &str, what: &str| {
            json!({ "id": id, "w": 1, "h": 1, "kind": "button", "label": id, "icon": "power",
                "action": { "type": "power", "what": what } })
        };
        lay(
            &test,
            json!([button("off", "shutDown"), button("dark", "screenOff")]),
        );
        let seen = test.ask(Method::GET, "/api/layout").send().await.unwrap();
        let seen: Value = seen.json().await.unwrap();
        let tiles = &seen["pages"][0]["tiles"];
        assert_eq!(tiles[0]["sure"], "shutDown");
        assert_eq!(tiles[1]["sure"], Value::Null);
        assert_eq!(tiles[0]["action"], Value::Null);
    }

    #[tokio::test]
    async fn a_phone_chooses_the_speaker_and_the_microphone() {
        let test = Test::new(Way::Usb).await;
        let choose =
            |way: &str, id: &str| test.post("/api/device", json!({ "way": way, "id": id }));
        assert_eq!(status(choose("output", "b")).await, 204);
        assert_eq!(test.deck.settings().past_mic, None);
        // From here on the key switches the one that was picked, not the one from NOAH Microphone.
        assert_eq!(status(choose("input", "m")).await, 204);
        assert_eq!(status(test.post("/api/mic", json!({}))).await, 204);
        assert_eq!(
            *lock(&test.did.0),
            ["Output b", "Input m", "mic but not old"]
        );
        let failed = choose("output", "gone").send().await.unwrap();
        assert_eq!(
            failed.json::<Value>().await.unwrap(),
            json!({ "error": "deviceGone" })
        );
        assert_eq!(status(choose("sideways", "b")).await, 422);

        tokio::spawn(crate::live::run(test.deck.clone()));
        let output = crate::settings::Tile {
            id: "o".into(),
            w: 2,
            h: 1,
            wide: None,
            tall: None,
            show: Show::Output { of: None },
        };
        (test
            .deck
            .change(|settings| settings.pages[0].tiles.push(output)))
        .unwrap();
        let mut answer = test.ask(Method::GET, "/api/live").send().await.unwrap();
        let devices = hear(&mut answer, "devices").await;
        assert_eq!(devices["output"][0]["current"], true);
        assert_eq!(devices["output"][1]["name"], "Speakers (b)");
    }

    #[tokio::test]
    async fn a_phone_sees_looks_but_no_commands() {
        let test = Test::new(Way::Usb).await;
        let wear = |settings: &mut crate::settings::Settings| {
            let tiles = settings.pages[0].tiles.iter_mut();
            for tile in tiles.filter(|tile| ["vscode", "discord", "lock"].contains(&&*tile.id)) {
                if let Show::Button { icon, action, .. } = &mut tile.show {
                    *icon = OWN.into();
                    if *action == Action::Lock {
                        *action = Action::Program { id: "chat".into() };
                    }
                }
            }
        };
        test.deck.change(wear).unwrap();
        let seen = test.ask(Method::GET, "/api/layout").send().await.unwrap();
        let text = seen.text().await.unwrap();
        assert!(text.contains("Discord") && !text.contains("Update.exe"));
        assert!(text.contains(r#""kind":"mic""#) && text.contains(r#""swipe":"left""#));

        let seen: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(seen["version"], env!("CARGO_PKG_VERSION"));
        let tiles = seen["pages"][0]["tiles"].as_array().unwrap();
        let own = |id: &str| &tiles.iter().find(|tile| tile["id"] == id).unwrap()["own"];
        assert_eq!(*own("lock"), json!({ "program": "chat" }));
        assert_eq!((own("discord"), own("play")), (&Value::Null, &Value::Null));
        // The picture is there, under a name that says nothing of where the program is.
        let logo = own("vscode")["logo"].as_str().unwrap();
        let picture = test.ask(Method::GET, logo).send().await.unwrap();
        assert_eq!(picture.headers()["content-type"], "image/png");
        assert!(picture.text().await.unwrap().contains("Code.exe"));
        assert_eq!(
            status(test.ask(Method::GET, "/api/logo/Code.exe")).await,
            404
        );
    }

    #[tokio::test]
    async fn notifications_are_seen_and_put_away_only_where_the_user_lets_them() {
        let test = Test::new(Way::Usb).await;
        tokio::spawn(crate::live::run(test.deck.clone()));
        let open = || test.post("/api/notice", json!({ "id": 2, "act": "open" }));
        let clear = || test.post("/api/clear", json!({ "ids": [2, 1] }));
        let mut answer = test.ask(Method::GET, "/api/live").send().await.unwrap();
        // With everything else comes nothing of them.
        let all = hear_all(&mut answer, "sound").await;
        assert_eq!(all["notices"], Value::Null);
        assert_eq!((status(open()).await, status(clear()).await), (403, 403));

        test.deck
            .change(|settings| settings.notices = Some(true))
            .unwrap();
        let notices = hear(&mut answer, "notices").await;
        assert_eq!(
            (&notices[0]["id"], &notices[1]["id"]),
            (&json!(2), &json!(1))
        );
        assert_eq!(notices[1]["logo"], Value::Null);
        assert_eq!(notices[0].get("from"), None);
        let logo = notices[0]["logo"].as_str().unwrap();
        let picture = test.ask(Method::GET, logo).send().await.unwrap();
        assert!(picture.text().await.unwrap().ends_with("chat.app"));

        assert_eq!((status(open()).await, status(clear()).await), (204, 204));
        assert_eq!(*lock(&test.did.0), ["Open 2", "Dismiss 2", "Dismiss 1"]);
    }

    #[tokio::test]
    async fn a_phone_opens_what_a_tile_waits_for() {
        let test = Test::new(Way::Usb).await;
        tokio::spawn(crate::live::run(test.deck.clone()));
        let open = |program: &str, hidden: bool| {
            test.post("/api/open", json!({ "program": program, "hidden": hidden }))
        };
        assert_eq!(status(open("noah", true)).await, 204);
        assert_eq!(*lock(&test.did.0), ["open noah true"]);
        let failed = open("none", false).send().await.unwrap();
        assert_eq!(
            failed.json::<Value>().await.unwrap(),
            json!({ "error": "notInstalled" })
        );
        // NOAH is open by now, but has not said anything yet.
        let mut answer = test.ask(Method::GET, "/api/live").send().await.unwrap();
        let all = hear_all(&mut answer, "programs").await;
        assert_eq!(all["programs"], json!([{ "id": "noah", "running": true }]));
        assert_eq!(all["usage"], "reading");
    }

    #[tokio::test]
    async fn the_latest_screen_comes_first_and_only_once() {
        let test = Test::new(Way::Usb).await;
        let tell = |id: &str, width: u32| {
            let screen = json!({ "id": id, "name": " Tablet ", "width": width, "height": 700 });
            status(test.post("/api/screen", screen))
        };
        assert_eq!(tell("aaaaaaaa", 1200).await, 204);
        assert_eq!(tell("bbbbbbbb", 400).await, 204);
        assert_eq!(tell("aaaaaaaa", 720).await, 204);
        for wrong in [tell("a", 1200), tell("../../..", 1200), tell("aaaaaaaa", 3)] {
            assert_eq!(wrong.await, 400);
        }
        let screens = test.deck.settings().screens;
        let known: Vec<_> = screens.iter().map(|s| (&*s.id, s.width)).collect();
        assert_eq!(known, [("aaaaaaaa", 720), ("bbbbbbbb", 400)]);
        assert_eq!(screens[0].name, "Tablet");
    }

    async fn hear(answer: &mut reqwest::Response, part: &str) -> Value {
        hear_all(answer, part).await[part].take()
    }

    /// Reads events until one holds `part`.
    async fn hear_all(answer: &mut reqwest::Response, part: &str) -> Value {
        let wait = Duration::from_secs(5);
        while let Ok(Ok(Some(chunk))) = tokio::time::timeout(wait, answer.chunk()).await {
            for line in String::from_utf8_lossy(&chunk).lines() {
                let data = line.strip_prefix("data: ").unwrap_or("{}");
                let event: Value = serde_json::from_str(data).unwrap();
                if !event[part].is_null() {
                    return event;
                }
            }
        }
        Value::Null
    }

    #[tokio::test]
    async fn a_phone_that_listens_hears_what_changes_at_once() {
        let test = Test::new(Way::Usb).await;
        tokio::spawn(crate::live::run(test.deck.clone()));
        let mut answer = test.ask(Method::GET, "/api/live").send().await.unwrap();
        assert_eq!(hear(&mut answer, "sound").await["volume"], 40);
        let before = test.deck.revision();
        (test.deck.change(|settings| settings.pages.pop())).unwrap();
        assert_eq!(hear(&mut answer, "revision").await, json!(before + 1));
    }

    #[tokio::test]
    async fn a_device_that_is_unpaired_hears_no_more() {
        let test = Test::new(Way::Wifi).await;
        test.deck.change(|settings| settings.wifi = true).unwrap();
        assert_eq!(status(test.ask(Method::GET, "/api/live")).await, 401);
        let code = test.deck.new_code().unwrap();
        let pass = test.deck.pair(&code, "Tablet").unwrap().unwrap();
        let listen = test.ask(Method::GET, "/api/live");
        let mut answer = (listen
            .header("cookie", format!("{COOKIE}={pass}"))
            .send()
            .await)
            .unwrap();
        assert!(answer.chunk().await.unwrap().is_some());
        (test.deck.change(|settings| settings.paired.clear())).unwrap();
        let wait = Duration::from_secs(5);
        let end = async { while let Ok(Some(_)) = answer.chunk().await {} };
        assert!(tokio::time::timeout(wait, end).await.is_ok());
    }

    #[tokio::test]
    async fn other_web_pages_press_nothing() {
        let test = Test::new(Way::Usb).await;
        let press = || test.post("/api/press", json!({ "id": "lock" }));
        let bare = test
            .ask(Method::POST, "/api/press")
            .json(&json!({ "id": "lock" }));
        assert_eq!(status(bare).await, 403);
        for (name, value) in [("origin", "https://evil.example"), ("host", "evil.example")] {
            assert_eq!(status(press().header(name, value)).await, 403, "{name}");
        }
        assert_eq!(
            status(press().header("origin", test.url.as_str())).await,
            204
        );
        assert_eq!(lock(&test.did.0).len(), 1);
        // There is nothing to pair over USB.
        assert_eq!(status(test.post("/api/pair", json!({}))).await, 405);
    }

    #[tokio::test]
    async fn over_wifi_only_a_paired_device_gets_in_and_a_code_works_once() {
        let test = Test::new(Way::Wifi).await;
        assert_eq!(status(test.ask(Method::GET, "/")).await, 403);
        test.deck.change(|settings| settings.wifi = true).unwrap();
        assert_eq!(status(test.ask(Method::GET, "/")).await, 200);
        assert_eq!(status(test.ask(Method::GET, "/api/layout")).await, 401);
        assert_eq!(status(test.post("/api/mic", json!({}))).await, 401);
        let pair = |code: &str| test.post("/api/pair", json!({ "code": code, "name": "Tablet" }));
        assert_eq!(status(pair("")).await, 403);
        let code = test.deck.new_code().unwrap();
        assert_eq!(status(pair("guess")).await, 403);

        let paired = pair(&code).send().await.unwrap();
        assert_eq!(paired.status(), 204);
        let cookie = paired.headers()["set-cookie"].to_str().unwrap().to_string();
        assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        let cookie = cookie.split(';').next().unwrap().to_string();
        assert_eq!(status(pair(&code)).await, 403);

        let as_paired = || {
            test.ask(Method::GET, "/api/layout")
                .header("cookie", format!("a=b; {cookie}"))
        };
        assert_eq!(status(as_paired()).await, 200);
        let known = test.deck.settings().paired;
        assert_eq!(known[0].name, "Tablet");
        assert!(!cookie.contains(&known[0].pass));
        assert!(test.deck.is_here(&known[0].id));

        // A second one of the same name can be told apart, and one that is removed is out.
        let code = test.deck.new_code().unwrap();
        assert_eq!(status(pair(&code)).await, 204);
        assert_eq!(test.deck.settings().paired[1].name, "Tablet 2");
        test.deck
            .change(|settings| settings.paired.remove(0))
            .unwrap();
        assert_eq!(status(as_paired()).await, 401);
        // A name that leads here is not our address.
        let named = as_paired().header("host", "deck.evil.example:80");
        assert_eq!(status(named).await, 403);
    }

    #[tokio::test]
    async fn only_the_page_for_phones_is_served() {
        let test = Test::new(Way::Usb).await;
        let page = test.ask(Method::GET, "/").send().await.unwrap();
        assert_eq!(page.headers()["cache-control"], "no-store");
        assert!(page.headers().contains_key("content-security-policy"));
        assert_eq!(page.text().await.unwrap(), "/deck.html");
        assert_eq!(status(test.ask(Method::GET, "/index.html")).await, 404);
        assert_eq!(status(test.ask(Method::GET, "/config.json")).await, 404);
        let script = test.ask(Method::GET, "/assets/a.js").send().await.unwrap();
        assert!(
            script.headers()["cache-control"]
                .to_str()
                .unwrap()
                .contains("immutable")
        );
    }

    const HERE: Id = Id([1; 16]);
    const THERE: Id = Id([2; 16]);

    fn around(id: Id, lets: Option<Rights>, allowed: Rights) -> Option<Around> {
        let near = Near {
            id,
            name: "Other".into(),
            address: String::new(),
            lets,
            allowed,
        };
        Some(Around {
            on: true,
            has_key: true,
            stuck: false,
            near: vec![near],
        })
    }

    /// Two PCs that Cast has connected, and how often the way from one to the other was opened.
    async fn two(way: Way) -> (Test, Test, Arc<AtomicUsize>) {
        let (send, callers) = callers();
        let opened = Arc::new(AtomicUsize::new(0));
        let count = opened.clone();
        let here = Pcs::new(move |id| {
            if id != THERE {
                return Err(Closed::NobodyHome);
            }
            count.fetch_add(1, Ordering::Relaxed);
            let (one, two) = visit::pair().unwrap();
            send.send((two, Guest(HERE))).unwrap();
            Ok(one)
        });
        let here = Test::with(way, here).await;
        let there = Test::new(Way::Usb).await;
        let service = router(there.deck.clone(), Way::Pc, 0);
        let service = service.into_make_service_with_connect_info::<Guest>();
        tokio::spawn(async move { axum::serve(callers, service).await });
        let deck = Rights::of(16);
        here.deck.pcs.tell(around(THERE, Some(deck), Rights::NONE));
        there.deck.pcs.tell(around(HERE, None, deck));
        (here, there, opened)
    }

    fn far(path: &str) -> String {
        format!("/pc/{}{path}", "02".repeat(16))
    }

    async fn why(request: RequestBuilder) -> (u16, String) {
        let answer = request.send().await.unwrap();
        let status = answer.status().as_u16();
        let said: Value = answer.json().await.unwrap();
        (status, said["error"].as_str().unwrap().into())
    }

    #[tokio::test]
    async fn the_deck_of_another_pc_is_used_through_this_one() {
        let (here, there, opened) = two(Way::Usb).await;
        let press = || json!({ "id": "play" });
        assert_eq!(status(here.post(&far("/api/press"), press())).await, 204);
        assert_eq!(lock(&there.did.0).len(), 1);
        assert!(lock(&here.did.0).is_empty());
        there
            .deck
            .change(|settings| settings.pages.truncate(1))
            .unwrap();
        let pages = async |path: &str| {
            let answer = here.ask(Method::GET, path).send().await.unwrap();
            assert_eq!(answer.headers()["content-type"], "application/json");
            let said: Value = answer.json().await.unwrap();
            said["pages"].clone()
        };
        let (own, other) = (pages("/api/layout").await, pages(&far("/api/layout")).await);
        assert_eq!(other.as_array().unwrap().len(), 1);
        assert_eq!(own, json!(pages("/api/layout").await));
        tokio::spawn(crate::live::run(there.deck.clone()));
        let mut live = here
            .ask(Method::GET, &far("/api/live"))
            .send()
            .await
            .unwrap();
        assert_eq!(live.headers()["content-type"], "text/event-stream");
        let now = json!(there.deck.revision());
        // The first may still be from before this PC was looked at.
        let heard = [
            hear(&mut live, "revision").await,
            hear(&mut live, "revision").await,
        ];
        assert_eq!(heard[1], now);
        // One connection carries all of it.
        assert_eq!(opened.load(Ordering::Relaxed), 1);

        // The same care is taken as with this PC's own buttons.
        let unsaid = here.ask(Method::POST, &far("/api/press")).json(&press());
        assert_eq!(status(unsaid).await, 403);
        // Neither its page nor what lies behind it.
        for path in [
            "/",
            "/deck.html",
            "/api/pcs",
            "/api/pair",
            &far("/api/layout"),
        ] {
            assert_eq!(
                status(here.ask(Method::GET, &far(path))).await,
                404,
                "{path}"
            );
        }
        let odd = here.ask(Method::GET, "/pc/2/api/layout");
        assert_eq!(status(odd).await, 404);
    }

    #[tokio::test]
    async fn a_pc_that_may_no_more_hears_no_more() {
        let (here, there, _) = two(Way::Usb).await;
        let layout = || here.ask(Method::GET, &far("/api/layout"));
        assert_eq!(status(layout()).await, 200);
        let mut live = here
            .ask(Method::GET, &far("/api/live"))
            .send()
            .await
            .unwrap();
        assert!(live.chunk().await.unwrap().is_some());
        there.deck.pcs.tell(around(HERE, None, Rights::of(15)));
        // Cast here has not heard of it yet, and the one there refuses all the same.
        let refused = (403, "pcNotAllowed".to_string());
        assert_eq!(why(layout()).await, refused);
        let end = async { while let Ok(Some(_)) = live.chunk().await {} };
        tokio::time::timeout(BEAT * 2, end).await.unwrap();
    }

    #[tokio::test]
    async fn the_screen_of_another_pc_is_only_seen_where_it_may_be() {
        let (here, there, _) = two(Way::Usb).await;
        lay(
            &there,
            json!([{ "id": "a", "kind": "video", "w": 3, "h": 2 }]),
        );
        let ask = || here.ask(Method::GET, &far("/api/video?w=320&h=200&window=0"));
        assert_eq!(why(ask()).await, (403, "pcNotSeen".into()));
        there.deck.pcs.tell(around(HERE, None, Rights::of(17)));
        assert_eq!(why(ask()).await, (404, "videoNone".into()));
    }

    #[tokio::test]
    async fn a_panel_hears_why_another_pc_cannot_be_reached() {
        let (here, _there, _) = two(Way::Usb).await;
        let layout = || here.ask(Method::GET, &far("/api/layout"));
        let tell = |around| here.deck.pcs.tell(around);
        let bad = |why: &str| (502, why.to_string());
        tell(None);
        assert_eq!(why(layout()).await, bad("castClosed"));
        tell(Some(Around::default()));
        assert_eq!(why(layout()).await, bad("castOff"));
        tell(around(HERE, None, Rights::NONE));
        assert_eq!(why(layout()).await, bad("pcAway"));
        tell(around(THERE, None, Rights::NONE));
        assert_eq!(why(layout()).await, bad("pcNotAllowed"));
        tell(around(HERE, Some(Rights::of(16)), Rights::NONE));
        let other = format!("/pc/{}/api/layout", "01".repeat(16));
        assert_eq!(why(here.ask(Method::GET, &other)).await, bad("pcNoDeck"));
    }

    #[tokio::test]
    async fn a_lost_connection_is_made_anew() {
        let (here, _there, opened) = two(Way::Usb).await;
        let line = Arc::new(Mutex::new(None));
        let (kept, count) = (line.clone(), opened.clone());
        let (send, callers) = callers();
        let other = Test::new(Way::Usb).await;
        other.deck.pcs.tell(around(HERE, None, Rights::of(16)));
        let service = router(other.deck.clone(), Way::Pc, 0);
        let service = service.into_make_service_with_connect_info::<Guest>();
        tokio::spawn(async move { axum::serve(callers, service).await });
        let pcs = Pcs::new(move |_| {
            count.fetch_add(1, Ordering::Relaxed);
            let (one, two) = visit::pair().unwrap();
            *lock(&kept) = Some(two.try_clone().unwrap());
            send.send((two, Guest(HERE))).unwrap();
            Ok(one)
        });
        drop(here);
        let here = Test::with(Way::Usb, pcs).await;
        here.deck
            .pcs
            .tell(around(THERE, Some(Rights::of(16)), Rights::NONE));
        let layout = || status(here.ask(Method::GET, &far("/api/layout")));
        assert_eq!(layout().await, 200);
        let line = lock(&line).take().unwrap();
        line.shutdown(std::net::Shutdown::Both).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!(layout().await, 200);
        assert_eq!(opened.load(Ordering::Relaxed), 2);
    }

    #[tokio::test]
    async fn over_wifi_other_pcs_are_for_paired_devices_too() {
        let (here, _there, _) = two(Way::Wifi).await;
        here.deck.change(|settings| settings.wifi = true).unwrap();
        for path in ["/api/pcs", &far("/api/layout")] {
            assert_eq!(status(here.ask(Method::GET, path)).await, 401, "{path}");
        }
        let code = here.deck.new_code().unwrap();
        let pass = here.deck.pair(&code, "Tablet").unwrap().unwrap();
        for path in ["/api/pcs", &far("/api/layout")] {
            let ask = here.ask(Method::GET, path);
            let ask = ask.header("cookie", format!("deck={pass}"));
            assert_eq!(status(ask).await, 200, "{path}");
        }
    }

    /// What Cast does for Deck, without a mouse or a screen.
    struct Cast {
        mesh: Mutex<Option<Mesh>>,
        door: Mutex<Option<CastDoor>>,
    }

    struct Home(Arc<Cast>);

    impl House for Home {
        fn around(&self) -> Around {
            let linked = lock(&self.0.mesh).as_ref().map(Mesh::linked);
            let near = linked.unwrap_or_default().into_iter().map(|pc| Near {
                id: pc.id,
                name: pc.name,
                address: pc.address.to_string(),
                lets: Some(Rights::of(16)),
                allowed: Rights::of(16),
            });
            Around {
                on: true,
                has_key: true,
                stuck: false,
                near: near.collect(),
            }
        }
        fn enter(&self, id: Id, to: Place) -> Result<Within, Closed> {
            let mesh = lock(&self.0.mesh);
            mesh.as_ref().ok_or(Closed::Away)?.enter(id, to)
        }
    }

    /// Calls the other one at `port`, and returns where it listens itself.
    fn cast(
        me: Id,
        name: &str,
        key: &Key,
        port: Option<u16>,
        folder: &std::path::Path,
    ) -> (Arc<Cast>, u16) {
        let cast = Arc::new(Cast {
            mesh: Mutex::default(),
            door: Mutex::default(),
        });
        *lock(&cast.door) = Some(CastDoor::open(folder, Home(cast.clone())).unwrap());
        let options = Options {
            at: Ipv4Addr::LOCALHOST,
            port: 0,
            calls: false,
            addresses: port
                .iter()
                .map(|port| format!("127.0.0.1:{port}"))
                .collect(),
        };
        let seen = cast.clone();
        let mesh = Mesh::start(me, name.into(), key.clone(), options, move |event| {
            let door = lock(&seen.door);
            match (event, &*door) {
                (Seen::Visited(visitor), Some(door)) => door.receive(visitor, "other"),
                (_, Some(door)) => door.changed(),
                _ => {}
            }
        });
        let mesh = mesh.unwrap();
        let port = mesh.port();
        *lock(&cast.mesh) = Some(mesh);
        (cast, port)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn two_decks_meet_through_cast() {
        let folders = [(); 2].map(|()| tempfile::tempdir().unwrap());
        let [here, there] = [0, 1].map(|at| {
            let folder = folders[at].path().to_path_buf();
            Pcs::new(move |id| door::visit(&folder, id, Place::Deck))
        });
        let (here, there) = (
            Test::with(Way::Usb, here).await,
            Test::with(Way::Usb, there).await,
        );
        for (test, folder) in [&here, &there].into_iter().zip(&folders) {
            tokio::spawn(serve_pcs(test.deck.clone(), folder.path().to_path_buf()));
        }
        let key = Key::random().unwrap();
        let (other, port) = cast(THERE, "ACER", &key, None, folders[1].path());
        let (_own, _) = cast(HERE, "DESK", &key, Some(port), folders[0].path());

        let layout = || here.ask(Method::GET, &far("/api/layout"));
        let answers = async |with: u16| {
            for _ in 0..100 {
                if status(layout()).await == with {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            false
        };
        assert!(answers(200).await);
        let view = here.ask(Method::GET, "/api/pcs").send().await.unwrap();
        let view: Value = view.json().await.unwrap();
        assert_eq!(view["cast"], "on");
        assert_eq!(
            view["pcs"],
            json!([{ "id": "02".repeat(16), "name": "ACER", "open": true }])
        );
        let press = here.post(&far("/api/press"), json!({ "id": "play" }));
        assert_eq!(status(press).await, 204);
        assert_eq!(lock(&there.did.0).len(), 1);
        assert!(lock(&here.did.0).is_empty());

        // The other PC goes away.
        let gone = lock(&other.mesh).take();
        tokio::task::spawn_blocking(move || drop(gone))
            .await
            .unwrap();
        assert!(answers(502).await);
        assert_eq!(why(layout()).await, (502, "pcAway".into()));
    }
}
