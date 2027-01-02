//! Where in a window the video is. Windows only knows windows, and no browser says where on its page a video lies; but
//! it is what moves. The window is looked at in cells, a few times a second.

use std::collections::VecDeque;

/// How many cells lie beside each other. A video that is a third of a screen wide still has fifty.
pub const ACROSS: usize = 160;
/// By how much a cell has to differ, of 255, to have moved. What a video makes of a still wall differs by less.
const MOVED: u8 = 8;
/// How many looks say what moves now.
const LATELY: usize = 10;
/// For how many looks nothing may have moved around a smaller place, before that is taken for the whole video.
const LONG: u32 = 100;
/// So much of the window a video covers at least, and so much when only its moving shows it: a face in it moves too.
const LEAST: f32 = 0.06;
const LEAST_MOVING: f32 = 0.1;
/// What changes so much of the window at once is mostly another page, and not the video.
const PAGE: f32 = 0.7;

/// In cells or in pixels, from the top left corner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: usize,
    pub y: usize,
    pub w: usize,
    pub h: usize,
}

impl Area {
    fn from_edges([left, top, right, bottom]: [usize; 4]) -> Self {
        Self {
            x: left,
            y: top,
            w: right - left,
            h: bottom - top,
        }
    }

    fn edges(&self) -> [usize; 4] {
        [self.x, self.y, self.x + self.w, self.y + self.h]
    }

    pub fn size(&self) -> usize {
        self.w * self.h
    }

    /// As wide for its height as nearly every video on a page, give or take a cell.
    fn is_shaped_like_a_video(&self) -> bool {
        let wide = self.w as f32 / self.h as f32;
        (1.65..1.92).contains(&wide)
    }

    fn has(&self, x: usize, y: usize) -> bool {
        (self.x..self.x + self.w).contains(&x) && (self.y..self.y + self.h).contains(&y)
    }

    fn with(&self, other: &Self) -> Self {
        let ([a, b, c, d], [e, f, g, h]) = (self.edges(), other.edges());
        Self::from_edges([a.min(e), b.min(f), c.max(g), d.max(h)])
    }

    /// How much of both is the same.
    fn shared(&self, other: &Self) -> usize {
        let ([a, b, c, d], [e, f, g, h]) = (self.edges(), other.edges());
        c.min(g).saturating_sub(a.max(e)) * d.min(h).saturating_sub(b.max(f))
    }

    fn is_near(&self, other: &Self, by: usize) -> bool {
        let pairs = self.edges().into_iter().zip(other.edges());
        pairs.into_iter().all(|(one, two)| one.abs_diff(two) <= by)
    }

    /// Whether the other one lies in it, give or take a cell.
    fn holds(&self, other: &Self) -> bool {
        let ([a, b, c, d], [e, f, g, h]) = (self.edges(), other.edges());
        e + 1 >= a && f + 1 >= b && g <= c + 1 && h <= d + 1
    }
}

impl Area {
    /// Whether the edges that were seen in `place` lie in its outermost two cells. When only a part of the video changed,
    /// as the buttons do that fade away over it, they do not, and are not those of the video.
    pub fn reach_the_ends(&self, place: &Self, cell: (usize, usize)) -> bool {
        self.x.max(place.w - self.x - self.w) <= 2 * cell.0
            && self.y.max(place.h - self.y - self.h) <= 2 * cell.1
    }
}

/// Watches one window.
pub struct Finder {
    across: usize,
    down: usize,
    before: Vec<u8>,
    lately: VecDeque<Vec<bool>>,
    /// The look at which each cell last moved.
    last: Vec<u32>,
    looks: u32,
    /// A place that changed all at once, as a video does when the scene changes.
    scene: Option<Area>,
    /// The last one that was as large as a page.
    page: Option<Area>,
    /// What moved on, and for how many looks it has done so.
    going: Option<(Area, u32)>,
    found: Option<Area>,
}

impl Finder {
    pub fn new(across: usize, down: usize) -> Self {
        Self {
            across,
            down,
            before: Vec::new(),
            lately: VecDeque::new(),
            last: vec![0; across * down],
            looks: 0,
            scene: None,
            page: None,
            going: None,
            found: None,
        }
    }

    /// The cells of the video, if it was found by now. `cells` has four bytes for each.
    pub fn look(&mut self, cells: &[u8]) -> Option<Area> {
        let before = std::mem::replace(&mut self.before, cells.to_vec());
        if before.len() != cells.len() {
            return self.found;
        }
        let moved = moved(&before, cells);
        // While it is paused there is nothing to learn.
        if !moved.contains(&true) {
            return self.found;
        }
        self.looks += 1;
        for (last, _) in (self.last.iter_mut().zip(&moved)).filter(|(_, moved)| **moved) {
            *last = self.looks;
        }
        let scene = self.largest(&moved, 0.85, LEAST);
        self.lately.push_back(moved);
        if self.lately.len() > LATELY {
            self.lately.pop_front();
        }
        if let Some(scene) = scene {
            self.change_of_scene(scene);
        }
        self.go_on();
        self.found
    }

    /// The largest place where cells lie together, if they fill it so far.
    fn largest(&self, cells: &[bool], fill: f32, least: f32) -> Option<Area> {
        let (area, count) = largest(cells, self.across, self.down)?;
        let wide = area.size() as f32 >= least * (self.across * self.down) as f32;
        (wide && area.w >= 8 && area.h >= 6 && count as f32 >= fill * area.size() as f32)
            .then_some(area)
    }

    fn change_of_scene(&mut self, scene: Area) {
        let twice = self
            .scene
            .replace(scene)
            .is_some_and(|before| before.is_near(&scene, 1));
        // A video that fills the window does it again. Until then all of the window is shown anyway.
        let another_page = self.is_a_page(&scene)
            && !(self.page.replace(scene)).is_some_and(|before| before.is_near(&scene, 1));
        self.found = match self.found {
            found if another_page => found,
            None => Some(scene),
            Some(found) if found.is_near(&scene, 1) => Some(found),
            // Another page again, around what was the video.
            Some(found) if self.is_a_page(&scene) && found.is_shaped_like_a_video() => Some(found),
            // Rather too much of the page than a part of the video.
            Some(found) if scene.holds(&found) => Some(scene),
            Some(found) if !twice => Some(found),
            // A part of the picture may change by itself, and so may something beside it.
            Some(found) if self.is_still_around(&scene, &found) => Some(scene),
            Some(found) => Some(found),
        };
    }

    fn is_a_page(&self, area: &Area) -> bool {
        area.size() as f32 >= PAGE * (self.across * self.down) as f32
    }

    /// Whether nothing else has moved in `found` for long.
    fn is_still_around(&self, scene: &Area, found: &Area) -> bool {
        let since = self.looks.saturating_sub(LONG);
        let (mut all, mut moving) = (0, 0);
        for y in found.y..found.y + found.h {
            for x in (found.x..found.x + found.w).filter(|x| !scene.has(*x, y)) {
                all += 1;
                moving += usize::from(self.last[y * self.across + x] > since);
            }
        }
        self.looks > LONG && moving * 20 <= all
    }

    /// Without a change of scene, what moves again and again shows where the video is.
    fn go_on(&mut self) {
        let mut counts = vec![0u8; self.last.len()];
        for moved in &self.lately {
            for (count, moved) in counts.iter_mut().zip(moved) {
                *count += u8::from(*moved);
            }
        }
        let often: Vec<bool> = counts.iter().map(|count| *count >= 4).collect();
        let Some(area) = self.largest(&often, 0.5, LEAST_MOVING) else {
            self.going = None;
            return;
        };
        if let Some(found) = self.found.filter(|found| found.holds(&area)) {
            self.going = None;
            // A page was taken for the video.
            if self.is_a_page(&found)
                && area.is_shaped_like_a_video()
                && self.is_still_around(&area, &found)
            {
                self.found = Some(area);
            }
            return;
        }
        let looks = match self.going {
            Some((before, looks)) if before.is_near(&area, 4) => looks + 1,
            _ => 1,
        };
        self.going = Some((area, looks));
        match self.found {
            None if looks >= 3 => self.found = Some(area),
            // A page that is scrolled moves as well, but not for so long.
            Some(found) if looks >= LATELY as u32 => {
                let same = found.shared(&area) * 10 >= found.size() * 6;
                self.found = Some(if same { found.with(&area) } else { area });
                self.going = None;
            }
            _ => {}
        }
    }
}

fn moved(before: &[u8], now: &[u8]) -> Vec<bool> {
    let (before, now) = (before.as_chunks::<4>().0, now.as_chunks::<4>().0);
    let cells = before.iter().zip(now);
    cells
        .map(|(before, now)| (0..3).any(|one| before[one].abs_diff(now[one]) > MOVED))
        .collect()
}

/// The largest place where cells lie beside each other, or with one between them, and how many there are in it.
fn largest(cells: &[bool], across: usize, down: usize) -> Option<(Area, usize)> {
    let mut seen = vec![false; cells.len()];
    let mut best: Option<(Area, usize)> = None;
    let mut next = Vec::new();
    for start in 0..cells.len() {
        if !cells[start] || seen[start] {
            continue;
        }
        seen[start] = true;
        next.push(start);
        let mut edges = [across, down, 0, 0];
        let mut count = 0;
        while let Some(at) = next.pop() {
            let (x, y) = (at % across, at / across);
            count += 1;
            edges = [
                edges[0].min(x),
                edges[1].min(y),
                edges[2].max(x + 1),
                edges[3].max(y + 1),
            ];
            for near_y in y.saturating_sub(2)..(y + 3).min(down) {
                for near_x in x.saturating_sub(2)..(x + 3).min(across) {
                    let near = near_y * across + near_x;
                    if cells[near] && !seen[near] {
                        seen[near] = true;
                        next.push(near);
                    }
                }
            }
        }
        if best.is_none_or(|(_, most)| count > most) {
            best = Some((Area::from_edges(edges), count));
        }
    }
    best
}

/// A cell is several pixels wide, and the edge of the video lies somewhere in it. Two pictures of the place and a little
/// around it, `w` pixels wide, say where; none while too little moves.
pub fn edges(before: &[u8], now: &[u8], w: usize) -> Option<Area> {
    if w == 0 || before.len() != now.len() {
        return None;
    }
    let moved = moved(before, now);
    let h = moved.len() / w;
    let mut columns = vec![0usize; w];
    let mut rows = vec![0usize; h];
    for (at, _) in moved.iter().enumerate().filter(|(_, moved)| **moved) {
        columns[at % w] += 1;
        rows[at / w] += 1;
    }
    let (left, right) = ends(&columns, h)?;
    let (top, bottom) = ends(&rows, w)?;
    Some(Area::from_edges([left, top, right, bottom]))
}

/// The first and the last line in which about as much moves as in those between them.
fn ends(lines: &[usize], length: usize) -> Option<(usize, usize)> {
    let mut sorted = lines.to_vec();
    sorted.sort_unstable();
    let usual = *sorted.get(sorted.len() / 2)?;
    if usual * 4 < length {
        return None;
    }
    let first = lines.iter().position(|line| line * 2 >= usual)?;
    let last = lines.iter().rposition(|line| line * 2 >= usual)?;
    Some((first, last + 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOWN: usize = 90;
    const VIDEO: Area = Area {
        x: 20,
        y: 15,
        w: 96,
        h: 54,
    };

    /// A page, with what `paint` says at the cells of `area`.
    fn page(cells: &mut [u8], area: Area, paint: impl Fn(usize, usize) -> u8) {
        for y in area.y..area.y + area.h {
            for x in area.x..area.x + area.w {
                cells[(y * ACROSS + x) * 4..][..3].fill(paint(x, y));
            }
        }
    }

    fn blank() -> Vec<u8> {
        vec![240; ACROSS * DOWN * 4]
    }

    #[test]
    fn a_change_of_scene_shows_the_video_at_once() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let mut cells = blank();
        assert_eq!(finder.look(&cells), None);
        page(&mut cells, VIDEO, |x, y| (x + y) as u8);
        assert_eq!(finder.look(&cells), Some(VIDEO));
        // Something small beside it goes on moving.
        for step in 0..60u8 {
            let advert = Area {
                x: 130,
                y: 10,
                w: 20,
                h: 20,
            };
            page(&mut cells, advert, |_, _| step.wrapping_mul(40));
            assert_eq!(finder.look(&cells), Some(VIDEO), "{step}");
        }
    }

    #[test]
    fn what_moves_on_is_found_and_grows_to_all_of_it() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let mut cells = blank();
        let part = Area { w: 60, ..VIDEO };
        let mut found = None;
        for step in 0..8usize {
            page(&mut cells, part, |x, y| {
                ((x * 7 + y * 3 + step * 30) % 200) as u8
            });
            found = finder.look(&cells);
        }
        assert_eq!(found, Some(part));
        for step in 0..30usize {
            page(&mut cells, VIDEO, |x, y| {
                ((x * 7 + y * 3 + step * 30) % 200) as u8
            });
            found = finder.look(&cells);
        }
        assert_eq!(found, Some(VIDEO));
        // Paused, it stays where it was.
        for _ in 0..300 {
            assert_eq!(finder.look(&cells), Some(VIDEO));
        }
    }

    #[test]
    fn a_video_that_was_moved_is_followed_and_a_short_scroll_is_not() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let whole = Area {
            x: 0,
            y: 10,
            w: ACROSS,
            h: 78,
        };
        let mut cells = blank();
        let play = |cells: &mut Vec<u8>, at: Area, step: usize| {
            page(cells, at, |x, y| ((x * 7 + y * 3 + step * 30) % 200) as u8);
        };
        for step in 0..20 {
            play(&mut cells, VIDEO, step);
            finder.look(&cells);
        }
        // Lines of text that pass by.
        for step in 0..5 {
            page(&mut cells, whole, |_, y| {
                if (y + step) % 4 == 0 { 40 } else { 240 }
            });
            play(&mut cells, VIDEO, step);
            finder.look(&cells);
        }
        for step in 0..20 {
            play(&mut cells, VIDEO, step);
            assert_eq!(finder.look(&cells), Some(VIDEO));
        }
        let moved = Area {
            y: 34,
            x: 60,
            ..VIDEO
        };
        let mut cells = blank();
        let mut found = None;
        for step in 0..30 {
            play(&mut cells, moved, step);
            found = finder.look(&cells);
        }
        assert_eq!(found, Some(moved));
    }

    const WHOLE: Area = Area {
        x: 0,
        y: 8,
        w: ACROSS,
        h: DOWN - 8,
    };

    /// As on a real page: the video is dark at its sides, and never changes all at once.
    fn play_dark(cells: &mut [u8], step: usize) {
        page(cells, VIDEO, |x, y| {
            let lit = (x * 7 + y * 5) % 10 < 7;
            if lit {
                ((x * 7 + y * 3 + step * 30) % 200) as u8
            } else {
                0
            }
        });
    }

    #[test]
    fn a_page_that_opens_is_not_taken_for_the_video_on_it() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let mut cells = blank();
        finder.look(&cells);
        page(&mut cells, WHOLE, |x, y| ((x + y) % 90) as u8);
        assert_eq!(finder.look(&cells), None);
        let mut found = None;
        for step in 0..12 {
            play_dark(&mut cells, step);
            found = finder.look(&cells);
        }
        assert_eq!(found, Some(VIDEO));
        // Nor is the next one.
        page(&mut cells, WHOLE, |x, y| ((x * y) % 90) as u8);
        assert_eq!(finder.look(&cells), Some(VIDEO));
    }

    #[test]
    fn a_page_that_was_taken_for_the_video_is_given_up() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let mut cells = blank();
        finder.look(&cells);
        for step in 0..2 {
            page(&mut cells, WHOLE, |x, y| ((x + y + step * 40) % 90) as u8);
            finder.look(&cells);
        }
        assert_eq!(finder.found, Some(WHOLE));
        for step in 0..120 {
            play_dark(&mut cells, step);
            finder.look(&cells);
        }
        assert_eq!(finder.found, Some(VIDEO));
    }

    #[test]
    fn a_video_that_fills_the_window_is_shown_whole() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let all = Area {
            x: 0,
            y: 0,
            w: ACROSS,
            h: DOWN,
        };
        let face = Area {
            x: 60,
            y: 20,
            w: 50,
            h: 50,
        };
        let mut cells = blank();
        for step in 0..400usize {
            if step % 30 == 0 {
                page(&mut cells, all, |x, y| ((x + y + step) % 200) as u8);
            }
            page(&mut cells, face, |_, _| (step * 50 % 230) as u8);
            let found = finder.look(&cells);
            assert!(step < 60 || found == Some(all), "{step} {found:?}");
        }
    }

    #[test]
    fn a_part_of_the_picture_is_not_taken_for_the_video() {
        let mut finder = Finder::new(ACROSS, DOWN);
        let mut cells = blank();
        let face = Area {
            x: 80,
            y: 40,
            w: 36,
            h: 29,
        };
        for step in 0..400usize {
            if step % 40 == 0 {
                page(&mut cells, VIDEO, |x, y| ((x + y + step) % 200) as u8);
            }
            page(&mut cells, face, |_, _| (step * 50 % 230) as u8);
            let found = finder.look(&cells);
            assert!(step < 40 || found == Some(VIDEO), "{step} {found:?}");
        }
    }

    #[test]
    fn the_edges_are_found_to_the_pixel() {
        let (w, h) = (200, 120);
        let before = vec![255u8; w * h * 4];
        let mut now = before.clone();
        for y in 7..111 {
            for x in 5..191 {
                // A third of the picture stays as it is.
                if (x * y) % 3 != 0 {
                    now[(y * w + x) * 4] = 0;
                }
            }
        }
        let area = Area {
            x: 5,
            y: 7,
            w: 186,
            h: 104,
        };
        assert_eq!(edges(&before, &now, w), Some(area));
        assert_eq!(edges(&before, &before, w), None);
        assert_eq!(edges(&[], &[], w), None);

        let place = Area {
            x: 0,
            y: 0,
            w: 282,
            h: 158,
        };
        let only = |h| Area { h, ..place }.reach_the_ends(&place, (2, 2));
        assert!(only(158) && only(155));
        assert!(!only(145), "buttons faded away over the upper part");
    }
}
