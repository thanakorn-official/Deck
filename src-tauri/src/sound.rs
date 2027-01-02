//! The sound of this PC: the speakers' volume, the mute switch of the microphone, and which of its speakers and
//! microphones are in use.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::E_INVALIDARG;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    DEVICE_STATE_ACTIVE, DigitalAudioDisplayDevice, EDataFlow, ERole, Headphones, Headset,
    IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, PKEY_AudioEndpoint_FormFactor, eCapture,
    eCommunications, eConsole, eMultimedia, eRender,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, STGM_READ,
};
use windows::core::{GUID, HRESULT, HSTRING, PCWSTR, Result};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    /// Percent; none without speakers.
    pub volume: Option<u8>,
    pub sound_muted: bool,
    /// None without a microphone.
    pub mic_muted: Option<bool>,
    /// The same of those that were asked for by their ids, where they can be used now.
    pub mics: BTreeMap<String, bool>,
    pub speakers: BTreeMap<String, Loud>,
}

/// How loud one speaker is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Loud {
    /// Percent.
    pub volume: u8,
    pub muted: bool,
}

/// Where sound comes out, or goes in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    Output,
    Input,
}

impl Way {
    fn flow(self) -> EDataFlow {
        match self {
            Self::Output => eRender,
            Self::Input => eCapture,
        }
    }
}

/// What a device looks like.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    Speaker,
    Headphones,
    /// The speakers of a monitor or television.
    Screen,
    Mic,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Device {
    pub id: String,
    /// As Windows writes it, mostly `what it is (what it belongs to)`.
    pub name: String,
    pub shape: Shape,
    /// The one that programs use unless they were told otherwise.
    pub current: bool,
}

/// The devices that can be used now.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Devices {
    pub output: Vec<Device>,
    pub input: Vec<Device>,
}

/// The microphone chosen in NOAH Microphone, so that both programs switch the same one.
pub fn chosen_mic() -> Option<String> {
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
fn all_devices() -> Result<IMMDeviceEnumerator> {
    // SAFETY: plain COM calls. Setting COM up again on a thread that has it changes nothing.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
    }
}

fn endpoint(flow: EDataFlow, chosen: Option<String>) -> Result<IAudioEndpointVolume> {
    let all = all_devices()?;
    // SAFETY: plain COM calls on live interfaces of this thread.
    unsafe {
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

/// One speaker by its id, or the one in use.
fn speakers(of: Option<&str>) -> Result<IAudioEndpointVolume> {
    of.map_or_else(|| endpoint(eRender, None), |id| this(Way::Output, id))
}

fn loud(speakers: &IAudioEndpointVolume) -> Result<Loud> {
    // SAFETY: calls on a live interface of this thread.
    unsafe {
        Ok(Loud {
            volume: (speakers.GetMasterVolumeLevelScalar()? * 100.0).round() as u8,
            muted: speakers.GetMute().is_ok_and(|muted| muted.as_bool()),
        })
    }
}

/// This very one, if it can be used now.
fn this(way: Way, id: &str) -> Result<IAudioEndpointVolume> {
    let all = all_devices()?;
    if !list(&all, way)?.iter().any(|device| device.id == id) {
        return Err(E_INVALIDARG.into());
    }
    endpoint(way.flow(), Some(id.into()))
}

/// `past` is a choice in NOAH Microphone that no longer counts: see `Settings::past_mic`.
fn microphone(past: Option<&str>) -> Result<IAudioEndpointVolume> {
    endpoint(eCapture, chosen_mic().filter(|id| Some(&**id) != past))
}

fn id_of(device: &IMMDevice) -> Result<String> {
    // SAFETY: GetId hands over a string that ends in zero and that we free once, after copying it.
    unsafe {
        let text = device.GetId()?;
        let copy = text.to_string().unwrap_or_default();
        CoTaskMemFree(Some(text.0.cast()));
        Ok(copy)
    }
}

fn in_use(all: &IMMDeviceEnumerator, way: Way, role: ERole) -> Option<String> {
    // SAFETY: a call on a live interface of this thread.
    let device = unsafe { all.GetDefaultAudioEndpoint(way.flow(), role) };
    device.and_then(|device| id_of(&device)).ok()
}

fn list(all: &IMMDeviceEnumerator, way: Way) -> Result<Vec<Device>> {
    // SAFETY: calls on live interfaces of this thread.
    unsafe {
        let current = in_use(all, way, eConsole);
        let found = all.EnumAudioEndpoints(way.flow(), DEVICE_STATE_ACTIVE)?;
        let mut devices = Vec::new();
        for index in 0..found.GetCount()? {
            // One that is pulled out meanwhile is left out.
            let device = found.Item(index).and_then(|device| {
                let store = device.OpenPropertyStore(STGM_READ)?;
                let form = (store.GetValue(&PKEY_AudioEndpoint_FormFactor))
                    .and_then(|form| u32::try_from(&form))
                    .map(|form| form as i32);
                let shape = match (way, form) {
                    (Way::Input, _) => Shape::Mic,
                    (_, Ok(form)) if form == Headphones.0 || form == Headset.0 => Shape::Headphones,
                    (_, Ok(form)) if form == DigitalAudioDisplayDevice.0 => Shape::Screen,
                    _ => Shape::Speaker,
                };
                let id = id_of(&device)?;
                Ok(Device {
                    name: store.GetValue(&PKEY_Device_FriendlyName)?.to_string(),
                    shape,
                    current: Some(&id) == current.as_ref(),
                    id,
                })
            });
            devices.extend(device);
        }
        Ok(devices)
    }
}

pub fn devices() -> Devices {
    let Ok(all) = all_devices() else {
        return Devices::default();
    };
    Devices {
        output: list(&all, Way::Output).unwrap_or_default(),
        input: list(&all, Way::Input).unwrap_or_default(),
    }
}

/// How Windows' own sound settings change the device in use. Microsoft does not document it, but it has been the
/// same since Windows 7. Only the last function is called; the others keep it in its place.
#[windows_core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: windows_core::IUnknown {
    fn get_mix_format(&self) -> HRESULT;
    fn get_device_format(&self) -> HRESULT;
    fn reset_device_format(&self) -> HRESULT;
    fn set_device_format(&self) -> HRESULT;
    fn get_processing_period(&self) -> HRESULT;
    fn set_processing_period(&self) -> HRESULT;
    fn get_share_mode(&self) -> HRESULT;
    fn set_share_mode(&self) -> HRESULT;
    fn get_property_value(&self) -> HRESULT;
    fn set_property_value(&self) -> HRESULT;
    fn set_default_endpoint(&self, id: PCWSTR, role: ERole) -> HRESULT;
}
/// Windows keeps one device for each: programs, music and calls.
const ROLES: [ERole; 3] = [eConsole, eMultimedia, eCommunications];
const POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

/// Makes Windows use this device for everything, calls too. Only one that can be used now is taken.
pub fn choose(way: Way, id: &str) -> Result<()> {
    let all = all_devices()?;
    if !list(&all, way)?.iter().any(|device| device.id == id) {
        return Err(E_INVALIDARG.into());
    }
    let id = HSTRING::from(id);
    // SAFETY: the id lives until the calls return, and the function has this form in every Windows since 7.
    unsafe {
        let policy: IPolicyConfig = CoCreateInstance(&POLICY_CONFIG, None, CLSCTX_ALL)?;
        for role in ROLES {
            policy
                .set_default_endpoint(PCWSTR(id.as_ptr()), role)
                .ok()?;
        }
    }
    Ok(())
}

/// `mics` and `own` are the ids of microphones and speakers that are wanted besides those in use.
pub fn read(past_mic: Option<&str>, mics: &[String], own: &[String]) -> Sound {
    let mut sound = Sound::default();
    if let Ok(now) = speakers(None).and_then(|speakers| loud(&speakers)) {
        (sound.volume, sound.sound_muted) = (Some(now.volume), now.muted);
    }
    for id in own {
        if let Ok(now) = speakers(Some(id)).and_then(|speakers| loud(&speakers)) {
            sound.speakers.insert(id.clone(), now);
        }
    }
    // SAFETY: calls on live interfaces of this thread.
    unsafe {
        sound.mic_muted = microphone(past_mic)
            .and_then(|mic| mic.GetMute())
            .ok()
            .map(|muted| muted.as_bool());
        for id in mics {
            if let Ok(muted) = this(Way::Input, id).and_then(|mic| mic.GetMute()) {
                sound.mics.insert(id.clone(), muted.as_bool());
            }
        }
    }
    sound
}

fn toggle(endpoint: Result<IAudioEndpointVolume>) -> Result<()> {
    let endpoint = endpoint?;
    // SAFETY: as above; no event context is passed.
    unsafe { endpoint.SetMute(!endpoint.GetMute()?.as_bool(), std::ptr::null()) }
}

pub fn toggle_mic(past: Option<&str>) -> Result<()> {
    toggle(microphone(past))
}

/// The switch of one microphone, whether it is in use or not.
pub fn toggle_this_mic(id: &str) -> Result<()> {
    toggle(this(Way::Input, id))
}

pub fn toggle_speakers(of: Option<&str>) -> Result<()> {
    toggle(speakers(of))
}

/// Sets the volume, and like Windows' own slider makes muted speakers sound again.
pub fn set_volume(of: Option<&str>, percent: u8) -> Result<()> {
    let speakers = speakers(of)?;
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
        let here = read(None, &[], &[]);
        assert!(here.volume.is_none_or(|volume| volume <= 100));
        let there = std::thread::spawn(|| read(None, &[], &[])).join().unwrap();
        assert_eq!(here.volume.is_some(), there.volume.is_some());
    }

    /// Chooses the devices that are in use already, and only where that changes nothing: calls may have a device of
    /// their own. A build server may have none.
    #[test]
    fn the_device_in_use_can_be_read_and_chosen() {
        let before = devices();
        let all = all_devices().unwrap();
        for (way, list) in [(Way::Output, &before.output), (Way::Input, &before.input)] {
            assert!(list.iter().filter(|device| device.current).count() <= 1);
            assert!(list.iter().all(|device| !device.name.is_empty()));
            assert!(choose(way, "no such device").is_err());
            let one = |device: &&Device| {
                (ROLES.iter()).all(|role| in_use(&all, way, *role).as_ref() == Some(&device.id))
            };
            if let Some(device) = list.iter().find(one) {
                choose(way, &device.id).unwrap();
            }
        }
        // A microphone is no speaker.
        if let Some(mic) = before.input.first() {
            let known = read(None, &[mic.id.clone(), "no such device".into()], &[]).mics;
            assert!(known.len() == 1 && known.contains_key(&mic.id));
            assert!(toggle_this_mic("no such device").is_err());
            assert!(choose(Way::Output, &mic.id).is_err());
        }
        if let Some(speaker) = before.output.iter().find(|device| device.current) {
            let asked = [speaker.id.clone(), "no such device".into()];
            let known = read(None, &[], &asked);
            assert_eq!(known.speakers.len(), 1);
            assert_eq!(Some(known.speakers[&speaker.id].volume), known.volume);
            assert!(set_volume(Some("no such device"), 50).is_err());
        }
        assert_eq!(devices(), before);
    }
}
