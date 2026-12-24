//! Icon matching for item grids that show pictures and no names (the Ritual favours window).
//!
//! Every known item picture is shrunk to a thumbnail of 16x16 pixels per grid cell it covers
//! (a body armour is 2x3 cells, so 32x48), and so is every spot of the grid it could sit on; an
//! item is the picture its spot correlates with best. The top-left corner (stack count) and the
//! bottom-right corner (Ritual's tribute mark) are left out, because the game draws over them.
//!
//! The game greys out what the player cannot afford or use: the same picture, darker and without
//! colour. Correlation ignores the darkening, so comparing brightness alone still finds it. Items
//! larger than a cell are always compared that way (their shapes are distinct); single cells use
//! colour, which tells same-shaped omens apart, unless the cell itself is grey.

use crate::Frame;

const N: usize = 16;
/// Background the game draws behind item pictures in this grid (dark navy), for pictures'
/// transparent parts.
const BACKGROUND: [f32; 3] = [12.0, 14.0, 38.0];
/// The frame around an item is skipped: this share of a cell on every side.
const INSET: f64 = 0.10;
/// Spots are compared a few pixels either way (the grid is only placed to the nearest pixel and the
/// game centres each picture itself): these offsets, as a share of the cell.
const NUDGES: [f64; 5] = [-0.057, -0.028, 0.0, 0.028, 0.057];
/// Pictures kept from the quick first pass for the nudged second pass.
const SHORTLIST: usize = 24;
/// A cell this flat (standard deviation of its thumbnail) is empty, unless it is tinted.
const MIN_SPREAD: f32 = 10.0;
/// Cells under an item are navy or dark red; empty ones are neutral.
const MIN_TINT: f32 = 10.0;
/// A larger item is taken at this score; its cells are then not tried for smaller ones.
const LARGE_SCORE: f32 = 0.78;
/// Large items whose first pass scores below this are not worth nudging.
const LARGE_FIRST: f32 = 0.4;
/// Below this average colourfulness, the lit part of a cell is a greyed-out picture.
const GREY_CHROMA: f32 = 13.0;

struct Thumb {
    w: usize,
    h: usize,
    px: Vec<[f32; 3]>,
}

fn used(x: usize, y: usize, w: usize, h: usize) -> bool {
    let count = y < 5 && x < 6;
    let mark = y >= h - 7 && x >= w - 7;
    !(count || mark)
}

fn luma(p: &[f32; 3]) -> f32 {
    0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]
}

impl Thumb {
    fn compared(&self) -> impl Iterator<Item = &[f32; 3]> {
        self.px.iter().enumerate().filter(|(i, _)| used(i % self.w, i / self.w, self.w, self.h)).map(|(_, p)| p)
    }
    fn colour(&self) -> Option<(Vec<f32>, f32)> {
        normalise(self.compared().flatten().copied().collect())
    }
    fn grey(&self) -> Option<(Vec<f32>, f32)> {
        normalise(self.compared().map(luma).collect())
    }
    /// Whether the lit part of the picture has no colour. The navy or red behind it is not lit in
    /// all three channels, so it does not count.
    fn is_grey(&self) -> bool {
        let mut sum = 0f32;
        let mut n = 0f32;
        for p in self.compared() {
            let low = p[0].min(p[1]).min(p[2]);
            if low > 30.0 {
                sum += p[0].max(p[1]).max(p[2]) - low;
                n += 1.0;
            }
        }
        n >= 6.0 && sum / n < GREY_CHROMA
    }
}

/// Zero-mean, unit-length values and their standard deviation, or None for a flat picture.
fn normalise(mut vals: Vec<f32>) -> Option<(Vec<f32>, f32)> {
    let n = vals.len() as f32;
    let mean = vals.iter().sum::<f32>() / n;
    let var = vals.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / n;
    let spread = var.sqrt();
    if spread < 1e-3 {
        return None;
    }
    let norm = (var * n).sqrt();
    vals.iter_mut().for_each(|v| *v = (*v - mean) / norm);
    Some((vals, spread))
}

/// Correlation of two normalised pictures, summed in lanes so the compiler can vectorise it.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut lanes = [0f32; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f32 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            lanes[i] += x[i] * y[i];
        }
    }
    lanes.iter().sum::<f32>() + rest
}

/// Box-averaged thumbnail of `cols` x `rows` cells: the rectangle x0, y0, w, h of a picture, given
/// by a pixel reader.
fn thumbnail(area: [f64; 4], cols: u32, rows: u32, px: impl Fn(i64, i64) -> [f32; 3]) -> Thumb {
    let [x0, y0, w, h] = area;
    let (tw, th) = (N * cols as usize, N * rows as usize);
    let mut out = Vec::with_capacity(tw * th);
    for ty in 0..th {
        let sy0 = (y0 + h * ty as f64 / th as f64).floor() as i64;
        let sy1 = ((y0 + h * (ty + 1) as f64 / th as f64).ceil() as i64).max(sy0 + 1);
        for tx in 0..tw {
            let sx0 = (x0 + w * tx as f64 / tw as f64).floor() as i64;
            let sx1 = ((x0 + w * (tx + 1) as f64 / tw as f64).ceil() as i64).max(sx0 + 1);
            let mut sum = [0f32; 3];
            for sy in sy0..sy1 {
                for sx in sx0..sx1 {
                    let p = px(sx, sy);
                    for c in 0..3 {
                        sum[c] += p[c];
                    }
                }
            }
            let n = ((sy1 - sy0) * (sx1 - sx0)) as f32;
            out.push(sum.map(|v| v / n));
        }
    }
    Thumb { w: tw, h: th, px: out }
}

pub struct Icon {
    pub key: String,
    /// Grid cells the item covers.
    pub w: u32,
    pub h: u32,
    /// Only for single cells: larger items are compared by brightness.
    colour: Vec<f32>,
    grey: Vec<f32>,
}

/// Loads an item picture (webp or png) as a thumbnail over the grid background. The game draws it
/// at its own proportions, centred on the cells the item covers.
pub fn load_icon(key: &str, path: &str, w: u32, h: u32) -> Result<Icon, String> {
    let img = image::open(path).map_err(|e| e.to_string())?.to_rgba8();
    let (iw, ih) = img.dimensions();
    let cell = (iw as f64 / w as f64).max(ih as f64 / h as f64);
    let (left, top) = ((w as f64 * cell - iw as f64) / 2.0, (h as f64 * cell - ih as f64) / 2.0);
    let edge = INSET * cell;
    let area = [edge - left, edge - top, w as f64 * cell - 2.0 * edge, h as f64 * cell - 2.0 * edge];
    let thumb = thumbnail(area, w, h, |x, y| {
        if x < 0 || y < 0 || x >= iw as i64 || y >= ih as i64 {
            return BACKGROUND;
        }
        let p = img.get_pixel(x as u32, y as u32).0;
        let a = p[3] as f32 / 255.0;
        [0, 1, 2].map(|c| p[c] as f32 * a + BACKGROUND[c] * (1.0 - a))
    });
    let (grey, _) = thumb.grey().ok_or("blank picture")?;
    let colour = if w * h == 1 { thumb.colour().ok_or("blank picture")?.0 } else { Vec::new() };
    Ok(Icon { key: key.to_string(), w, h, colour, grey })
}

/// Loads many pictures at once, on a few threads; failed ones are left out.
pub fn load_icons(items: &[(String, String, u32, u32)]) -> Vec<Icon> {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2).clamp(1, 4);
    let size = items.len().div_ceil(threads).max(1);
    std::thread::scope(|scope| {
        let jobs: Vec<_> = items
            .chunks(size)
            .map(|part| {
                scope.spawn(move || {
                    let load = |(k, p, w, h): &(String, String, u32, u32)| load_icon(k, p, *w, *h).ok();
                    part.iter().filter_map(load).collect::<Vec<_>>()
                })
            })
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    })
}

/// Reads a picture file into a frame (for tests with saved screenshots).
pub fn load_frame(path: &str) -> Result<Frame, String> {
    let img = image::open(path).map_err(|e| e.to_string())?.to_rgba8();
    let (width, height) = img.dimensions();
    let mut pixels = Vec::with_capacity((width * height * 4) as usize);
    for p in img.pixels() {
        pixels.extend_from_slice(&[p.0[2], p.0[1], p.0[0], 255]);
    }
    Ok(Frame { width, height, pixels })
}

fn rgb(frame: &Frame, x: u32, y: u32) -> [f32; 3] {
    let x = x.min(frame.width - 1);
    let y = y.min(frame.height - 1);
    let i = ((y * frame.width + x) * 4) as usize;
    [frame.pixels[i + 2] as f32, frame.pixels[i + 1] as f32, frame.pixels[i] as f32]
}

fn brightness(frame: &Frame, x: u32, y: u32) -> f32 {
    let p = rgb(frame, x, y);
    (p[0] + p[1] + p[2]) / 3.0
}

pub struct Grid {
    /// Top-left corner of the first cell, in frame pixels.
    pub x: f64,
    pub y: f64,
    pub cell: f64,
    pub cols: u32,
    pub rows: u32,
}

/// The grid's thin lines are brighter than the cells: nudges a guessed grid (within `reach`
/// pixels, and 1.5% in cell size) onto them.
pub fn refine(frame: &Frame, guess: &Grid, reach: i32) -> Grid {
    let line_score = |pos: f64, vertical: bool, from: f64, to: f64| -> f32 {
        // Average brightness along a grid line, the brighter of two neighbouring pixel rows.
        let mut best = 0f32;
        for off in [0.0, 1.0] {
            let p = (pos + off).round();
            if p < 0.0 {
                continue;
            }
            let mut sum = 0f32;
            let mut n = 0f32;
            let mut t = from.max(0.0);
            while t < to {
                let (x, y) = if vertical { (p as u32, t as u32) } else { (t as u32, p as u32) };
                if x < frame.width && y < frame.height {
                    sum += brightness(frame, x, y);
                    n += 1.0;
                }
                t += 2.0;
            }
            if n > 0.0 {
                best = best.max(sum / n);
            }
        }
        best
    };
    let mut best = (f32::MIN, guess.x, guess.y, guess.cell);
    for scale in [0.985, 0.9925, 1.0, 1.0075, 1.015] {
        let cell = guess.cell * scale;
        let w = cell * guess.cols as f64;
        let h = cell * guess.rows as f64;
        let mut bx = (f32::MIN, guess.x);
        for dx in -reach..=reach {
            let x = guess.x + dx as f64;
            let s: f32 = (0..=guess.cols).map(|k| line_score(x + k as f64 * cell, true, guess.y, guess.y + h)).sum();
            if s > bx.0 {
                bx = (s, x);
            }
        }
        let mut by = (f32::MIN, guess.y);
        for dy in -reach..=reach {
            let y = guess.y + dy as f64;
            let s: f32 = (0..=guess.rows).map(|k| line_score(y + k as f64 * cell, false, bx.1, bx.1 + w)).sum();
            if s > by.0 {
                by = (s, y);
            }
        }
        let total = bx.0 / (guess.cols + 1) as f32 + by.0 / (guess.rows + 1) as f32;
        if total > best.0 {
            best = (total, bx.1, by.1, cell);
        }
    }
    Grid { x: best.1, y: best.2, cell: best.3, cols: guess.cols, rows: guess.rows }
}

/// How tall the window's head (title and tribute bar) above the grid is, in cells.
pub const HEAD: f64 = 2.3;

fn mean(frame: &Frame, x0: f64, y0: f64, x1: f64, y1: f64, step: usize) -> f32 {
    let mut sum = 0f32;
    let mut n = 0f32;
    for y in (y0.round().max(0.0) as u32..(y1.round().max(0.0) as u32).min(frame.height)).step_by(step) {
        for x in (x0.round().max(0.0) as u32..(x1.round().max(0.0) as u32).min(frame.width)).step_by(step) {
            sum += brightness(frame, x, y);
            n += 1.0;
        }
    }
    if n > 0.0 { sum / n } else { 0.0 }
}

/// Share of the grid's line pieces (one side of one cell each) that can be seen: brighter than what
/// lies 5 pixels to both sides. About 0.85 for an open window, 0.6 with an item's description over
/// it, and at most 0.3 when the window is gone.
pub fn visible_lines(frame: &Frame, grid: &Grid) -> f64 {
    let (cols, rows, cell) = (grid.cols, grid.rows, grid.cell);
    let piece = |pos: f64, from: f64, vertical: bool| -> bool {
        let (a, b) = (from + cell * 0.2, from + cell * 0.8);
        let at = |off: f64| {
            let p = (pos + off).round();
            if vertical { mean(frame, p, a, p + 1.0, b, 1) } else { mean(frame, a, p, b, p + 1.0, 1) }
        };
        at(-1.0).max(at(0.0)).max(at(1.0)) - at(-5.0).max(at(5.0)) > 4.0
    };
    let mut seen = 0;
    for k in 0..=cols {
        seen += (0..rows).filter(|&r| piece(grid.x + k as f64 * cell, grid.y + r as f64 * cell, true)).count();
    }
    for k in 0..=rows {
        seen += (0..cols).filter(|&c| piece(grid.y + k as f64 * cell, grid.x + c as f64 * cell, false)).count();
    }
    seen as f64 / ((cols + 1) * rows + (rows + 1) * cols) as f64
}

/// Brightness levels (one hex digit each) of w x h patches of an area.
fn levels(frame: &Frame, area: [f64; 4], w: u32, h: u32) -> String {
    let [x, y, aw, ah] = area;
    let (pw, ph) = (aw / w as f64, ah / h as f64);
    let patch = |i: u32| {
        let (px, py) = (x + (i % w) as f64 * pw, y + (i / w) as f64 * ph);
        let level = mean(frame, px, py, px + pw, py + ph, 2) as u32 / 16;
        char::from_digit(level.min(15), 16).unwrap_or('f')
    };
    (0..w * h).map(patch).collect()
}

/// What the cells look like, 4 x 4 patches each: tells whether matching them again is worth it.
pub fn cells_print(frame: &Frame, grid: &Grid) -> String {
    let area = [grid.x, grid.y, grid.cell * grid.cols as f64, grid.cell * grid.rows as f64];
    levels(frame, area, grid.cols * 4, grid.rows * 4)
}

/// Whether two prints show the same cells. Strict: one patch may waver, a changed item may not hide.
pub fn same_cells(a: &str, b: &str) -> bool {
    let off = |(x, y): (char, char)| (x.to_digit(16).unwrap_or(0) as i32 - y.to_digit(16).unwrap_or(0) as i32).abs() > 1;
    a.len() == b.len() && a.chars().zip(b.chars()).filter(|&p| off(p)).count() <= 1
}

/// What the window's head looks like.
pub fn head_print(frame: &Frame, grid: &Grid) -> String {
    let area = [grid.x, grid.y - HEAD * grid.cell, grid.cell * grid.cols as f64, (HEAD - 0.1) * grid.cell];
    levels(frame, area, 48, 9)
}

/// Whether two head prints show the same thing, whatever their overall brightness.
pub fn same_head(a: &str, b: &str) -> bool {
    let feature = |s: &str| normalise(s.chars().map(|c| c.to_digit(16).unwrap_or(0) as f32).collect());
    match (feature(a), feature(b)) {
        (Some((a, _)), Some((b, _))) if a.len() == b.len() => dot(&a, &b) > 0.85,
        _ => false,
    }
}

pub struct CellMatch {
    pub col: u32,
    pub row: u32,
    /// Cells the item covers.
    pub w: u32,
    pub h: u32,
    pub key: String,
    pub score: f32,
    /// Best score of any other picture: a small gap means the spot could be either.
    pub second: f32,
    /// Greyed out in the game, so matched without colour.
    pub grey: bool,
}

/// Best picture for every spot of the grid that is not empty, when it scores at least `min`.
/// Large items first: their cells are then settled, and parts of them cannot pass for small ones.
pub fn match_cells(frame: &Frame, grid: &Grid, icons: &[Icon], min: f32) -> Vec<CellMatch> {
    let view = |col: u32, row: u32, w: u32, h: u32, dx: f64, dy: f64| -> Thumb {
        let x = grid.x + (col as f64 + INSET + dx) * grid.cell;
        let y = grid.y + (row as f64 + INSET + dy) * grid.cell;
        let area = [x, y, (w as f64 - 2.0 * INSET) * grid.cell, (h as f64 - 2.0 * INSET) * grid.cell];
        thumbnail(area, w, h, |px, py| rgb(frame, px.max(0) as u32, py.max(0) as u32))
    };
    let at = |col: u32, row: u32| (row * grid.cols + col) as usize;
    // Cells with something in them, and not yet part of an item found.
    let mut open = vec![false; (grid.cols * grid.rows) as usize];
    for row in 0..grid.rows {
        for col in 0..grid.cols {
            let t = view(col, row, 1, 1, 0.0, 0.0);
            let median = [0, 1, 2].map(|c| {
                let mut v: Vec<f32> = t.px.iter().map(|p| p[c]).collect();
                v.sort_by(f32::total_cmp);
                v[v.len() / 2]
            });
            let tint = median.iter().copied().fold(f32::MIN, f32::max) - median.iter().copied().fold(f32::MAX, f32::min);
            open[at(col, row)] = tint > MIN_TINT || t.colour().is_some_and(|(_, spread)| spread >= MIN_SPREAD);
        }
    }

    let mut sizes: Vec<(u32, u32)> = icons.iter().map(|i| (i.w, i.h)).collect();
    sizes.sort_by_key(|&(w, h)| (std::cmp::Reverse(w * h), w));
    sizes.dedup();
    let mut out = Vec::new();
    for (w, h) in sizes {
        if w > grid.cols || h > grid.rows {
            continue;
        }
        let group: Vec<&Icon> = icons.iter().filter(|i| (i.w, i.h) == (w, h)).collect();
        let single = w * h == 1;
        let mut found: Vec<CellMatch> = Vec::new();
        for row in 0..=grid.rows - h {
            for col in 0..=grid.cols - w {
                if !(row..row + h).all(|r| (col..col + w).all(|c| open[at(c, r)])) {
                    continue;
                }
                let first = view(col, row, w, h, 0.0, 0.0);
                let grey = first.is_grey();
                let by_grey = grey || !single;
                let feature = |t: &Thumb| if by_grey { t.grey() } else { t.colour() };
                let of = |icon: &'_ Icon, f: &[f32]| dot(f, if by_grey { &icon.grey } else { &icon.colour });
                let Some((f, _)) = feature(&first) else { continue };
                // Quick pass over every picture, then the best few again with the spot nudged about.
                let mut scores: Vec<(f32, usize)> = group.iter().enumerate().map(|(i, icon)| (of(icon, &f), i)).collect();
                scores.sort_by(|a, b| b.0.total_cmp(&a.0));
                scores.truncate(SHORTLIST);
                if !single && scores[0].0 < LARGE_FIRST {
                    continue;
                }
                for dy in NUDGES {
                    for dx in NUDGES {
                        if dx == 0.0 && dy == 0.0 {
                            continue;
                        }
                        let Some((f, _)) = feature(&view(col, row, w, h, dx, dy)) else { continue };
                        for s in scores.iter_mut() {
                            s.0 = s.0.max(of(group[s.1], &f));
                        }
                    }
                }
                scores.sort_by(|a, b| b.0.total_cmp(&a.0));
                let second = scores.get(1).map_or(0.0, |s| s.0.max(0.0));
                let (score, i) = scores[0];
                if score >= min && (single || score >= LARGE_SCORE) {
                    found.push(CellMatch { col, row, w, h, key: group[i].key.clone(), score, second, grey });
                }
            }
        }
        found.sort_by(|a, b| b.score.total_cmp(&a.score));
        for m in found {
            let mut cells = (m.row..m.row + h).flat_map(|r| (m.col..m.col + w).map(move |c| (c, r)));
            if cells.clone().all(|(c, r)| open[at(c, r)]) {
                cells.by_ref().for_each(|(c, r)| open[at(c, r)] = false);
                out.push(m);
            }
        }
    }
    out
}
