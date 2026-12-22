//! POEasy build engine: runs the Path of Building (PoE2) calculation code without its window,
//! so POEasy can ask "what happens to my build if I equip this item?".
//!
//! Usage: poeasy-pob.exe <pob root> <user dir>
//!   <pob root> holds PoB's `src` and `runtime/lua` folders.
//!   <user dir> is where PoB may keep settings (POEasy's own data folder).
//!
//! Protocol: one JSON request per line on stdin, one JSON reply per line on stdout,
//! handled by bridge.lua (embedded in this exe). PoB's own console output goes to stderr.
//! A startup failure prints {"fatal":true,"error":"..."} and exits with code 2.

use std::io::{BufRead, Read, Write};
use std::path::PathBuf;
use std::time::Instant;

use flate2::Compression;
use flate2::read::{DeflateDecoder, GzDecoder, ZlibDecoder};
use flate2::write::{GzEncoder, ZlibEncoder};
use mlua::{Function, Lua, LuaOptions, StdLib, Value};
use serde_json::json;

const BRIDGE: &str = include_str!("bridge.lua");

fn fatal(msg: &str) -> ! {
    println!("{}", json!({ "fatal": true, "error": msg }));
    std::process::exit(2);
}

fn inflate(data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    if data.len() >= 2 && data[0] == 0x1f && data[1] == 0x8b {
        GzDecoder::new(data).read_to_end(&mut out).ok()?;
        return Some(out);
    }
    if ZlibDecoder::new(data).read_to_end(&mut out).is_ok() {
        return Some(out);
    }
    out.clear();
    DeflateDecoder::new(data).read_to_end(&mut out).ok()?;
    Some(out)
}

fn deflate(data: &[u8], gzip: bool) -> Vec<u8> {
    if gzip {
        let mut enc = GzEncoder::new(Vec::new(), Compression::best());
        enc.write_all(data).ok();
        enc.finish().unwrap_or_default()
    } else {
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::best());
        enc.write_all(data).ok();
        enc.finish().unwrap_or_default()
    }
}

fn setup(lua: &Lua, root: &str, user: &str) -> mlua::Result<()> {
    let g = lua.globals();
    g.set("POEASY_ROOT", root)?;
    g.set("POEASY_USER", user)?;

    let start = Instant::now();
    g.set(
        "GetTime",
        lua.create_function(move |_, ()| Ok(start.elapsed().as_millis() as f64))?,
    )?;
    g.set(
        "Inflate",
        lua.create_function(|lua, data: mlua::String| match inflate(&data.as_bytes()) {
            Some(out) => Ok(Value::String(lua.create_string(&out)?)),
            None => Ok(Value::Nil),
        })?,
    )?;
    g.set(
        "Deflate",
        lua.create_function(|lua, (data, gzip): (mlua::String, Option<bool>)| {
            lua.create_string(deflate(&data.as_bytes(), gzip.unwrap_or(false)))
        })?,
    )?;
    // stdout is the protocol channel, so anything PoB prints goes to stderr.
    g.set(
        "print",
        lua.create_function(|_, args: mlua::Variadic<Value>| {
            let parts: Vec<String> = args
                .iter()
                .map(|v| v.to_string().unwrap_or_else(|_| format!("{v:?}")))
                .collect();
            eprintln!("{}", parts.join("\t"));
            Ok(())
        })?,
    )?;
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        fatal("usage: poeasy-pob <pob root> <user dir>");
    }
    let root = PathBuf::from(&args[1]);
    let src = root.join("src");
    if !src.join("Launch.lua").is_file() {
        fatal(&format!("Path of Building files not found in {}", root.display()));
    }
    // PoB loads its modules with paths relative to its src folder.
    if let Err(e) = std::env::set_current_dir(&src) {
        fatal(&format!("cannot open {}: {e}", src.display()));
    }
    let root_str = root.to_string_lossy().replace('\\', "/");
    let user_str = args[2].replace('\\', "/");

    // PoB needs LuaJIT's full library set (jit, bit, ffi), so the unsafe constructor is required.
    let lua = unsafe { Lua::unsafe_new_with(StdLib::ALL, LuaOptions::default()) };
    if let Err(e) = setup(&lua, &root_str, &user_str) {
        fatal(&format!("setup failed: {e}"));
    }
    if let Err(e) = lua.load(BRIDGE).set_name("@bridge.lua").exec() {
        fatal(&format!("engine failed to start: {e}"));
    }
    let handle: Function = match lua.globals().get("poeasy_handle") {
        Ok(f) => f,
        Err(e) => fatal(&format!("bridge has no handler: {e}")),
    };

    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match handle.call::<mlua::String>(line.as_str()) {
            Ok(s) => s.to_string_lossy(),
            Err(e) => {
                let id = serde_json::from_str::<serde_json::Value>(&line)
                    .ok()
                    .and_then(|v| v.get("id").cloned())
                    .unwrap_or(serde_json::Value::Null);
                json!({ "id": id, "ok": false, "error": e.to_string() }).to_string()
            }
        };
        if writeln!(stdout, "{reply}").and_then(|_| stdout.flush()).is_err() {
            break;
        }
    }
}
