//! How busy the graphics card is, as the Task Manager counts it.

use std::collections::HashMap;
use windows::Win32::System::Performance::*;
use windows::core::{PCWSTR, w};

/// One figure for each part of a card and each program that uses it.
const ENGINES: PCWSTR = w!(r"\GPU Engine(*)\Utilization Percentage");

pub struct Gpu {
    query: PDH_HQUERY,
    counter: PDH_HCOUNTER,
    /// Eight bytes each, so that the entries in it lie as they must.
    room: Vec<u64>,
}

// SAFETY: a query belongs to no thread; it is only ever used by one at a time, through `&mut`.
unsafe impl Send for Gpu {}

impl Drop for Gpu {
    fn drop(&mut self) {
        // SAFETY: opened in `open` and closed only here.
        unsafe { PdhCloseQuery(self.query) };
    }
}

impl Gpu {
    /// None on a PC without a card that Windows counts.
    pub fn open() -> Option<Self> {
        let mut gpu = Self {
            query: PDH_HQUERY::default(),
            counter: PDH_HCOUNTER::default(),
            room: Vec::new(),
        };
        // SAFETY: the places to write to are ours, and the query is closed when `gpu` goes.
        unsafe {
            if PdhOpenQueryW(None, 0, &mut gpu.query) != 0 {
                std::mem::forget(gpu);
                return None;
            }
            if PdhAddEnglishCounterW(gpu.query, ENGINES, 0, &mut gpu.counter) != 0 {
                return None;
            }
            // A share of time needs two looks.
            PdhCollectQueryData(gpu.query);
        }
        Some(gpu)
    }

    /// Percent, since the last look.
    pub fn read(&mut self) -> Option<u8> {
        // SAFETY: Windows is told how much room there is and says how many entries it wrote there. Their
        // names lie in the same room, end with 0, and are read before it is used again.
        unsafe {
            if PdhCollectQueryData(self.query) != 0 {
                return None;
            }
            let mut count = 0;
            for _ in 0..3 {
                let mut bytes = (self.room.len() * 8) as u32;
                let items = (bytes > 0).then(|| self.room.as_mut_ptr().cast());
                let done = PdhGetFormattedCounterArrayW(
                    self.counter,
                    PDH_FMT_DOUBLE,
                    &mut bytes,
                    &mut count,
                    items,
                );
                if done == PDH_MORE_DATA {
                    // Some more, for programs that start in between.
                    self.room.resize(bytes as usize / 8 + 512, 0);
                    continue;
                }
                if done != 0 {
                    return None;
                }
                let items: *const PDH_FMT_COUNTERVALUE_ITEM_W = self.room.as_ptr().cast();
                let items = std::slice::from_raw_parts(items, count as usize);
                let figures = items.iter().filter_map(|item| {
                    let name = item.szName.to_string().ok()?;
                    Some((name, item.FmtValue.Anonymous.doubleValue))
                });
                return busiest(figures);
            }
        }
        None
    }
}

/// The programs share each part of a card; a card is as busy as its busiest part.
fn busiest(figures: impl Iterator<Item = (String, f64)>) -> Option<u8> {
    let mut parts: HashMap<String, f64> = HashMap::new();
    for (name, percent) in figures {
        // pid_1234_luid_0x…_phys_0_eng_3_engtype_3D
        let part = name.split_once("_luid_").map_or(&*name, |(_, part)| part);
        *parts.entry(part.to_string()).or_default() += percent;
    }
    let most = parts.into_values().reduce(f64::max)?;
    Some(most.clamp(0.0, 100.0).round() as u8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_add_up_and_the_busiest_part_counts() {
        let figures = [
            ("pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 30.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 12.4),
            ("pid_1_luid_0x0_0x1_phys_0_eng_1_engtype_VideoDecode", 35.0),
            ("pid_1_luid_0x0_0x2_phys_0_eng_0_engtype_3D", 5.0),
        ];
        let figures = figures.map(|(name, percent)| (name.to_string(), percent));
        assert_eq!(busiest(figures.into_iter()), Some(42));
        assert_eq!(busiest([("x".to_string(), 180.0)].into_iter()), Some(100));
        assert_eq!(busiest(std::iter::empty()), None);
    }

    #[test]
    #[ignore = "says how this PC does"]
    fn how_long_it_takes() {
        let mut gpu = Gpu::open().unwrap();
        for _ in 0..4 {
            std::thread::sleep(std::time::Duration::from_millis(500));
            let start = std::time::Instant::now();
            println!("{:?} in {:?}", gpu.read(), start.elapsed());
        }
    }
}
