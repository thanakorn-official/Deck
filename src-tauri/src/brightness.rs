//! How bright the built-in screen is. Windows keeps it where only WMI reaches, and its own slider follows along.

use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
    CoSetProxyBlanket, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE,
};
use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::{
    IWbemClassObject, IWbemLocator, IWbemServices, WBEM_FLAG_FORWARD_ONLY,
    WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_FLAG_RETURN_WBEM_COMPLETE, WbemLocator,
};
use windows::core::{BSTR, Error, PCWSTR, Result, w};

/// Longer than this nobody waits for an answer.
const PATIENCE: i32 = 2000;

fn services() -> Result<IWbemServices> {
    // SAFETY: plain COM calls. Setting COM up again on a thread that has it changes nothing.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
        let none = BSTR::new();
        let services = locator.ConnectServer(
            &BSTR::from(r"ROOT\WMI"),
            &none,
            &none,
            &none,
            0,
            &none,
            None,
        )?;
        CoSetProxyBlanket(
            &services,
            RPC_C_AUTHN_WINNT,
            RPC_C_AUTHZ_NONE,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_CALL,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )?;
        Ok(services)
    }
}

/// The one of a class that stands for the screen in use. None on a PC without a screen of its own.
fn active(services: &IWbemServices, class: &str) -> Result<IWbemClassObject> {
    let query = BSTR::from(format!("SELECT * FROM {class} WHERE Active = TRUE"));
    let mut found = [None];
    let mut count = 0;
    // SAFETY: calls on live interfaces; `found` and `count` outlive them.
    unsafe {
        let all = services.ExecQuery(
            &BSTR::from("WQL"),
            &query,
            WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
            None,
        )?;
        all.Next(PATIENCE, &mut found, &mut count).ok()?;
    }
    found[0].take().ok_or_else(Error::empty)
}

fn value(of: &IWbemClassObject, name: PCWSTR) -> Result<VARIANT> {
    let mut value = VARIANT::default();
    // SAFETY: the value outlives the call and frees itself.
    unsafe { of.Get(name, 0, &mut value, None, None)? };
    Ok(value)
}

/// Percent; none where the screen cannot be told.
pub fn read() -> Option<u8> {
    let screen = active(&services().ok()?, "WmiMonitorBrightness").ok()?;
    let level = i32::try_from(&value(&screen, w!("CurrentBrightness")).ok()?).ok()?;
    u8::try_from(level).ok().filter(|level| *level <= 100)
}

pub fn set(percent: u8) -> Result<()> {
    let services = services()?;
    let class = BSTR::from("WmiMonitorBrightnessMethods");
    let screen = active(&services, &class.to_string())?;
    let path = BSTR::try_from(&value(&screen, w!("__PATH"))?)?;
    let mut methods = None;
    let mut asks = None;
    // SAFETY: calls on live interfaces; everything handed over outlives them.
    unsafe {
        let complete = WBEM_FLAG_RETURN_WBEM_COMPLETE;
        services.GetObject(&class, complete, None, Some(&mut methods), None)?;
        let methods: IWbemClassObject = methods.ok_or_else(Error::empty)?;
        methods.GetMethod(w!("WmiSetBrightness"), 0, &mut asks, std::ptr::null_mut())?;
        let with = asks.ok_or_else(Error::empty)?.SpawnInstance(0)?;
        with.Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0)?;
        with.Put(w!("Brightness"), 0, &VARIANT::from(percent.min(100)), 0)?;
        let name = BSTR::from("WmiSetBrightness");
        services.ExecMethod(&path, &name, complete, None, &with, None, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sets the brightness there is already, which nobody sees. A build server has no such screen.
    #[test]
    fn the_brightness_can_be_read_and_set() {
        match read() {
            Some(level) => {
                set(level).unwrap();
                assert_eq!(read(), Some(level));
            }
            None => assert!(set(50).is_err()),
        }
    }
}
