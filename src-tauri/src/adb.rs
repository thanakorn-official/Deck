//! Phones and tablets on USB. `adb reverse` lets each one reach Deck at its own localhost, so nothing
//! is opened to the network.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const PATIENCE: Duration = Duration::from_secs(15);
/// Some phones ask on their screen first whether the app may be installed.
const INSTALL_PATIENCE: Duration = Duration::from_secs(120);

/// Deck's own app for Android, made by `scripts/android.mjs`.
const APK: &[u8] = include_bytes!("../app/deck.apk");
const APK_VERSION: &str = include_str!("../app/version");
const PACKAGE: &str = "app.noah.deck";

/// Whether Deck's app is on a device.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum App {
    Missing,
    Old,
    Ready,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Standing {
    Ready,
    /// Waits for the user to allow USB debugging on its screen.
    Unauthorized,
    Offline,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UsbDevice {
    pub serial: String,
    pub name: String,
    pub standing: Standing,
    /// Its localhost leads here.
    pub linked: bool,
    /// None until it was looked at.
    pub app: Option<App>,
}

#[derive(Clone)]
pub struct Adb(PathBuf);

impl Adb {
    /// The adb of Android Studio, of the usual folders, beside Cast, or on the PATH.
    pub fn find() -> Option<Self> {
        let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        let known = local
            .iter()
            .flat_map(|local| {
                ["Android/Sdk/platform-tools", "Programs/CastNoah"].map(|folder| local.join(folder))
            })
            .chain([PathBuf::from(r"C:\platform-tools")]);
        let path = std::env::var_os("PATH").unwrap_or_default();
        known
            .chain(std::env::split_paths(&path))
            .map(|folder| folder.join("adb.exe"))
            .find(|file| file.is_file())
            .map(Self)
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.0);
        command.args(args).stdin(Stdio::null()).kill_on_drop(true);
        command.creation_flags(CREATE_NO_WINDOW);
        // The server that adb leaves running would hold on to the folder it was started in.
        if let Some(home) = std::env::home_dir() {
            command.current_dir(home);
        }
        command
    }

    /// Starts adb's server. On its own, because the server would keep a pipe of ours open.
    pub async fn start(&self) {
        let mut command = self.command(&["start-server"]);
        let run = command.stdout(Stdio::null()).stderr(Stdio::null()).status();
        let _ = tokio::time::timeout(PATIENCE, run).await;
    }

    /// What adb printed, if it went well.
    async fn run(&self, args: &[&str]) -> Option<String> {
        self.run_for(PATIENCE, args).await
    }

    async fn run_for(&self, patience: Duration, args: &[&str]) -> Option<String> {
        let mut command = self.command(args);
        let output = tokio::time::timeout(patience, command.output()).await;
        let output = output.ok()?.ok()?;
        (output.status.success()).then(|| String::from_utf8_lossy(&output.stdout).into_owned())
    }

    /// Every device on USB. Those that are not `left_alone` are linked to `port`.
    pub async fn link_all(&self, port: u16, left_alone: &[String]) -> Vec<UsbDevice> {
        let mut devices = parse(&self.run(&["devices", "-l"]).await.unwrap_or_default());
        for device in &mut devices {
            if device.standing == Standing::Ready && !left_alone.contains(&device.serial) {
                // Again each time: the link ends when the cable is pulled, and there is no telling.
                let port = format!("tcp:{port}");
                let args = ["-s", &device.serial, "reverse", &port, &port];
                device.linked = self.run(&args).await.is_some();
            }
        }
        devices
    }

    pub async fn unlink(&self, serial: &str, port: u16) {
        let port = format!("tcp:{port}");
        self.run(&["-s", serial, "reverse", "--remove", &port])
            .await;
    }

    /// Opens Deck in the browser of the device.
    pub async fn open_page(&self, serial: &str, port: u16) -> bool {
        let page = format!("http://localhost:{port}/");
        let args = ["-s", serial, "shell", "am", "start"];
        let view = ["-a", "android.intent.action.VIEW", "-d", &page];
        self.run(&[&args[..], &view].concat()).await.is_some()
    }
}

impl Adb {
    /// None if the device did not say.
    pub async fn app(&self, serial: &str) -> Option<App> {
        let args = ["-s", serial, "shell", "dumpsys", "package", PACKAGE];
        Some(app_in(&self.run(&args).await?))
    }

    pub async fn install(&self, serial: &str) -> bool {
        let file = std::env::temp_dir().join(format!("noah-deck-{APK_VERSION}.apk"));
        if tokio::fs::write(&file, APK).await.is_err() {
            return false;
        }
        let path = file.to_string_lossy();
        let args = ["-s", serial, "install", "-r", &path];
        let said = self.run_for(INSTALL_PATIENCE, &args).await;
        let _ = tokio::fs::remove_file(&file).await;
        // Older versions of adb end well even if the device said no.
        said.is_some_and(|said| said.contains("Success"))
    }

    /// Opens the app, and lets it know the way over Wi-Fi if there is one.
    pub async fn open_app(&self, serial: &str, port: u16, invitation: Option<&str>) -> bool {
        let (activity, port) = (format!("{PACKAGE}/.Main"), port.to_string());
        let mut args = vec!["-s", serial, "shell", "am", "start", "-n", &activity];
        args.extend(["--ei", "port", &port]);
        // The shell of the device reads this once more.
        let quoted = invitation.map(|url| format!("'{url}'"));
        if let Some(url) = &quoted {
            args.extend(["--es", "wifi", url]);
        }
        (self.run(&args).await).is_some_and(|said| !said.contains("Error"))
    }
}

/// Reads what `dumpsys package` says of our app; of one it does not have it says nothing useful.
fn app_in(text: &str) -> App {
    let mut versions = (text.lines()).filter_map(|line| line.trim().strip_prefix("versionName="));
    match versions.next() {
        None => App::Missing,
        Some(version) if version == APK_VERSION.trim() => App::Ready,
        Some(_) => App::Old,
    }
}

impl AsRef<Path> for Adb {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

/// Reads `adb devices -l`. Devices over Wi-Fi are left out: they have an address, not a serial number.
fn parse(text: &str) -> Vec<UsbDevice> {
    let device = |line: &str| {
        let mut words = line.split_whitespace();
        let serial = words.next()?;
        let standing = match words.next()? {
            "device" => Standing::Ready,
            "unauthorized" => Standing::Unauthorized,
            "offline" => Standing::Offline,
            _ => return None,
        };
        let model = words.find_map(|word| word.strip_prefix("model:"));
        let plain = |c: char| c.is_ascii_alphanumeric() || "-_.".contains(c);
        serial.chars().all(plain).then(|| UsbDevice {
            serial: serial.into(),
            name: model.unwrap_or(serial).replace('_', " "),
            standing,
            linked: false,
            app: None,
        })
    };
    text.lines().filter_map(device).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_app_on_a_device_is_ours_older_or_missing() {
        assert_eq!(
            app_in("Unable to find package: app.noah.deck"),
            App::Missing
        );
        assert_eq!(
            app_in("    versionCode=1\r\n    versionName=000\r\n"),
            App::Old
        );
        let ours = format!("    versionName={APK_VERSION}\r\n");
        assert_eq!(app_in(&ours), App::Ready);
        assert!(APK.starts_with(b"PK"));
    }

    #[test]
    fn devices_are_read_from_what_adb_prints() {
        let text = "* daemon started successfully\r\nList of devices attached\r\n\
            1a2b3c4d               device product:A model:Hyper_Max device:x transport_id:1\r\n\
            R58N                   unauthorized transport_id:2\r\n\
            192.168.1.9:5555       device product:B model:Pixel device:y transport_id:3\r\n\
            emulator-5554          offline transport_id:4\r\n\r\n";
        let found: Vec<_> = parse(text)
            .into_iter()
            .map(|d| (d.serial, d.name, d.standing))
            .collect();
        assert_eq!(
            found,
            [
                ("1a2b3c4d".into(), "Hyper Max".into(), Standing::Ready),
                ("R58N".into(), "R58N".into(), Standing::Unauthorized),
                (
                    "emulator-5554".into(),
                    "emulator-5554".into(),
                    Standing::Offline
                ),
            ] as [(String, String, Standing); 3]
        );
        assert_eq!(parse(""), []);
    }
}
