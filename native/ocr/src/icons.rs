//! Icon matching for item grids that show pictures and no names (the Ritual favours window).
//!
//! Every grid cell and every known item picture is shrunk to a 16x16 colour thumbnail; a cell is
//! the item whose thumbnail it correlates with best. The top-left corner (stack count) and the
//! bottom-right corner (Ritual's tribute mark) are left out of the comparison, because the game
//! draws over the picture there.

use crate::Frame;

const N: usize = 16;
const LEN: usize = N * N * 3;
/// Background the game draws behind item pictures in this grid (dark navy), for pictures'
/// transparent parts.
const BACKGROUND: [f32; 3] = [12.0, 14.0, 38.0];
/// Each cell's frame is skipped: this share of the cell on every side.
const INSET: f64 = 0.10;
/// Item pictures have empty margins; this share of each side is cropped off before comparing.
const PICTURE_CROP: f64 = 0.10;
/// Cells are compared a few pixels either way (the grid is only placed to the nearest pixel and the
/// game centres each picture itself): these offsets, as a share of the cell.
const NUDGES: [f64; 5] = [-0.057, -0.028, 0.0, 0.028, 0.057];
/// Pictures kept from the quick first pass for the nudged second pass.
const SHORTLIST: usize = 24;
/// A cell this flat (standard deviation of its thumbnail) is empty.
const MIN_SPREAD: f32 = 10.0;

fn used(x: usize, y: usize) -> bool {
    let count = y < 5 && x < 6;
    let mark = y >= 9 && x >= 9;
    !(count || mark)
}

/// Zero-mean, unit-length thumbnail over the compared pixels, or None for a flat picture.
fn normalise(thumb: &[f32; LEN]) -> Option<(Vec<f32>, f32)> {
    let mut vals = Vec::with_capacity(LEN);
    for y in 0..N {
        for x in 0..N {
            if used(x, y) {
                let i = (y * N + x) * 3;
                vals.extend_from_slice(&thumb[i..i + 3]);
            }
        }
    }
    let n = vals.len() as f32;
    let mean = vals.iter().sum::<f32>() / n;
    let var = vals.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / n;
    let spread = var.sqrt();
    if spread < 1e-3 {
        return None;
    }
    let norm = (var * n).sqrt();
    Some((vals.iter().map(|v| (v - mean) / norm).collect(), spread))
}

/// Box-averaged thumbnail of a rectangle of an RGB(A) picture, given by a pixel reader.
fn thumbnail(x0: f64, y0: f64, w: f64, h: f64, px: impl Fn(u32, u32) -> [f32; 3]) -> [f32; LEN] {
    let mut out = [0f32; LEN];
    for ty in 0..N {
        let sy0 = (y0 + h * ty as f64 / N as f64).floor() as u32;
        let sy1 = ((y0 + h * (ty + 1) as f64 / N as f64).ceil() as u32).max(sy0 + 1);
        for tx in 0..N {
            let sx0 = (x0 + w * tx as f64 / N as f64).floor() as u32;
            let sx1 = ((x0 + w * (tx + 1) as f64 / N as f64).ceil() as u32).max(sx0 + 1);
            let mut sum = [0f32; 3];
            let mut n = 0f32;
            for sy in sy0..sy1 {
                for sx in sx0..sx1 {
                    let p = px(sx, sy);
                    sum[0] += p[0];
                    sum[1] += p[1];
                    sum[2] += p[2];
                    n += 1.0;
                }
            }
            let i = (ty * N + tx) * 3;
            out[i] = sum[0] / n;
            out[i + 1] = sum[1] / n;
            out[i + 2] = sum[2] / n;
        }
    }
    out
}

pub struct Icon {
    pub key: String,
    feature: Vec<f32>,
}

/// Loads an item picture (webp or png) as a thumbnail over the grid background.
pub fn load_icon(key: &str, path: &str) -> Result<Icon, String> {
    let img = image::open(path).map_err(|e| e.to_string())?.to_rgba8();
    let (w, h) = img.dimensions();
    let (cw, ch) = (w as f64 * PICTURE_CROP, h as f64 * PICTURE_CROP);
    let thumb = thumbnail(cw, ch, w as f64 - 2.0 * cw, h as f64 - 2.0 * ch, |x, y| {
        let p = img.get_pixel(x.min(w - 1), y.min(h - 1)).0;
        let a = p[3] as f32 / 255.0;
        [
            p[0] as f32 * a + BACKGROUND[0] * (1.0 - a),
            p[1] as f32 * a + BACKGROUND[1] * (1.0 - a),
            p[2] as f32 * a + BACKGROUND[2] * (1.0 - a),
        ]
    });
    let (feature, _) = normalise(&thumb).ok_or("blank picture")?;
    Ok(Icon { key: key.to_string(), feature })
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

pub struct CellMatch {
    pub col: u32,
    pub row: u32,
    pub key: String,
    pub score: f32,
    /// Best score of any other picture: a small gap means the cell could be either.
    pub second: f32,
}

/// Best picture for every cell that is not empty, when it scores at least `min`.
pub fn match_cells(frame: &Frame, grid: &Grid, icons: &[Icon], min: f32) -> Vec<CellMatch> {
    let mut out = Vec::new();
    if icons.is_empty() {
        return out;
    }
    for row in 0..grid.rows {
        for col in 0..grid.cols {
            let side = grid.cell * (1.0 - 2.0 * INSET);
            let at = |dx: f64, dy: f64| -> Option<(Vec<f32>, f32)> {
                let x = grid.x + col as f64 * grid.cell + grid.cell * (INSET + dx);
                let y = grid.y + row as f64 * grid.cell + grid.cell * (INSET + dy);
                normalise(&thumbnail(x, y, side, side, |px, py| rgb(frame, px, py)))
            };
            let Some((feature, spread)) = at(0.0, 0.0) else { continue };
            if spread < MIN_SPREAD {
                continue;
            }
            let dot = |a: &[f32], b: &[f32]| -> f32 { a.iter().zip(b).map(|(x, y)| x * y).sum() };
            // Quick pass over every picture, then the best few again with the cell nudged about.
            let mut first: Vec<(f32, usize)> = icons.iter().enumerate().map(|(i, icon)| (dot(&feature, &icon.feature), i)).collect();
            first.sort_by(|a, b| b.0.total_cmp(&a.0));
            first.truncate(SHORTLIST);
            let mut scores: Vec<(f32, usize)> = first.clone();
            for dy in NUDGES {
                for dx in NUDGES {
                    if dx == 0.0 && dy == 0.0 {
                        continue;
                    }
                    let Some((f, _)) = at(dx, dy) else { continue };
                    for s in scores.iter_mut() {
                        s.0 = s.0.max(dot(&f, &icons[s.1].feature));
                    }
                }
            }
            scores.sort_by(|a, b| b.0.total_cmp(&a.0));
            let best = scores[0];
            let second = scores.get(1).map(|s| s.0).unwrap_or(0.0);
            if best.0 >= min {
                out.push(CellMatch { col, row, key: icons[best.1].key.clone(), score: best.0, second: second.max(0.0) });
            }
        }
    }
    out
}
