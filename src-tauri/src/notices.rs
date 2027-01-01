//! The notifications of this PC, as they wait in Windows' own list. They are read only while the user lets Deck show
//! them, and only kept in memory.

use serde::Serialize;
use windows::UI::Notifications::Management::{
    UserNotificationListener as Listener, UserNotificationListenerAccessStatus as Access,
};
use windows::UI::Notifications::{NotificationKinds, UserNotification};
use windows::core::Result;

/// Nobody reads more than this on a panel.
const MOST: usize = 40;
const LONGEST: usize = 300;
/// From 1601, where Windows begins to count, to 1970.
const BEFORE_1970: i64 = 11_644_473_600_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Notice {
    pub id: u32,
    /// The name of the program it is from.
    pub app: String,
    /// How Windows knows that program.
    #[serde(skip)]
    pub from: String,
    pub title: String,
    pub text: String,
    /// When it came, in milliseconds since 1970.
    pub at: i64,
}

/// Whether Windows lets programs read them at all.
pub fn may() -> bool {
    listener().is_some()
}

fn listener() -> Option<Listener> {
    let listener = Listener::Current().ok()?;
    (listener.GetAccessStatus().ok()? == Access::Allowed).then_some(listener)
}

/// The newest first; none at all where Windows does not let programs read them.
pub fn read() -> Option<Vec<Notice>> {
    let all = listener()?
        .GetNotificationsAsync(NotificationKinds::Toast)
        .ok()?;
    let all = all.join().ok()?;
    // One that was put away meanwhile is left out.
    let mut all: Vec<_> = (all.into_iter())
        .filter_map(|one| notice(&one).ok())
        .collect();
    all.sort_by_key(|one| std::cmp::Reverse((one.at, one.id)));
    all.truncate(MOST);
    Some(all)
}

fn notice(one: &UserNotification) -> Result<Notice> {
    // Some are from programs that Windows has no entry for.
    let app = one.AppInfo();
    let name = || app.as_ref().ok()?.DisplayInfo().ok()?.DisplayName().ok();
    let from = || app.as_ref().ok()?.AppUserModelId().ok();
    let mut lines = lines(one).unwrap_or_default().into_iter();
    Ok(Notice {
        id: one.Id()?,
        app: name().unwrap_or_default().to_string(),
        from: from().unwrap_or_default().to_string(),
        title: lines.next().unwrap_or_default(),
        text: lines.collect::<Vec<_>>().join("\n"),
        at: one.CreationTime()?.UniversalTime / 10_000 - BEFORE_1970,
    })
}

fn lines(one: &UserNotification) -> Result<Vec<String>> {
    let looks = one.Notification()?.Visual()?.Bindings()?;
    let Some(first) = looks.into_iter().next() else {
        return Ok(Vec::new());
    };
    let texts = first.GetTextElements()?;
    let texts = texts
        .into_iter()
        .filter_map(|text| Some(text.Text().ok()?.to_string()));
    Ok(texts
        .map(|text| shortened(text.trim()))
        .filter(|text| !text.is_empty())
        .collect())
}

fn shortened(text: &str) -> String {
    match text.char_indices().nth(LONGEST) {
        Some((end, _)) => format!("{}…", text[..end].trim_end()),
        None => text.into(),
    }
}

/// Takes one out of Windows' list. One that is gone already is as good.
pub fn dismiss(id: u32) -> bool {
    listener().is_some_and(|listener| {
        listener.RemoveNotification(id).is_ok() || listener.GetNotification(id).is_err()
    })
}

/// How Windows knows the program that one is from.
pub fn from(id: u32) -> Option<String> {
    let app = listener()?.GetNotification(id).ok()?.AppInfo().ok()?;
    Some(app.AppUserModelId().ok()?.to_string()).filter(|known_as| !known_as.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_text_is_cut_between_letters() {
        assert_eq!(shortened("สั้น"), "สั้น");
        let long = "ก".repeat(LONGEST + 1);
        assert_eq!(shortened(&long), format!("{}…", "ก".repeat(LONGEST)));
    }
}
