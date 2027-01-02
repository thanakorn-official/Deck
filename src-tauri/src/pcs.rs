//! The other PCs that Cast has connected. Each has a Deck of its own, and a panel here can show that one instead. Cast
//! holds the key, encrypts what goes over the network, and knows what each PC lets the others do.

use crate::lock;
use axum::body::{Body, Bytes};
use axum::extract::connect_info::Connected;
use axum::http::{HeaderMap, HeaderName, Method, Request, Response, header};
use axum::serve::{IncomingStream, Listener};
use castnoah_share::door::{self, Visits};
use castnoah_share::wire::{Around, Closed, Id, Place, Rights};
use hyper::client::conn::http2::{self, SendRequest};
use hyper_util::rt::{TokioExecutor, TokioIo, TokioTimer};
use serde::Serialize;
use std::collections::HashMap;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::{Mutex as Turn, mpsc};

/// A panel gives up after six seconds, and wants to hear why before that.
const PATIENCE: Duration = Duration::from_secs(4);
/// Several questions come at once, and one answer is enough for all of them.
const SAME: Duration = Duration::from_secs(1);
/// So often a PC is asked whether it is still there, and so long it may take to say so.
const ALIVE: Duration = Duration::from_secs(5);
/// Room for several pictures of a video on their way, so that the way back does not set the pace.
const ROOM: u32 = 4 << 20;
/// What the Deck there needs to know. Neither the pass of a phone nor what belongs to its connection is of any concern.
const SAID: [HeaderName; 3] = [
    header::CONTENT_TYPE,
    header::ACCEPT,
    HeaderName::from_static("x-deck"),
];

/// Why the Deck of another PC cannot be asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    CastClosed,
    CastOff,
    Away,
    NotAllowed,
    NoDeck,
}

impl Trouble {
    /// The word for it that the panel knows.
    pub fn word(self) -> &'static str {
        match self {
            Self::CastClosed => "castClosed",
            Self::CastOff => "castOff",
            Self::Away => "pcAway",
            Self::NotAllowed => "pcNotAllowed",
            Self::NoDeck => "pcNoDeck",
        }
    }
}

impl From<Closed> for Trouble {
    fn from(why: Closed) -> Self {
        match why {
            Closed::NotAllowed => Self::NotAllowed,
            Closed::NobodyHome => Self::NoDeck,
            Closed::Away | Closed::Stopped => Self::Away,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Cast {
    Missing,
    /// Not open, or from before it had a way for Deck.
    Closed,
    /// It does not connect this PC to others, or cannot.
    Off,
    On,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct Pc {
    id: String,
    name: String,
    /// It lets this PC use its Deck.
    open: bool,
}

/// What a panel can choose from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct View {
    cast: Cast,
    /// The name of this PC.
    here: String,
    pcs: Vec<Pc>,
}

fn hex(id: Id) -> String {
    id.0.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// An id as the panel says it.
pub fn read_id(text: &str) -> Option<Id> {
    if text.len() != 32 || !text.is_ascii() {
        return None;
    }
    let mut id = [0; 16];
    for (at, byte) in id.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * at..2 * at + 2], 16).ok()?;
    }
    Some(Id(id))
}

pub fn this_pc() -> String {
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "PC".into())
}

type Line = SendRequest<Body>;
type Way = Box<dyn Fn(Id) -> Result<TcpStream, Closed> + Send + Sync>;

/// One connection to a PC, over which everything goes side by side.
#[derive(Default)]
struct Kept {
    line: Option<Line>,
    /// Why there is none, and since when.
    failed: Option<(Trouble, Instant)>,
}

/// What a panel asks of another PC.
pub struct Question {
    pub method: Method,
    /// From `/api/` on.
    pub path: String,
    pub headers: HeaderMap,
    pub body: Bytes,
}

pub struct Pcs {
    /// None while Cast is not open.
    around: Mutex<Option<Around>>,
    way: Arc<Way>,
    lines: Mutex<HashMap<Id, Arc<Turn<Kept>>>>,
    visits: Mutex<Option<Visits>>,
}

impl Pcs {
    pub fn here() -> Self {
        Self::new(|id| {
            let folder = door::folder().ok_or(Closed::Away)?;
            door::visit(&folder, id, Place::Deck)
        })
    }

    /// `way` leads to the Deck of another PC.
    pub fn new(way: impl Fn(Id) -> Result<TcpStream, Closed> + Send + Sync + 'static) -> Self {
        Self {
            around: Mutex::default(),
            way: Arc::new(Box::new(way)),
            lines: Mutex::default(),
            visits: Mutex::default(),
        }
    }

    /// Stays in touch with Cast, and gives those who come from other PCs.
    pub fn follow(self: &Arc<Self>, folder: PathBuf) -> Callers {
        let (sender, callers) = mpsc::unbounded_channel();
        let pcs = self.clone();
        let on_change = move |around| pcs.tell(around);
        let on_call =
            move |caller: door::Caller| _ = sender.send((caller.stream, Guest(caller.id)));
        *lock(&self.visits) = Visits::start(folder, Place::Deck, on_change, on_call).ok();
        Callers(callers)
    }

    /// What Cast says now.
    pub fn tell(&self, around: Option<Around>) {
        *lock(&self.around) = around;
    }

    pub fn view(&self, is_installed: impl FnOnce() -> bool) -> View {
        let around = lock(&self.around).clone();
        let cast = match &around {
            None if is_installed() => Cast::Closed,
            None => Cast::Missing,
            Some(around) if around.on && around.has_key && !around.stuck => Cast::On,
            Some(_) => Cast::Off,
        };
        let near = around.map(|around| around.near).unwrap_or_default();
        let mut pcs: Vec<_> = (near.into_iter())
            .map(|pc| Pc {
                id: hex(pc.id),
                name: pc.name,
                open: pc.lets.is_some_and(|lets| lets.deck),
            })
            .collect();
        pcs.sort_by(|a, b| (&a.name, &a.id).cmp(&(&b.name, &b.id)));
        View {
            cast,
            here: this_pc(),
            pcs,
        }
    }

    /// What this PC lets another one do, at this moment.
    pub fn allowed(&self, id: Id) -> Rights {
        let around = lock(&self.around);
        let mut near = around.iter().flat_map(|around| &around.near);
        near.find(|pc| pc.id == id)
            .map_or(Rights::NONE, |pc| pc.allowed)
    }

    /// Whether it is worth trying.
    fn is_open(&self, id: Id) -> Result<(), Trouble> {
        let around = lock(&self.around);
        let around = around.as_ref().ok_or(Trouble::CastClosed)?;
        if !around.on || !around.has_key || around.stuck {
            return Err(Trouble::CastOff);
        }
        let pc = around.near.iter().find(|pc| pc.id == id);
        match pc.ok_or(Trouble::Away)?.lets {
            Some(lets) if lets.deck => Ok(()),
            _ => Err(Trouble::NotAllowed),
        }
    }

    async fn line(&self, id: Id) -> Result<Line, Trouble> {
        self.is_open(id)?;
        let kept = lock(&self.lines).entry(id).or_default().clone();
        let mut kept = kept.lock().await;
        if let Some(line) = kept.line.as_ref().filter(|line| !line.is_closed()) {
            return Ok(line.clone());
        }
        if let Some((why, _)) = kept.failed.filter(|(_, at)| at.elapsed() < SAME) {
            return Err(why);
        }
        let new = tokio::time::timeout(PATIENCE, connect(self.way.clone(), id)).await;
        let new = new.unwrap_or(Err(Trouble::Away));
        kept.line = new.as_ref().ok().cloned();
        kept.failed = new.as_ref().err().map(|why| (*why, Instant::now()));
        new
    }

    /// Asks the Deck of another PC.
    pub async fn ask(&self, id: Id, question: Question) -> Result<Response<Body>, Trouble> {
        let mut line = self.line(id).await?;
        if line.ready().await.is_err() {
            // It ended just now.
            line = self.line(id).await?;
        }
        let Question {
            method,
            path,
            headers,
            body,
        } = question;
        let mut request = Request::new(Body::from(body));
        *request.method_mut() = method;
        // The name stands for nothing: the connection leads to one Deck only.
        *request.uri_mut() = (format!("http://deck{path}").parse()).map_err(|_| Trouble::Away)?;
        for name in SAID {
            if let Some(value) = headers.get(&name) {
                request.headers_mut().insert(name, value.clone());
            }
        }
        let answer = tokio::time::timeout(PATIENCE, line.send_request(request)).await;
        answer
            .ok()
            .and_then(Result::ok)
            .map(|answer| answer.map(Body::new))
            .ok_or(Trouble::Away)
    }
}

async fn connect(way: Arc<Way>, id: Id) -> Result<Line, Trouble> {
    let stream = tokio::task::spawn_blocking(move || way(id)).await;
    let stream = stream.map_err(|_| Trouble::Away)??;
    let stream = to_tokio(stream).map_err(|_| Trouble::Away)?;
    let (line, work) = http2::Builder::new(TokioExecutor::new())
        .timer(TokioTimer::new())
        .keep_alive_interval(ALIVE)
        .keep_alive_timeout(ALIVE)
        .initial_stream_window_size(ROOM)
        .initial_connection_window_size(ROOM)
        .handshake(TokioIo::new(stream))
        .await
        .map_err(|_| Trouble::Away)?;
    tokio::spawn(work);
    Ok(line)
}

fn to_tokio(stream: TcpStream) -> std::io::Result<tokio::net::TcpStream> {
    stream.set_nonblocking(true)?;
    tokio::net::TcpStream::from_std(stream)
}

/// The PC that a question comes from.
#[derive(Debug, Clone, Copy)]
pub struct Guest(pub Id);

impl Connected<IncomingStream<'_, Callers>> for Guest {
    fn connect_info(stream: IncomingStream<'_, Callers>) -> Self {
        *stream.remote_addr()
    }
}

/// Those whom Cast leads here from other PCs.
pub struct Callers(mpsc::UnboundedReceiver<(TcpStream, Guest)>);

#[cfg(test)]
pub fn callers() -> (mpsc::UnboundedSender<(TcpStream, Guest)>, Callers) {
    let (sender, callers) = mpsc::unbounded_channel();
    (sender, Callers(callers))
}

impl Listener for Callers {
    type Io = tokio::net::TcpStream;
    type Addr = Guest;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            let Some((stream, guest)) = self.0.recv().await else {
                // Nobody will come any more.
                return std::future::pending().await;
            };
            if let Ok(stream) = to_tokio(stream) {
                return (stream, guest);
            }
        }
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        Ok(Guest(Id::default()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use castnoah_share::wire::Near;
    use serde_json::json;

    fn near(id: u8, name: &str, lets: Option<u8>) -> Near {
        Near {
            id: Id([id; 16]),
            name: name.into(),
            address: String::new(),
            lets: lets.map(Rights::of),
            allowed: Rights::of(16),
        }
    }

    #[test]
    fn a_panel_hears_which_pcs_there_are() {
        let pcs = Pcs::new(|_| Err(Closed::Away));
        let cast = |pcs: &Pcs| json!(pcs.view(|| true))["cast"].clone();
        assert_eq!(json!(pcs.view(|| false))["cast"], "missing");
        assert_eq!(cast(&pcs), "closed");
        let mut around = Around {
            on: true,
            has_key: false,
            stuck: false,
            near: vec![
                near(2, "B", Some(1)),
                near(1, "C", Some(16)),
                near(3, "A", None),
            ],
        };
        pcs.tell(Some(around.clone()));
        assert_eq!(cast(&pcs), "off");
        around.has_key = true;
        pcs.tell(Some(around));
        let view = json!(pcs.view(|| true));
        assert_eq!(view["cast"], "on");
        assert_eq!(
            view["pcs"],
            json!([
                { "id": "03".repeat(16), "name": "A", "open": false },
                { "id": "02".repeat(16), "name": "B", "open": false },
                { "id": "01".repeat(16), "name": "C", "open": true }])
        );
        assert!(pcs.allowed(Id([1; 16])).deck);
        assert_eq!(pcs.allowed(Id([9; 16])), Rights::NONE);
    }

    #[test]
    fn an_id_is_read_as_it_is_written() {
        let id = Id(std::array::from_fn(|at| at as u8 * 17));
        assert_eq!(read_id(&hex(id)), Some(id));
        for wrong in ["", "00", &"0g".repeat(16), &"é".repeat(16)] {
            assert_eq!(read_id(wrong), None);
        }
    }
}
