//! POEasy screen reader: copies a rectangle of the screen (like a screenshot) and reads the
//! text in it with the OCR engine that ships with Windows. It never touches the game process.
//!
//! Protocol: one JSON request per line on stdin, one JSON reply per line on stdout.
//!   {"id":1,"cmd":"ping"}
//!   {"id":2,"cmd":"read","x":0,"y":0,"w":960,"h":1080,"scale":2}
//!   {"id":3,"cmd":"read-file","path":"C:\\shot.png","scale":2}
//! Replies carry the same id: {"id":2,"ok":true,"ms":84,"changed":true,"lines":[...]}
//! Word boxes are in screen pixels (read) or image pixels (read-file).
//! "read" also returns a fingerprint of the picture; pass it back as "since" and an
//! unchanged picture replies {"changed":false} without running OCR.
//!
//! Item grids without names (Ritual favours) are matched by picture:
//!   {"id":4,"cmd":"icons","items":[{"key":"Art/...","path":"C:\\...webp","w":2,"h":3}]}   loads the pictures
//!   {"id":5,"cmd":"grid","x":307,"y":266,"cell":52.6,"cols":12,"rows":10,"reach":8,"min":0.35}
//! "grid" copies the grid from the screen (or "path", a saved screenshot), lines the guess up with
//! the grid's own lines and replies {"x","y","cell","cells":[{"col","row","w","h","grey","key",
//! "score","second"}],"print"}. w and h are the grid cells the item covers (1 when left out).
//!   {"id":6,"cmd":"look","x":307,"y":266,"cell":52.6,"cols":12,"rows":10,"since":"...","head":"..."}
//! "look" is a quick check of a grid found before (some milliseconds): "lines" is the share of its
//! lines that can be seen, "changed" whether its cells differ from the "print" of an earlier
//! "grid", "sameHead" whether the title above it still looks like the "head" of an earlier "look".

mod icons;

use std::cell::RefCell;
use std::io::{BufRead, Write};
use std::time::Instant;

use serde_json::{Value, json};
use windows::Globalization::Language;
use windows::Graphics::Imaging::{
    BitmapAlphaMode, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform,
    ColorManagementMode, ExifOrientationMode, SoftwareBitmap,
};
use windows::Media::Ocr::{OcrEngine, OcrResult};
use windows::Storage::Streams::DataWriter;
use windows::Storage::{FileAccessMode, StorageFile};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize};
use windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext,
};
use windows::core::{HSTRING, Result};

struct Frame {
    width: u32,
    height: u32,
    /// BGRA, top-down.
    pixels: Vec<u8>,
}

/// Copies screen pixels, scaled up by `scale` (small game text reads better larger).
fn capture(x: i32, y: i32, w: i32, h: i32, scale: f64) -> std::result::Result<Frame, String> {
    if w <= 0 || h <= 0 {
        return Err("empty rectangle".into());
    }
    let ow = ((w as f64) * scale).round() as i32;
    let oh = ((h as f64) * scale).round() as i32;
    unsafe {
        let screen = GetDC(None);
        if screen.is_invalid() {
            return Err("GetDC failed".into());
        }
        let mem = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: ow,
                biHeight: -oh,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let dib = match CreateDIBSection(Some(mem), &info, DIB_RGB_COLORS, &mut bits, None, 0) {
            Ok(d) => d,
            Err(e) => {
                let _ = DeleteDC(mem);
                ReleaseDC(None, screen);
                return Err(format!("CreateDIBSection failed: {e}"));
            }
        };
        let old = SelectObject(mem, dib.into());
        let ok = if ow == w && oh == h {
            BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY).is_ok()
        } else {
            SetStretchBltMode(mem, HALFTONE);
            let _ = SetBrushOrgEx(mem, 0, 0, None);
            StretchBlt(mem, 0, 0, ow, oh, Some(screen), x, y, w, h, SRCCOPY).as_bool()
        };
        let len = (ow * oh * 4) as usize;
        let mut pixels = vec![0u8; len];
        if ok {
            std::ptr::copy_nonoverlapping(bits as *const u8, pixels.as_mut_ptr(), len);
        }
        SelectObject(mem, old);
        let _ = DeleteObject(dib.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        if !ok {
            return Err("screen copy failed".into());
        }
        for px in pixels.chunks_exact_mut(4) {
            px[3] = 255;
        }
        Ok(Frame { width: ow as u32, height: oh as u32, pixels })
    }
}

/// A coarse fingerprint: average brightness of a 48x48 grid, so tiny animations in the
/// background do not count as a change but a panel opening or scrolling does.
fn fingerprint(frame: &Frame) -> String {
    const N: u32 = 48;
    let mut out = String::with_capacity((N * N) as usize);
    for gy in 0..N {
        for gx in 0..N {
            let x0 = gx * frame.width / N;
            let y0 = gy * frame.height / N;
            let x1 = ((gx + 1) * frame.width / N).max(x0 + 1);
            let y1 = ((gy + 1) * frame.height / N).max(y0 + 1);
            let mut sum: u64 = 0;
            let mut n: u64 = 0;
            let mut yy = y0;
            while yy < y1 {
                let mut xx = x0;
                while xx < x1 {
                    let i = ((yy * frame.width + xx) * 4) as usize;
                    let p = &frame.pixels[i..i + 3];
                    sum += (p[0] as u64 + 2 * p[1] as u64 + p[2] as u64) / 4;
                    n += 1;
                    xx += 3;
                }
                yy += 3;
            }
            let level = (sum / n.max(1)) / 16; // 16 brightness levels
            out.push(char::from_digit(level as u32, 16).unwrap_or('f'));
        }
    }
    out
}

fn similar(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let diff = a
        .bytes()
        .zip(b.bytes())
        .filter(|(x, y)| (*x as i32 - *y as i32).abs() > 1)
        .count();
    // Up to 1% of cells may flicker (animated effects behind the panel).
    diff * 100 <= a.len()
}

fn to_bitmap(frame: &Frame) -> Result<SoftwareBitmap> {
    let writer = DataWriter::new()?;
    writer.WriteBytes(&frame.pixels)?;
    let buffer = writer.DetachBuffer()?;
    SoftwareBitmap::CreateCopyFromBuffer(
        &buffer,
        BitmapPixelFormat::Bgra8,
        frame.width as i32,
        frame.height as i32,
    )
}

fn load_file(path: &str, scale: f64) -> Result<SoftwareBitmap> {
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path))?.join()?;
    let stream = file.OpenAsync(FileAccessMode::Read)?.join()?;
    let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
    let transform = BitmapTransform::new()?;
    transform.SetScaledWidth(((decoder.PixelWidth()? as f64) * scale).round() as u32)?;
    transform.SetScaledHeight(((decoder.PixelHeight()? as f64) * scale).round() as u32)?;
    transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
    decoder
        .GetSoftwareBitmapTransformedAsync(
            BitmapPixelFormat::Bgra8,
            BitmapAlphaMode::Premultiplied,
            &transform,
            ExifOrientationMode::IgnoreExifOrientation,
            ColorManagementMode::DoNotColorManage,
        )?
        .join()
}

/// Lines of text with each word's box, mapped back to the original coordinates.
fn lines_json(result: &OcrResult, scale: f64, ox: f64, oy: f64) -> Result<Value> {
    let mut lines = Vec::new();
    for line in result.Lines()? {
        let mut words = Vec::new();
        for word in line.Words()? {
            let r = word.BoundingRect()?;
            words.push(json!({
                "text": word.Text().map(|h| h.to_string_lossy())?,
                "x": (r.X as f64 / scale + ox).round(),
                "y": (r.Y as f64 / scale + oy).round(),
                "w": (r.Width as f64 / scale).round(),
                "h": (r.Height as f64 / scale).round(),
            }));
        }
        lines.push(json!({ "text": line.Text().map(|h| h.to_string_lossy())?, "words": words }));
    }
    Ok(Value::Array(lines))
}

struct Reader {
    engine: OcrEngine,
    icons: RefCell<Vec<icons::Icon>>,
}

impl Reader {
    fn new() -> Result<Self> {
        // The game client is English only, so always read English.
        let lang = Language::CreateLanguage(&HSTRING::from("en-US"))?;
        let engine = if OcrEngine::IsLanguageSupported(&lang)? {
            OcrEngine::TryCreateFromLanguage(&lang)?
        } else {
            OcrEngine::TryCreateFromUserProfileLanguages()?
        };
        Ok(Reader { engine, icons: RefCell::new(Vec::new()) })
    }

    fn recognize(&self, bitmap: &SoftwareBitmap) -> Result<OcrResult> {
        self.engine.RecognizeAsync(bitmap)?.join()
    }

    fn handle(&self, req: &Value) -> Value {
        let started = Instant::now();
        let cmd = req["cmd"].as_str().unwrap_or("");
        let scale = req["scale"].as_f64().unwrap_or(1.0).clamp(0.5, 4.0);
        let reply = match cmd {
            "ping" => Ok(json!({
                "language": self.engine.RecognizerLanguage().and_then(|l| l.LanguageTag()).map(|t| t.to_string_lossy()).unwrap_or_default(),
                "maxDimension": OcrEngine::MaxImageDimension().unwrap_or(0),
            })),
            "read" => {
                let (x, y) = (req["x"].as_i64().unwrap_or(0) as i32, req["y"].as_i64().unwrap_or(0) as i32);
                let (w, h) = (req["w"].as_i64().unwrap_or(0) as i32, req["h"].as_i64().unwrap_or(0) as i32);
                capture(x, y, w, h, scale).and_then(|frame| {
                    let print = fingerprint(&frame);
                    if let Some(since) = req["since"].as_str() {
                        if similar(since, &print) {
                            return Ok(json!({ "changed": false, "fingerprint": since }));
                        }
                    }
                    let bitmap = to_bitmap(&frame).map_err(|e| e.to_string())?;
                    let result = self.recognize(&bitmap).map_err(|e| e.to_string())?;
                    let lines = lines_json(&result, scale, x as f64, y as f64).map_err(|e| e.to_string())?;
                    Ok(json!({ "changed": true, "fingerprint": print, "lines": lines }))
                })
            }
            "read-file" => {
                let path = req["path"].as_str().unwrap_or("");
                (|| -> Result<Value> {
                    let bitmap = load_file(path, scale)?;
                    let result = self.recognize(&bitmap)?;
                    Ok(json!({ "changed": true, "lines": lines_json(&result, scale, 0.0, 0.0)? }))
                })()
                .map_err(|e| e.to_string())
            }
            "icons" => {
                let cells = |v: &Value| v.as_u64().unwrap_or(1).clamp(1, 8) as u32;
                let items: Vec<_> = req["items"]
                    .as_array()
                    .map(|a| a.as_slice())
                    .unwrap_or(&[])
                    .iter()
                    .filter_map(|i| Some((i["key"].as_str()?.to_string(), i["path"].as_str()?.to_string(), cells(&i["w"]), cells(&i["h"]))))
                    .collect();
                let loaded = icons::load_icons(&items);
                let failed = items.len() - loaded.len();
                let count = loaded.len();
                *self.icons.borrow_mut() = loaded;
                Ok(json!({ "loaded": count, "failed": failed }))
            }
            "grid" => (|| -> std::result::Result<Value, String> {
                let num = |k: &str| req[k].as_f64().unwrap_or(0.0);
                let (cols, rows) = (num("cols").clamp(1.0, 40.0) as u32, num("rows").clamp(1.0, 40.0) as u32);
                let cell = num("cell");
                if cell < 8.0 {
                    return Err("cell too small".into());
                }
                let reach = num("reach").clamp(0.0, 40.0) as i32;
                let min = req["min"].as_f64().unwrap_or(0.35) as f32;
                // Copy a little more than the guess so the grid can be nudged onto its lines.
                let margin = (reach + 3) as f64;
                let (frame, ox, oy, gx, gy) = if let Some(path) = req["path"].as_str() {
                    (icons::load_frame(path)?, 0.0, 0.0, num("x"), num("y"))
                } else {
                    let x = (num("x") - margin).round();
                    let y = (num("y") - margin).round();
                    let w = (cell * cols as f64 + 2.0 * margin).round() as i32;
                    let h = (cell * rows as f64 + 2.0 * margin).round() as i32;
                    (capture(x as i32, y as i32, w, h, 1.0)?, x, y, num("x") - x, num("y") - y)
                };
                let guess = icons::Grid { x: gx, y: gy, cell, cols, rows };
                let grid = icons::refine(&frame, &guess, reach);
                let found = icons::match_cells(&frame, &grid, &self.icons.borrow(), min);
                let print = icons::cells_print(&frame, &guess);
                let cells: Vec<Value> = found
                    .iter()
                    .map(|m| json!({ "col": m.col, "row": m.row, "w": m.w, "h": m.h, "grey": m.grey, "key": m.key, "score": (m.score * 1000.0).round() / 1000.0, "second": (m.second * 1000.0).round() / 1000.0 }))
                    .collect();
                Ok(json!({ "x": grid.x + ox, "y": grid.y + oy, "cell": grid.cell, "cells": cells, "print": print }))
            })(),
            "look" => (|| -> std::result::Result<Value, String> {
                let num = |k: &str| req[k].as_f64().unwrap_or(0.0);
                let (cols, rows) = (num("cols").clamp(1.0, 40.0) as u32, num("rows").clamp(1.0, 40.0) as u32);
                let cell = num("cell");
                if cell < 8.0 {
                    return Err("cell too small".into());
                }
                let margin = 8.0;
                let (frame, gx, gy) = if let Some(path) = req["path"].as_str() {
                    (icons::load_frame(path)?, num("x"), num("y"))
                } else {
                    let x = (num("x") - margin).round();
                    let y = (num("y") - icons::HEAD * cell - margin).round();
                    let w = (cell * cols as f64 + 2.0 * margin).round() as i32;
                    let h = (cell * (rows as f64 + icons::HEAD) + 2.0 * margin).round() as i32;
                    (capture(x as i32, y as i32, w, h, 1.0)?, num("x") - x, num("y") - y)
                };
                let grid = icons::Grid { x: gx, y: gy, cell, cols, rows };
                let head = icons::head_print(&frame, &grid);
                Ok(json!({
                    "lines": (icons::visible_lines(&frame, &grid) * 1000.0).round() / 1000.0,
                    "changed": !req["since"].as_str().is_some_and(|p| icons::same_cells(p, &icons::cells_print(&frame, &grid))),
                    "sameHead": req["head"].as_str().is_some_and(|p| icons::same_head(p, &head)),
                    "head": head,
                }))
            })(),
            other => Err(format!("unknown command '{other}'")),
        };
        let ms = started.elapsed().as_millis() as u64;
        match reply {
            Ok(mut v) => {
                v["id"] = req["id"].clone();
                v["ok"] = json!(true);
                v["ms"] = json!(ms);
                v
            }
            Err(e) => json!({ "id": req["id"], "ok": false, "error": e, "ms": ms }),
        }
    }
}

fn main() {
    unsafe {
        // Screen coordinates must be real pixels, matching what POEasy computes.
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
    let stdout = std::io::stdout();
    let reader = match Reader::new() {
        Ok(r) => r,
        Err(e) => {
            let mut out = stdout.lock();
            let _ = writeln!(out, "{}", json!({ "id": null, "ok": false, "fatal": true, "error": format!("Windows OCR is not available: {e}") }));
            std::process::exit(2);
        }
    };
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(req) => reader.handle(&req),
            Err(e) => json!({ "id": null, "ok": false, "error": format!("bad request: {e}") }),
        };
        let mut out = stdout.lock();
        if writeln!(out, "{reply}").and_then(|_| out.flush()).is_err() {
            break;
        }
    }
}
