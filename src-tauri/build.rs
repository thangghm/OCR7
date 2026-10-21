use std::{env, path::PathBuf, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_macos_native();
    }
    // The Windows icon is embedded in the executable; rebuild it when the icon file changes.
    println!("cargo:rerun-if-changed=../imgs/icon.ico");
    tauri_build::build();
}

/// Compiles native/macos.swift into a static library and links it with the Swift runtime.
fn build_macos_native() {
    let source = "native/macos.swift";
    println!("cargo:rerun-if-changed={source}");
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let arch = if arch == "aarch64" { "arm64" } else { arch.as_str() };
    let target = format!("{arch}-apple-macos14.0");
    let status = Command::new("xcrun")
        .args(["swiftc", "-O", "-parse-as-library", "-emit-library", "-static"])
        .args(["-module-name", "OCR7Native", "-target", &target, source, "-o"])
        .arg(out_dir.join("libocr7native.a"))
        .status()
        .expect("xcrun swiftc could not be started");
    assert!(status.success(), "compiling {source} failed");

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=ocr7native");
    for framework in ["AppKit", "CoreGraphics", "Foundation", "ScreenCaptureKit", "Vision", "WebKit"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
    // The Swift runtime ships with macOS; the toolchain holds the compatibility shims.
    println!("cargo:rustc-link-search=native=/usr/lib/swift");
    let swiftc = Command::new("xcrun").args(["--find", "swiftc"]).output().expect("xcrun --find swiftc failed");
    let swiftc = PathBuf::from(String::from_utf8(swiftc.stdout).unwrap().trim());
    if let Some(toolchain) = swiftc.parent().and_then(|bin| bin.parent()) {
        println!("cargo:rustc-link-search=native={}", toolchain.join("lib/swift/macosx").display());
    }
}
