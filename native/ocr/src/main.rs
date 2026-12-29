//! POEasy screen reader: copies a rectangle of the screen (like a screenshot) and reads the
//! text in it with the OCR engine that ships with Windows. It never touches the game process.
//!
//! Protocol: one JSON request per line on stdin, one JSON reply per line on stdout.
//!   {"id":1,"cmd":"ping"}
//!   {"id":2,"cmd":"read","x":0,"y":0,"w":960,"h":1080,"scale":2}
//!   {"id":3,"cmd":"read","path":"C:\\shot.png","scale":2}
//!   {"id":4,"cmd":"again","scale":1.5}
//! Replies carry the same id: {"id":2,"ok":true,"ms":84,"lines":[...]}
//! Word boxes are in screen pixels (or the pixels of the saved picture).
//! "read" copies the screen once and keeps the picture. "again" reads the text of that same picture
//! enlarged differently, so everything one key press shows comes from a single copy of the screen.
//!
//! Item grids without names (Ritual favours) are matched by picture:
//!   {"id":5,"cmd":"icons","items":[{"key":"Art/...","path":"C:\\...webp","w":2,"h":3}]}   loads the pictures
//!   {"id":6,"cmd":"grid","x":307,"y":266,"cell":52.6,"cols":12,"rows":10,"reach":8,"min":0.35}
//! "grid" looks at the picture kept by "read" (or at "path", a saved screenshot), lines the guess up
//! with the grid's own lines and replies {"x","y","cell","cells":[{"col","row","w","h","grey","key",
//! "score","second"}]}. w and h are the grid cells the item covers (1 when left out).

mod icons;

use std::cell::RefCell;
use std::io::{BufRead, Write};
use std::time::Instant;

use serde_json::{Value, json};
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::{OcrEngine, OcrResult};
use windows::Storage::Streams::DataWriter;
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

/// Copies a rectangle of the screen.
fn capture(x: i32, y: i32, w: i32, h: i32) -> std::result::Result<Frame, String> {
    if w <= 0 || h <= 0 {
        return Err("empty rectangle".into());
    }
    unsafe {
        let screen = GetDC(None);
        if screen.is_invalid() {
            return Err("GetDC failed".into());
        }
        let mem = CreateCompatibleDC(Some(screen));
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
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
        let ok = BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY).is_ok();
        let len = w as usize * h as usize * 4;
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
        Ok(Frame { width: w as u32, height: h as u32, pixels })
    }
}

/// The picture at `scale` times its size (small game text reads better larger), blended between
/// the four nearest pixels.
fn enlarged(frame: &Frame, scale: f64) -> Frame {
    let side = |n: u32| ((n as f64 * scale).round() as u32).max(1);
    let (width, height) = (side(frame.width), side(frame.height));
    // For every new column or row: the two old ones it lies between, and the share of the second in 1/256.
    let places = |new: u32, old: u32| -> Vec<(usize, usize, u32)> {
        (0..new)
            .map(|i| {
                let at = ((i as f64 + 0.5) / scale - 0.5).clamp(0.0, (old - 1) as f64);
                let first = at.floor() as u32;
                (first as usize, (first + 1).min(old - 1) as usize, ((at - first as f64) * 256.0) as u32)
            })
            .collect()
    };
    let (cols, rows) = (places(width, frame.width), places(height, frame.height));
    let line = frame.width as usize * 4;
    let mut pixels = Vec::with_capacity(width as usize * height as usize * 4);
    for &(y0, y1, fy) in &rows {
        let (top, bottom) = (&frame.pixels[y0 * line..(y0 + 1) * line], &frame.pixels[y1 * line..(y1 + 1) * line]);
        for &(x0, x1, fx) in &cols {
            for c in 0..4 {
                let across = |r: &[u8]| r[x0 * 4 + c] as u32 * (256 - fx) + r[x1 * 4 + c] as u32 * fx;
                pixels.push(((across(top) * (256 - fy) + across(bottom) * fy) >> 16) as u8);
            }
        }
    }
    Frame { width, height, pixels }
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

/// The last picture copied from the screen, and where its corner was.
struct Shot {
    frame: Frame,
    x: f64,
    y: f64,
}

struct Reader {
    engine: OcrEngine,
    shot: RefCell<Option<Shot>>,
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
        Ok(Reader { engine, shot: RefCell::new(None), icons: RefCell::new(Vec::new()) })
    }

    /// The text on the picture kept by the last read.
    fn text(&self, scale: f64) -> std::result::Result<Value, String> {
        let shot = self.shot.borrow();
        let Some(Shot { frame, x, y }) = shot.as_ref() else { return Err("nothing read yet".into()) };
        let read = |frame: &Frame| -> Result<Value> {
            let result = self.engine.RecognizeAsync(&to_bitmap(frame)?)?.join()?;
            lines_json(&result, scale, *x, *y)
        };
        let lines = if scale == 1.0 { read(frame) } else { read(&enlarged(frame, scale)) };
        Ok(json!({ "lines": lines.map_err(|e| e.to_string())? }))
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
            "read" => (|| -> std::result::Result<Value, String> {
                let n = |k: &str| req[k].as_i64().unwrap_or(0) as i32;
                let (x, y) = (n("x"), n("y"));
                let frame = match req["path"].as_str() {
                    Some(path) => icons::load_frame(path)?,
                    None => capture(x, y, n("w"), n("h"))?,
                };
                *self.shot.borrow_mut() = Some(Shot { frame, x: x as f64, y: y as f64 });
                self.text(scale)
            })(),
            "again" => self.text(scale),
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
                let saved = match req["path"].as_str() {
                    Some(path) => Some(Shot { frame: icons::load_frame(path)?, x: 0.0, y: 0.0 }),
                    None => None,
                };
                let shot = self.shot.borrow();
                let Some(Shot { frame, x: ox, y: oy }) = saved.as_ref().or(shot.as_ref()) else { return Err("nothing read yet".into()) };
                let guess = icons::Grid { x: num("x") - ox, y: num("y") - oy, cell, cols, rows };
                let grid = icons::refine(frame, &guess, reach);
                let found = icons::match_cells(frame, &grid, &self.icons.borrow(), min);
                let cells: Vec<Value> = found
                    .iter()
                    .map(|m| json!({ "col": m.col, "row": m.row, "w": m.w, "h": m.h, "grey": m.grey, "key": m.key, "score": (m.score * 1000.0).round() / 1000.0, "second": (m.second * 1000.0).round() / 1000.0 }))
                    .collect();
                Ok(json!({ "x": grid.x + ox, "y": grid.y + oy, "cell": grid.cell, "cells": cells }))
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
