//! Links against the LuaJIT build that ships with Path of Building (runtime/lua51.dll).
//! PoB's LuaJIT adds syntax (such as `+=`) that stock LuaJIT cannot read, so POEasy uses
//! PoB's own copy. This makes an import library for it from the DLL's export list.

use std::path::PathBuf;
use std::process::Command;

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let dll = manifest.join("upstream/runtime/lua51.dll");
    println!("cargo:rerun-if-changed={}", dll.display());
    println!("cargo:rerun-if-changed=build.rs");
    if !dll.is_file() {
        panic!("{} is missing: run `npm run fetch:pob` first", dll.display());
    }
    let target = std::env::var("TARGET").unwrap();
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());

    let mut dumpbin = cc::windows_registry::find(&target, "dumpbin.exe").expect("dumpbin.exe not found (install the MSVC build tools)");
    let listing = dumpbin_output(dumpbin.arg("/exports").arg(&dll));
    let mut def = String::from("LIBRARY lua51\nEXPORTS\n");
    let mut in_table = false;
    for line in listing.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() >= 4 && cols[0] == "ordinal" && cols[1] == "hint" {
            in_table = true;
            continue;
        }
        if in_table {
            if cols.len() == 4 && cols[0].parse::<u32>().is_ok() {
                def.push_str(&format!("    {}\n", cols[3]));
            } else if line.trim() == "Summary" {
                break;
            }
        }
    }
    let def_path = out.join("lua51.def");
    std::fs::write(&def_path, def).unwrap();

    let mut lib = cc::windows_registry::find(&target, "lib.exe").expect("lib.exe not found (install the MSVC build tools)");
    let status = lib
        .arg("/nologo")
        .arg(format!("/def:{}", def_path.display()))
        .arg(format!("/out:{}", out.join("lua51.lib").display()))
        .arg("/machine:x64")
        .status()
        .expect("failed to run lib.exe");
    assert!(status.success(), "lib.exe failed");
    println!("cargo:rustc-link-search=native={}", out.display());
}

fn dumpbin_output(cmd: &mut Command) -> String {
    let output = cmd.output().expect("failed to run dumpbin.exe");
    assert!(output.status.success(), "dumpbin.exe failed");
    String::from_utf8_lossy(&output.stdout).into_owned()
}
