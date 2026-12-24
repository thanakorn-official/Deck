#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! NOAH Deck: phones and tablets as button panels for this PC.

mod adb;
mod deck;
mod hands;
mod keys;
mod noah;
mod server;
mod settings;
mod sound;

use adb::{Adb, UsbDevice};
use deck::{CODE_AGE, Deck};
use hands::{Failure, ThisPc};
use noah::{Noah, Program};
use noah_kit::selfupdate::{self, After, SelfUpdate, State};
use noah_kit::{HIDDEN_ARG, autostart};
use serde::Serialize;
use server::Way;
use settings::{Button, Language, MOST_BUTTONS};
use std::net::{Ipv4Addr, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;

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
}

type Answer<T = ()> = Result<T, Problem>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The ways in, and what is known of the devices on USB.
struct Links {
    adb: Option<Adb>,
    usb: Mutex<Vec<UsbDevice>>,
    usb_port_taken: Arc<AtomicBool>,
    wifi_port_taken: Arc<AtomicBool>,
    wifi: Mutex<Option<JoinHandle<()>>>,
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
    buttons: Vec<Button>,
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
        buttons: settings.buttons,
        language: settings.language,
        keep_running: settings.keep_running,
        auto_update: settings.auto_update,
        usb_off: settings.usb_off,
        wifi: settings.wifi,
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

/// Saves a changed button, or a new one at the end.
#[tauri::command(async)]
fn save_button(deck: Known<'_>, button: Button) -> Answer {
    if !button.is_sound() {
        return Err(Problem::Button);
    }
    deck.change(|settings| {
        if let Some(old) = settings.buttons.iter_mut().find(|old| old.id == button.id) {
            *old = button;
        } else if settings.buttons.len() < MOST_BUTTONS {
            settings.buttons.push(button);
        } else {
            return Err(Problem::Full);
        }
        Ok(())
    })
    .map_err(|_| Problem::Disk)?
}

#[tauri::command(async)]
fn move_button(deck: Known<'_>, id: String, to: usize) -> Answer {
    deck.change(|settings| {
        let buttons = &mut settings.buttons;
        if let Some(from) = buttons.iter().position(|button| button.id == id) {
            let button = buttons.remove(from);
            buttons.insert(to.min(buttons.len()), button);
        }
    })
    .map_err(|_| Problem::Disk)
}

#[tauri::command(async)]
fn remove_button(deck: Known<'_>, id: String) -> Answer {
    deck.change(|settings| settings.buttons.retain(|button| button.id != id))
        .map_err(|_| Problem::Disk)
}

/// Does what the button does, to see whether it works. The window words the failure as the phone does.
#[tauri::command]
async fn try_button(deck: Known<'_>, button: Button) -> Result<(), Failure> {
    let deck = deck.inner().clone();
    server::perform(&deck, button.action)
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

/// The programs NOAH can open, or none while NOAH is away.
#[tauri::command]
async fn noah_programs(deck: Known<'_>) -> Answer<Option<Vec<Program>>> {
    Ok(deck.noah.programs().await)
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

#[tauri::command]
async fn open_on_device(deck: Known<'_>, links: tauri::State<'_, Links>, serial: String) -> Answer {
    let adb = links.adb.as_ref().ok_or(Problem::Device)?;
    (adb.open_page(&serial, deck.settings().port).await)
        .then_some(())
        .ok_or(Problem::Device)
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

/// Puts a new code on show for one device.
#[tauri::command(async)]
fn invite(deck: Known<'_>) -> Answer<Option<Invitation>> {
    let Some(address) = address() else {
        return Ok(None);
    };
    let code = deck.new_code().map_err(|_| Problem::Disk)?;
    // The part after # stays in the phone's browser until its page sends it back to us.
    let url = format!("http://{address}:{}/#{code}", wifi_port(&deck));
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

#[tauri::command(async)]
fn save_options(
    app: AppHandle,
    deck: Known<'_>,
    keep_running: bool,
    auto_update: bool,
    language: Language,
) -> Answer {
    deck.change(|settings| {
        settings.keep_running = keep_running;
        settings.auto_update = auto_update;
        settings.language = language;
    })
    .map_err(|_| Problem::Disk)?;
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY), tray_menu(&app, language)) {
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
        Way::Usb => Ipv4Addr::LOCALHOST,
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
        let found = adb.link_all(settings.port, &settings.usb_off).await;
        *lock(&links.usb) = found;
    }
}

fn show_window(app: &AppHandle) {
    let app = app.clone();
    // Not on the thread that handles events: making a webview there would wait for itself.
    tauri::async_runtime::spawn(async move {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            return;
        }
        let _ = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default())
            .title("Deck")
            .inner_size(980.0, 720.0)
            .min_inner_size(760.0, 520.0)
            .center()
            .build();
    });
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
                ..
            } = event
            {
                show_window(tray.app_handle());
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
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_window(app)
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(SelfUpdate::default())
        .invoke_handler(tauri::generate_handler![
            overview,
            save_button,
            move_button,
            remove_button,
            try_button,
            choose_file,
            noah_programs,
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
                usb_port_taken: Arc::default(),
                wifi_port_taken: Arc::default(),
                wifi: Mutex::default(),
            };
            let (settings, taken) = (deck.settings(), links.usb_port_taken.clone());
            tauri::async_runtime::spawn(serve(deck.clone(), Way::Usb, settings.port, taken));
            serve_wifi(&deck, &links);
            app.manage(deck);
            app.manage(links);
            tray(app, settings.language)?;
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let (deck, links) = (handle.state::<Arc<Deck>>(), handle.state::<Links>());
                if let Some(adb) = &links.adb {
                    adb.start().await;
                    loop {
                        look_at_usb(&deck, &links).await;
                        tokio::time::sleep(LOOK_EVERY).await;
                    }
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
        .expect("NOAH Deck could not start");
    app.run(|_, event| {
        // The last window closing is not the end: the phones work until "Quit".
        if let RunEvent::ExitRequested {
            code: None, api, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}
