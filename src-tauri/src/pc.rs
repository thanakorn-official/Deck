//! How busy this PC is, and how full its battery and its disk.

use crate::gpu::Gpu;
use serde::Serialize;
use std::time::Instant;
use windows::Win32::Foundation::FILETIME;
use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;
use windows::core::HSTRING;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Pc {
    /// Percent.
    pub cpu: u8,
    pub memory: u8,
    /// Percent; None where Windows does not count it, or nobody asks.
    pub gpu: Option<u8>,
    pub disk: Option<Disk>,
    /// Kilobytes a second.
    pub down: u32,
    pub up: u32,
    pub battery: Option<Battery>,
}

/// The disk Windows is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Disk {
    /// Percent.
    pub used: u8,
    /// Gigabytes.
    pub free: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Battery {
    pub level: u8,
    pub charging: bool,
}

/// Remembers the last look, because Windows only counts up.
#[derive(Default)]
pub struct Meter {
    last: Option<(Instant, [u64; 2], [u64; 2])>,
    gpu: Option<Gpu>,
    now: Pc,
}

impl Meter {
    /// `gpu` is whether that is shown anywhere: it takes the longest to find out.
    pub fn read(&mut self, gpu: bool) -> Pc {
        let (at, times, bytes) = (Instant::now(), times(), bytes());
        if let Some((before, old_times, old_bytes)) = self.last {
            let [idle, all] = [0, 1].map(|i| times[i].saturating_sub(old_times[i]));
            self.now.cpu = (100 - (idle * 100).checked_div(all).unwrap_or(100).min(100)) as u8;
            let seconds = (at - before).as_secs_f64().max(0.1);
            let [down, up] = [0, 1]
                .map(|i| (bytes[i].saturating_sub(old_bytes[i]) as f64 / seconds / 1024.0) as u32);
            (self.now.down, self.now.up) = (down, up);
        }
        self.last = Some((at, times, bytes));
        self.now.memory = memory();
        self.now.battery = battery();
        self.now.disk = disk();
        if !gpu {
            self.gpu = None;
        } else if self.gpu.is_none() {
            self.gpu = Gpu::open();
        }
        self.now.gpu = self.gpu.as_mut().and_then(Gpu::read);
        self.now.clone()
    }
}

/// The time all processors spent on nothing, and on everything, that nothing included.
fn times() -> [u64; 2] {
    let (mut idle, mut kernel, mut user) = Default::default();
    // SAFETY: three places of ours to write to.
    let _ = unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) };
    let ticks =
        |time: FILETIME| u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime);
    [ticks(idle), ticks(kernel) + ticks(user)]
}

fn memory() -> u8 {
    let mut status = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: a structure of ours that says how long it is.
    let _ = unsafe { GlobalMemoryStatusEx(&mut status) };
    status.dwMemoryLoad.min(100) as u8
}

fn disk() -> Option<Disk> {
    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    let (mut free, mut all) = (0_u64, 0_u64);
    // SAFETY: the text outlives the call, and the numbers are ours.
    unsafe {
        GetDiskFreeSpaceExW(
            &HSTRING::from(drive + r"\"),
            None,
            Some(&mut all),
            Some(&mut free),
        )
    }
    .ok()?;
    let used = (all.saturating_sub(free) * 100).checked_div(all)?;
    Some(Disk {
        used: used.min(100) as u8,
        free: (free >> 30) as u32,
    })
}

fn battery() -> Option<Battery> {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: a structure of ours.
    unsafe { GetSystemPowerStatus(&mut status) }.ok()?;
    // 128 is "no battery", 255 "unknown".
    (status.BatteryLifePercent <= 100 && status.BatteryFlag & 128 == 0).then_some(Battery {
        level: status.BatteryLifePercent,
        charging: status.ACLineStatus == 1,
    })
}

/// Received and sent through real network cards, not the copies that VPNs and filters keep.
fn bytes() -> [u64; 2] {
    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    let mut sum = [0; 2];
    // SAFETY: Windows fills the table, which is read before it is given back.
    unsafe {
        if GetIfTable2(&mut table).is_ok() && !table.is_null() {
            let rows = std::slice::from_raw_parts(
                (&raw const (*table).Table)
                    .cast::<windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2>(),
                (*table).NumEntries as usize,
            );
            const HARDWARE: u8 = 1;
            for row in rows {
                let flags = row.InterfaceAndOperStatusFlags._bitfield;
                if row.OperStatus == IfOperStatusUp && flags & HARDWARE != 0 {
                    sum[0] += row.InOctets;
                    sum[1] += row.OutOctets;
                }
            }
            FreeMibTable(table.cast());
        }
    }
    sum
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn this_pc_can_be_read_again_and_again() {
        let mut meter = Meter::default();
        meter.read(true);
        std::thread::sleep(std::time::Duration::from_millis(120));
        let now = meter.read(true);
        assert!(now.cpu <= 100 && (1..=100).contains(&now.memory), "{now:?}");
        assert!(now.disk.is_some_and(|disk| (1..=100).contains(&disk.used)));
        assert!(now.gpu.is_none_or(|gpu| gpu <= 100));
        assert_eq!(meter.read(false).gpu, None);
        assert!(now.battery.is_none_or(|battery| battery.level <= 100));
    }
}
