#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Deck: phones and tablets as button panels for this PC.

mod adb;
mod batteries;
mod brightness;
mod browsers;
mod deck;
mod gpu;
mod hands;
mod keys;
mod live;
mod logos;
mod media;
mod noah;
mod notices;
mod pc;
mod pcs;
mod programs;
mod quiet;
mod server;
mod settings;
mod sound;
mod video;

use adb::{Adb, App, UsbDevice};
use deck::{CODE_AGE, Deck};
use hands::{Failure, ThisPc};
use noah::Noah;
use noah_kit::badge::{self, Mood};
use noah_kit::selfupdate::{self, After, SelfUpdate, State};
use noah_kit::together::{self, Order};
use noah_kit::{HIDDEN_ARG, autostart, card, window};
use programs::Program;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use server::Way;
use settings::{
    Action, Language, MOST_COLUMNS, MOST_PAGES, MOST_ROWS, MOST_TILES, Page, Screen, Spot, Swipe,
    Tile,
};
use std::collections::HashMap;
use std::net::{Ipv4Addr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_dialog::DialogExt;

/// The name Windows starts it by when the user signs in. It is the one from before Deck was called only Deck,
/// so that the choice made then still counts; nobody sees it.
const PRODUCT: &str = "NOAH Deck";
const TRAY: &str = "deck";
/// How often USB is looked at, and a port that another program holds is tried again.
const LOOK_EVERY: Duration = Duration::from_secs(4);

/// What went wrong, as the window words it.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
enum Problem {
    Disk,
    /// A button is not filled in as its kind needs.
    Button,
    Full,
    /// The page did not open on the device.
    Device,
    /// The app did not get onto the device.
    Install,
}

type Answer<T = ()> = Result<T, Problem>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The ways in, and what is known of the devices on USB.
struct Links {
    adb: Option<Adb>,
    usb: Mutex<Vec<UsbDevice>>,
    /// Whether each device on USB has the app, by serial number.
    apps: Mutex<HashMap<String, App>>,
    usb_port_taken: Arc<AtomicBool>,
    wifi_port_taken: Arc<AtomicBool>,
    wifi: Mutex<Option<JoinHandle<()>>>,
    /// The number of devices the tray shows now.
    said: Mutex<Option<usize>>,
}

type Known<'a> = tauri::State<'a, Arc<Deck>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PairedView {
    id: String,
    name: String,
    here: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    pages: Vec<Page>,
    screens: Vec<Screen>,
    swipe: Swipe,
    language: Language,
    keep_running: bool,
    auto_update: bool,
    start_with_windows: bool,
    /// Whether there is an adb, without which USB does not work.
    adb: bool,
    usb: Vec<UsbDevice>,
    usb_off: Vec<String>,
    /// Another program has our port, most likely an older Deck.
    port_taken: bool,
    port: u16,
    wifi: bool,
    /// This PC's address in its network.
    address: Option<Ipv4Addr>,
    paired: Vec<PairedView>,
    /// A code is on show and no device has used it yet.
    pairing: bool,
    notices: Option<bool>,
    quiet: bool,
    /// Whether Windows lets programs read the notifications.
    notice_access: bool,
    /// The other PCs whose Deck the panel can show.
    pcs: pcs::View,
    version: String,
}

#[tauri::command(async)]
fn overview(app: AppHandle, deck: Known<'_>, links: tauri::State<'_, Links>) -> Overview {
    let settings = deck.settings();
    let taken = |port: &AtomicBool| port.load(Ordering::Relaxed);
    Overview {
        start_with_windows: autostart::is_on(PRODUCT),
        adb: links.adb.is_some(),
        usb: lock(&links.usb).clone(),
        port_taken: taken(&links.usb_port_taken)
            || (settings.wifi && taken(&links.wifi_port_taken)),
        port: settings.port,
        address: address(),
        paired: (settings.paired.into_iter())
            .map(|paired| PairedView {
                here: settings.wifi && deck.is_here(&paired.id),
                id: paired.id,
                name: paired.name,
            })
            .collect(),
        pairing: deck.code().is_some(),
        pages: settings.pages,
        screens: settings.screens,
        swipe: settings.swipe,
        language: settings.language,
        keep_running: settings.keep_running,
        auto_update: settings.auto_update,
        usb_off: settings.usb_off,
        wifi: settings.wifi,
        notices: settings.notices,
        quiet: settings.quiet,
        // Of no concern while they are not shown.
        notice_access: settings.notices != Some(true) || notices::may(),
        pcs: deck.pcs.view(|| programs::is_installed(programs::CAST)),
        version: app.package_info().version.to_string(),
    }
}

/// The address that other devices in the network reach this PC at. Nothing is sent: a UDP socket only
/// looks up which way it would go.
fn address() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    // An address kept for documentation, which belongs to nobody.
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()? {
        std::net::SocketAddr::V4(address) if !address.ip().is_loopback() => Some(*address.ip()),
        _ => None,
    }
}

/// Changes the pages, and answers what the change says.
fn change_pages(deck: &Deck, change: impl FnOnce(&mut Vec<Page>) -> Answer) -> Answer {
    deck.change(|settings| change(&mut settings.pages))
        .map_err(|_| Problem::Disk)?
}

/// Saves a changed tile where it is, or a new one at the end of a page.
#[tauri::command(async)]
fn save_tile(deck: Known<'_>, page: String, tile: Tile) -> Answer {
    if !tile.is_sound() {
        return Err(Problem::Button);
    }
    change_pages(&deck, |pages| {
        let mut tiles = pages.iter_mut().flat_map(|page| &mut page.tiles);
        if let Some(old) = tiles.find(|old| old.id == tile.id) {
            *old = tile;
        } else if let Some(page) = pages.iter_mut().find(|one| one.id == page) {
            if page.tiles.len() >= MOST_TILES {
                return Err(Problem::Full);
            }
            page.tiles.push(tile);
        }
        Ok(())
    })
}

/// Puts a tile on another page, in the first gap there.
#[tauri::command(async)]
fn move_tile(deck: Known<'_>, id: String, page: String) -> Answer {
    change_pages(&deck, |pages| {
        let full = |one: &Page| {
            one.tiles.len() >= MOST_TILES && one.tiles.iter().all(|tile| tile.id != id)
        };
        match pages.iter().find(|one| one.id == page) {
            Some(target) if full(target) => return Err(Problem::Full),
            None => return Ok(()),
            _ => {}
        }
        let taken = pages.iter_mut().find_map(|page| {
            let at = page.tiles.iter().position(|tile| tile.id == id)?;
            Some(page.tiles.remove(at))
        });
        if let (Some(mut tile), Some(page)) = (taken, pages.iter_mut().find(|one| one.id == page)) {
            // Its cell was one of the page it comes from.
            (tile.wide, tile.tall) = (None, None);
            page.tiles.push(tile);
        }
        Ok(())
    })
}

#[tauri::command(async)]
fn remove_tile(deck: Known<'_>, id: String) -> Answer {
    change_pages(&deck, |pages| {
        for page in pages {
            page.tiles.retain(|tile| tile.id != id);
        }
        Ok(())
    })
}

#[tauri::command(async)]
fn add_page(deck: Known<'_>, id: String) -> Answer {
    change_pages(&deck, |pages| {
        if pages.len() >= MOST_PAGES {
            return Err(Problem::Full);
        }
        pages.push(Page::new(id, Vec::new()));
        Ok(())
    })
}

#[tauri::command(async)]
fn move_page(deck: Known<'_>, id: String, to: usize) -> Answer {
    change_pages(&deck, |pages| {
        if let Some(from) = pages.iter().position(|page| page.id == id) {
            let page = pages.remove(from);
            pages.insert(to.min(pages.len()), page);
        }
        Ok(())
    })
}

/// The last page stays: without one there is nothing to show.
#[tauri::command(async)]
fn remove_page(deck: Known<'_>, id: String) -> Answer {
    change_pages(&deck, |pages| {
        if pages.len() > 1 {
            pages.retain(|page| page.id != id);
        }
        Ok(())
    })
}

/// Where a tile lies and how large it is.
#[derive(Deserialize)]
struct Lying {
    id: String,
    x: u8,
    y: u8,
    w: u8,
    h: u8,
}

/// The grid of a page on screens that lie down (`wide`) or stand up, and the cells of its tiles there. A cell
/// only makes sense in the grid it was chosen in, so both come together. Without `tiles` they stay as they
/// are, and without columns every device lays the page out as it sees fit.
#[tauri::command(async)]
fn shape_page(
    deck: Known<'_>,
    id: String,
    wide: bool,
    columns: Option<u8>,
    rows: Option<u8>,
    tiles: Option<Vec<Lying>>,
) -> Answer {
    if columns.is_some_and(|columns| !(2..=MOST_COLUMNS).contains(&columns))
        || rows.is_some_and(|rows| !(1..=MOST_ROWS).contains(&rows))
    {
        return Err(Problem::Button);
    }
    change_pages(&deck, |pages| {
        match pages.iter_mut().find(|page| page.id == id) {
            Some(page) => shape(page, wide, columns, rows, tiles.as_deref()),
            None => Ok(()),
        }
    })
}

fn shape(
    page: &mut Page,
    wide: bool,
    columns: Option<u8>,
    rows: Option<u8>,
    lying: Option<&[Lying]>,
) -> Answer {
    let mut tiles = page.tiles.clone();
    for tile in &mut tiles {
        let spot = if wide { &mut tile.wide } else { &mut tile.tall };
        let Some(columns) = columns else {
            *spot = None;
            continue;
        };
        let lying = lying.unwrap_or_default().iter();
        if let Some(&Lying { x, y, w, h, .. }) = lying.into_iter().find(|one| one.id == tile.id) {
            // A new size also counts where the tile has no place yet.
            let before = spot.map_or((tile.w.min(columns), tile.h), |spot| (spot.2, spot.3));
            if before != (w, h) {
                (tile.w, tile.h) = (w, h);
            }
            *spot = Some(Spot(x, y, w, h));
        }
    }
    if !tiles.iter().all(Tile::is_sound) {
        return Err(Problem::Button);
    }
    page.tiles = tiles;
    if wide {
        (page.wide, page.wide_rows) = (columns, rows);
    } else {
        (page.tall, page.tall_rows) = (columns, rows);
    }
    Ok(())
}

/// What there is to choose from for a tile: null where nobody tells.
#[derive(Serialize)]
struct Choices {
    /// The AI plans with their limits, from NOAH.
    usage: Value,
    /// The devices of the Battery program.
    batteries: Value,
    devices: sound::Devices,
    /// NOAH's programs on this PC.
    programs: Vec<Program>,
}

/// What is known right now. The plans come later when nobody asked for them yet, so the window asks again.
#[tauri::command(async)]
fn choices(deck: Known<'_>) -> Choices {
    let asking = deck.inner().clone();
    tauri::async_runtime::spawn(async move { asking.noah.refresh_usage().await });
    Choices {
        usage: deck.noah.usage(),
        batteries: deck.batteries.read(),
        devices: deck.hands.devices(),
        programs: deck.hands.programs(),
    }
}

#[tauri::command(async)]
fn set_swipe(deck: Known<'_>, swipe: Swipe) -> Answer {
    deck.change(|settings| settings.swipe = swipe)
        .map_err(|_| Problem::Disk)
}

/// Does what the button does, to see whether it works. The window words the failure as the phone does.
#[tauri::command]
async fn try_action(deck: Known<'_>, action: Action) -> Result<(), Failure> {
    let deck = deck.inner().clone();
    server::perform(&deck, action)
        .await
        .unwrap_or(Err(Failure::Refused))
}

/// Lets the user point at a program or shortcut.
#[tauri::command(async)]
fn choose_file(app: AppHandle) -> Option<String> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("*", &["exe", "lnk", "bat", "cmd"]);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    Some(dialog.blocking_pick_file()?.to_string())
}

/// The programs of the Start menu.
#[tauri::command(async)]
fn apps() -> Vec<noah_kit::apps::App> {
    noah_kit::apps::apps()
}

/// What a program looks like, as the address of a picture.
#[tauri::command(async)]
fn logo(deck: Known<'_>, path: String) -> Option<String> {
    let picture = deck.logos.picture(&deck.logo(&path)?)?;
    Some(noah_kit::apps::address(&picture))
}

/// Whether browsers go on drawing a video behind other windows; none where no browser can.
#[tauri::command(async)]
fn browsers_go_on() -> Option<bool> {
    browsers::go_on()
}

/// Windows asks the user first, who may say no. Returns how it is then.
#[tauri::command(async)]
fn let_browsers_go_on(on: bool) -> Option<bool> {
    browsers::ask(on);
    browsers::go_on()
}

/// Where Windows is told whether programs may read the notifications.
#[tauri::command(async)]
fn open_notice_settings() {
    hands::open_settings("privacy-notifications");
}

#[tauri::command]
async fn set_usb(
    deck: Known<'_>,
    links: tauri::State<'_, Links>,
    serial: String,
    on: bool,
) -> Answer {
    deck.change(|settings| {
        settings.usb_off.retain(|off| *off != serial);
        if !on {
            settings.usb_off.push(serial.clone());
        }
    })
    .map_err(|_| Problem::Disk)?;
    if let (Some(adb), false) = (&links.adb, on) {
        adb.unlink(&serial, deck.settings().port).await;
    }
    look_at_usb(&deck, &links).await;
    Ok(())
}

/// Opens the panel on a device: in Deck's own app, which is installed first if need be, or in the browser.
#[tauri::command]
async fn open_on_device(
    deck: Known<'_>,
    links: tauri::State<'_, Links>,
    serial: String,
    browser: bool,
) -> Answer {
    let adb = links.adb.as_ref().ok_or(Problem::Device)?;
    if browser {
        let opened = adb.open_page(&serial, deck.settings().port).await;
        return opened.then_some(()).ok_or(Problem::Device);
    }
    if adb.app(&serial).await != Some(App::Ready) && !adb.install(&serial).await {
        return Err(Problem::Install);
    }
    lock(&links.apps).insert(serial.clone(), App::Ready);
    // With Wi-Fi on, the app also learns the way that works without the cable.
    let invitation = (deck.settings().wifi)
        .then(|| invitation_url(&deck).ok().flatten())
        .flatten();
    let opened = adb
        .open_app(&serial, deck.settings().port, invitation.as_deref())
        .await;
    look_at_usb(&deck, &links).await;
    opened.then_some(()).ok_or(Problem::Device)
}

#[tauri::command(async)]
fn set_wifi(deck: Known<'_>, links: tauri::State<'_, Links>, on: bool) -> Answer {
    deck.change(|settings| settings.wifi = on)
        .map_err(|_| Problem::Disk)?;
    deck.drop_code();
    serve_wifi(&deck, &links);
    Ok(())
}

#[derive(Serialize)]
struct Invitation {
    url: String,
    /// The QR code row by row, true for dark.
    dots: Vec<bool>,
    size: usize,
    seconds: u64,
}

/// The address of the panel over Wi-Fi, with a new code for one device.
fn invitation_url(deck: &Deck) -> Answer<Option<String>> {
    let Some(address) = address() else {
        return Ok(None);
    };
    let code = deck.new_code().map_err(|_| Problem::Disk)?;
    // The part after # stays in the phone's browser until its page sends it back to us.
    Ok(Some(format!(
        "http://{address}:{}/#{code}",
        wifi_port(deck)
    )))
}

/// Puts a new code on show for one device.
#[tauri::command(async)]
fn invite(deck: Known<'_>) -> Answer<Option<Invitation>> {
    let Some(url) = invitation_url(&deck)? else {
        return Ok(None);
    };
    let qr = qrcode::QrCode::new(&url).map_err(|_| Problem::Disk)?;
    Ok(Some(Invitation {
        size: qr.width(),
        dots: (qr.to_colors().into_iter())
            .map(|color| color == qrcode::Color::Dark)
            .collect(),
        url,
        seconds: CODE_AGE.as_secs(),
    }))
}

#[tauri::command]
fn stop_inviting(deck: Known<'_>) {
    deck.drop_code();
}

#[tauri::command(async)]
fn forget(deck: Known<'_>, id: String) -> Answer {
    deck.change(|settings| settings.paired.retain(|paired| paired.id != id))
        .map_err(|_| Problem::Disk)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Options {
    keep_running: bool,
    auto_update: bool,
    language: Language,
    notices: Option<bool>,
    quiet: bool,
}

#[tauri::command(async)]
fn save_options(app: AppHandle, deck: Known<'_>, options: Options) -> Answer {
    deck.change(|settings| {
        settings.keep_running = options.keep_running;
        settings.auto_update = options.auto_update;
        settings.language = options.language;
        settings.notices = options.notices;
        settings.quiet = options.quiet;
    })
    .map_err(|_| Problem::Disk)?;
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY), tray_menu(&app, options.language)) {
        let _ = tray.set_menu(Some(menu));
    }
    Ok(())
}

#[tauri::command(async)]
fn set_start_with_windows(on: bool) -> Answer {
    autostart::set(PRODUCT, on).map_err(|_| Problem::Disk)
}

#[tauri::command]
fn self_update_state(updater: tauri::State<'_, SelfUpdate>) -> State {
    updater.state()
}

#[tauri::command]
async fn self_update_check(app: AppHandle, updater: tauri::State<'_, SelfUpdate>) -> Answer {
    let download = app.state::<Arc<Deck>>().settings().auto_update;
    updater.check(&app, download).await;
    Ok(())
}

#[tauri::command]
async fn self_update_install(app: AppHandle, updater: tauri::State<'_, SelfUpdate>) -> Answer {
    updater.check(&app, true).await;
    updater.install(&app, After::Show);
    Ok(())
}

fn wifi_port(deck: &Deck) -> u16 {
    deck.settings().port.saturating_add(1)
}

/// Serves for as long as the program runs, and waits while another program has the port.
async fn serve(deck: Arc<Deck>, way: Way, port: u16, taken: Arc<AtomicBool>) {
    let address = match way {
        Way::Usb | Way::Pc => Ipv4Addr::LOCALHOST,
        Way::Wifi => Ipv4Addr::UNSPECIFIED,
    };
    loop {
        if let Ok(listener) = tokio::net::TcpListener::bind((address, port)).await {
            taken.store(false, Ordering::Relaxed);
            let _ = axum::serve(listener, server::router(deck.clone(), way, port)).await;
        }
        taken.store(true, Ordering::Relaxed);
        tokio::time::sleep(LOOK_EVERY).await;
    }
}

/// Opens or closes the way in over Wi-Fi, as the settings say. Nothing listens to the network until the
/// user asks for it.
fn serve_wifi(deck: &Arc<Deck>, links: &Links) {
    let mut wifi = lock(&links.wifi);
    if let Some(task) = wifi.take() {
        task.abort();
    }
    links.wifi_port_taken.store(false, Ordering::Relaxed);
    if deck.settings().wifi {
        let taken = links.wifi_port_taken.clone();
        let work = serve(deck.clone(), Way::Wifi, wifi_port(deck), taken);
        *wifi = Some(tauri::async_runtime::spawn(work));
    }
}

async fn look_at_usb(deck: &Deck, links: &Links) {
    if let Some(adb) = &links.adb {
        let settings = deck.settings();
        let mut found = adb.link_all(settings.port, &settings.usb_off).await;
        // Asked once for each time a device is plugged in.
        lock(&links.apps).retain(|serial, _| found.iter().any(|device| device.serial == *serial));
        for device in found.iter_mut().filter(|device| device.linked) {
            let known = lock(&links.apps).get(&device.serial).copied();
            device.app = match known {
                Some(app) => Some(app),
                None => adb.app(&device.serial).await,
            };
            if let Some(app) = device.app {
                lock(&links.apps).insert(device.serial.clone(), app);
            }
        }
        *lock(&links.usb) = found;
    }
}

/// How many devices are connected, on the icon and below it.
fn show_in_tray(app: &AppHandle) {
    let (deck, links) = (app.state::<Arc<Deck>>(), app.state::<Links>());
    let settings = deck.settings();
    let usb = lock(&links.usb)
        .iter()
        .filter(|device| device.linked)
        .count();
    let wifi = (settings.paired.iter())
        .filter(|paired| settings.wifi && deck.is_here(&paired.id))
        .count();
    let count = usb + wifi;
    let mut said = lock(&links.said);
    let Some(tray) = app.tray_by_id(TRAY).filter(|_| *said != Some(count)) else {
        return;
    };
    *said = Some(count);
    let icon = tauri::include_image!("icons/32x32.png");
    let icon = if count > 0 {
        badge::dot(&icon, Mood::Good)
    } else {
        icon
    };
    let _ = tray.set_icon(Some(icon));
    let text = match (count, settings.language) {
        (0, _) => "Deck".into(),
        (_, Language::Th) => format!("Deck ต่ออยู่ {count} เครื่อง"),
        (_, Language::En) => format!("Deck, connected: {count}"),
    };
    together::say(&text);
    let _ = tray.set_tooltip(Some(text));
}

fn show_window(app: &AppHandle) {
    window::show(app, None, |window| {
        (window.title("Deck"))
            .inner_size(1080.0, 780.0)
            .min_inner_size(400.0, 480.0)
            // Without this, Windows takes the tiles that are dragged inside the page.
            .disable_drag_drop_handler()
    });
}

/// Takes back the links to this PC. A phone that goes on asking for a port nobody listens on would keep adb
/// busy for everyone: Windows takes two seconds to refuse each time.
async fn leave_devices(app: &AppHandle) {
    let (deck, links) = (app.state::<Arc<Deck>>(), app.state::<Links>());
    let Some(adb) = &links.adb else { return };
    let port = deck.settings().port;
    let linked = std::mem::take(&mut *lock(&links.usb)).into_iter();
    let all = linked.filter(|device| device.linked).map(|device| {
        let adb = adb.clone();
        tauri::async_runtime::spawn(async move { adb.unlink(&device.serial, port).await })
    });
    let all: Vec<_> = all.collect();
    let _ = tokio::time::timeout(Duration::from_secs(2), async {
        for one in all {
            let _ = one.await;
        }
    })
    .await;
}

fn quit(app: &AppHandle) {
    if app.state::<Arc<Deck>>().settings().auto_update {
        app.state::<SelfUpdate>().install_quietly(app, After::Quit);
    }
    app.exit(0);
}

fn tray_menu(app: &AppHandle, language: Language) -> tauri::Result<Menu<tauri::Wry>> {
    let (open, quit) = match language {
        Language::Th => ("เปิดหน้าต่าง", "ออกจากโปรแกรม"),
        Language::En => ("Open window", "Quit"),
    };
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", open, true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", quit, true, None::<&str>)?,
        ],
    )
}

fn tray(app: &AppHandle, language: Language) -> tauri::Result<()> {
    TrayIconBuilder::with_id(TRAY)
        .icon(tauri::include_image!("icons/32x32.png"))
        .tooltip("Deck")
        .menu(&tray_menu(app, language)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                card::toggle(tray.app_handle(), rect);
            }
        })
        .build(app)?;
    Ok(())
}

/// Programs opened by a button inherit our variables, and those of an editor's terminal upset some.
fn forget_editor() {
    let names = std::env::vars_os().map(|(name, _)| name);
    let of_editor = |name: &std::ffi::OsString| {
        let name = name.to_string_lossy().to_uppercase();
        name.starts_with("ELECTRON_") || name.starts_with("VSCODE_")
    };
    for name in names.filter(of_editor).collect::<Vec<_>>() {
        // SAFETY: no other thread has started yet.
        unsafe { std::env::remove_var(name) };
    }
}

fn main() {
    forget_editor();
    if std::env::args().any(|arg| arg == quiet::OVER) {
        quiet::release_here();
        return;
    }
    if let Some(done) = browsers::set_here(std::env::args()) {
        std::process::exit(i32::from(!done));
    }
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, args, _| match together::order(&args) {
                Order::Window => show_window(app),
                Order::Card(icon) => card::toggle(app, icon),
                Order::Quit => quit(app),
            },
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(SelfUpdate::default())
        .invoke_handler(tauri::generate_handler![
            card::card_fit,
            card::card_close,
            overview,
            save_tile,
            move_tile,
            remove_tile,
            add_page,
            move_page,
            remove_page,
            shape_page,
            set_swipe,
            try_action,
            choose_file,
            apps,
            logo,
            open_notice_settings,
            browsers_go_on,
            let_browsers_go_on,
            choices,
            set_usb,
            open_on_device,
            set_wifi,
            invite,
            stop_inviting,
            forget,
            save_options,
            set_start_with_windows,
            self_update_state,
            self_update_check,
            self_update_install
        ])
        .setup(|app| {
            let app = app.handle();
            let file = app.path().app_local_data_dir()?.join("settings.json");
            let pages = app.asset_resolver();
            let deck = Arc::new(Deck::new(file, ThisPc, Noah::here(), move |path| {
                // An unknown path would give the window's own page.
                let asset = pages.get(path.to_string())?;
                let whole = path.ends_with(".html") || asset.mime_type != "text/html";
                whole.then_some((asset.bytes, asset.mime_type))
            }));
            let links = Links {
                adb: Adb::find(),
                usb: Mutex::default(),
                apps: Mutex::default(),
                usb_port_taken: Arc::default(),
                wifi_port_taken: Arc::default(),
                wifi: Mutex::default(),
                said: Mutex::default(),
            };
            let (settings, taken) = (deck.settings(), links.usb_port_taken.clone());
            tauri::async_runtime::spawn(serve(deck.clone(), Way::Usb, settings.port, taken));
            serve_wifi(&deck, &links);
            tauri::async_runtime::spawn(live::run(deck.clone()));
            if let Some(cast) = castnoah_share::door::folder() {
                tauri::async_runtime::spawn(server::serve_pcs(deck.clone(), cast));
            }
            tauri::async_runtime::spawn(quiet::run(deck.clone(), || autostart::is_on(PRODUCT)));
            app.manage(deck);
            app.manage(links);
            let leaving = app.clone();
            app.state::<SelfUpdate>().before_install(move || {
                let app = leaving.clone();
                quiet::release(&app.state::<Arc<Deck>>().quiet);
                // On a thread of its own, since this may be called from one that must not wait.
                let left = std::thread::spawn(move || {
                    tauri::async_runtime::block_on(leave_devices(&app));
                });
                let _ = left.join();
            });
            tray(app, settings.language)?;
            together::follow(app, TRAY, "deck");
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let (deck, links) = (handle.state::<Arc<Deck>>(), handle.state::<Links>());
                if let Some(adb) = &links.adb {
                    adb.start().await;
                }
                loop {
                    look_at_usb(&deck, &links).await;
                    show_in_tray(&handle);
                    tokio::time::sleep(LOOK_EVERY).await;
                }
            });
            let hidden = std::env::args().any(|arg| arg == HIDDEN_ARG);
            if !(selfupdate::came_back_hidden(app) || hidden) {
                show_window(app);
            }
            selfupdate::watch(app, |app| app.state::<Arc<Deck>>().settings().auto_update);
            Ok(())
        })
        .on_window_event(|window, event| {
            if card::on_window_event(window, event) {
                return;
            }
            window::on_window_event(window, event, || None);
            if let WindowEvent::Destroyed = event {
                let app = window.app_handle();
                let deck = app.state::<Arc<Deck>>();
                deck.drop_code();
                let settings = deck.settings();
                if !settings.keep_running {
                    quit(app);
                } else if settings.auto_update {
                    app.state::<SelfUpdate>().install_quietly(app, After::Hide);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Deck could not start");
    app.run(|app, event| match event {
        // The last window closing is not the end: the phones work until "Quit".
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            quiet::release(&app.state::<Arc<Deck>>().quiet);
            tauri::async_runtime::block_on(leave_devices(app));
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cells_are_kept_with_the_grid_they_were_chosen_in() {
        let mut page = settings::Settings::default().pages.swap_remove(1);
        let clock = |x, w| Lying {
            id: "clock".into(),
            x,
            y: 3,
            w,
            h: 1,
        };
        shape(&mut page, true, Some(6), Some(5), Some(&[clock(2, 4)])).unwrap();
        assert_eq!(
            (page.wide, page.wide_rows, page.tall),
            (Some(6), Some(5), None)
        );
        let tile = page.tiles[0].clone();
        assert_eq!((tile.wide, tile.tall), (Some(Spot(2, 3, 4, 1)), None));
        assert_eq!((tile.w, tile.h), (4, 1));
        // More columns, and the tiles stay.
        shape(&mut page, true, Some(7), None, None).unwrap();
        assert_eq!(page.tiles[0].wide, Some(Spot(2, 3, 4, 1)));
        // Too wide for the other way up, where it is made as wide as there is room.
        shape(&mut page, false, Some(3), None, Some(&[clock(0, 3)])).unwrap();
        let tile = &page.tiles[0];
        assert_eq!((tile.tall, tile.w), (Some(Spot(0, 3, 3, 1)), 4));
        // Nothing is kept of what cannot be.
        assert!(shape(&mut page, true, Some(3), None, Some(&[clock(0, 0)])).is_err());
        assert_eq!(
            (page.wide, page.tiles[0].tall),
            (Some(7), Some(Spot(0, 3, 3, 1)))
        );
        shape(&mut page, true, None, None, None).unwrap();
        assert_eq!((page.wide, page.tiles[0].wide), (None, None));
    }
}
