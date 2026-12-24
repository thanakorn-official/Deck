//! The sound of this PC: the speakers' volume, and the mute switch of the microphone.

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    DEVICE_STATE_ACTIVE, EDataFlow, IMMDeviceEnumerator, MMDeviceEnumerator, eCapture, eConsole,
    eRender,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
};
use windows::core::{HSTRING, Result};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    /// Percent; none without speakers.
    pub volume: Option<u8>,
    pub sound_muted: bool,
    /// None without a microphone.
    pub mic_muted: Option<bool>,
}

/// The microphone chosen in NOAH Microphone, so that both programs switch the same one.
fn chosen_mic() -> Option<String> {
    #[derive(Deserialize)]
    struct Settings {
        mic: Choice,
    }
    #[derive(Deserialize)]
    struct Choice {
        id: Option<String>,
    }
    let folder = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    let text = std::fs::read(folder.join("app.noah.microphone/settings.json")).ok()?;
    serde_json::from_slice::<Settings>(&text).ok()?.mic.id
}

/// Any thread may call this; what it returns is used at once and stays on that thread.
fn endpoint(flow: EDataFlow, chosen: Option<String>) -> Result<IAudioEndpointVolume> {
    // SAFETY: plain COM calls on live interfaces of this thread. Setting COM up again on a thread that
    // has it changes nothing.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let chosen = chosen
            .and_then(|id| all.GetDevice(&HSTRING::from(id)).ok())
            .filter(|device| device.GetState().is_ok_and(|s| s == DEVICE_STATE_ACTIVE));
        let device = match chosen {
            Some(device) => device,
            None => all.GetDefaultAudioEndpoint(flow, eConsole)?,
        };
        device.Activate(CLSCTX_ALL, None)
    }
}

fn speakers() -> Result<IAudioEndpointVolume> {
    endpoint(eRender, None)
}

fn microphone() -> Result<IAudioEndpointVolume> {
    endpoint(eCapture, chosen_mic())
}

pub fn read() -> Sound {
    let mut sound = Sound::default();
    // SAFETY: calls on live interfaces of this thread.
    unsafe {
        if let Ok(speakers) = speakers() {
            sound.volume = speakers
                .GetMasterVolumeLevelScalar()
                .ok()
                .map(|level| (level * 100.0).round() as u8);
            sound.sound_muted = speakers.GetMute().is_ok_and(|muted| muted.as_bool());
        }
        sound.mic_muted = microphone()
            .and_then(|mic| mic.GetMute())
            .ok()
            .map(|muted| muted.as_bool());
    }
    sound
}

fn toggle(endpoint: Result<IAudioEndpointVolume>) -> Result<()> {
    let endpoint = endpoint?;
    // SAFETY: as above; no event context is passed.
    unsafe { endpoint.SetMute(!endpoint.GetMute()?.as_bool(), std::ptr::null()) }
}

pub fn toggle_mic() -> Result<()> {
    toggle(microphone())
}

pub fn toggle_speakers() -> Result<()> {
    toggle(speakers())
}

/// Sets the volume, and like Windows' own slider makes muted speakers sound again.
pub fn set_volume(percent: u8) -> Result<()> {
    let speakers = speakers()?;
    let level = f32::from(percent.min(100)) / 100.0;
    // SAFETY: as above.
    unsafe {
        speakers.SetMasterVolumeLevelScalar(level, std::ptr::null())?;
        speakers.SetMute(false, std::ptr::null())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads the real devices; a build server may have none.
    #[test]
    fn the_sound_can_be_read_from_any_thread() {
        let here = read();
        assert!(here.volume.is_none_or(|volume| volume <= 100));
        let there = std::thread::spawn(read).join().unwrap();
        assert_eq!(here.volume.is_some(), there.volume.is_some());
    }
}
