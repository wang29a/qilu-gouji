#[cfg(target_os = "macos")]
use std::{env, path::PathBuf, process::Command};

#[cfg(windows)]
fn main() {
    println!("cargo:rerun-if-changed=windows/Host.cpp");
    println!("cargo:rerun-if-env-changed=QILU_ICON_RES");
    if let Ok(res) = std::env::var("QILU_ICON_RES") {
        println!("cargo:rustc-link-arg={res}");
    }
    cc::Build::new()
        .cpp(true)
        .file("windows/Host.cpp")
        .flag("/utf-8")
        .flag("/std:c++17")
        .flag("/EHsc")
        .compile("qilu_host");
    println!("cargo:rustc-link-lib=gdiplus");
    println!("cargo:rustc-link-lib=winmm");
    println!("cargo:rustc-link-lib=user32");
}

#[cfg(target_os = "macos")]
fn main() {
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let dir = out.ancestors().nth(3).unwrap();
    println!("cargo:rerun-if-changed=TurnMixer.swift");
    println!("cargo:rerun-if-changed=Mac.swift");
    let target = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64-apple-macos13.0",
        "x86_64" => "x86_64-apple-macos13.0",
        _ => panic!("Unsupported Mac architecture"),
    };
    let ok = Command::new("swiftc")
        .args([
            "-target",
            target,
            "-swift-version",
            "5",
            "-O",
            "-whole-module-optimization",
            "-emit-library",
            "-module-name",
            "QiluHost",
            "-Xlinker",
            "-install_name",
            "-Xlinker",
            "@rpath/libQiluHost.dylib",
            "TurnMixer.swift",
            "Mac.swift",
            "-o",
        ])
        .arg(dir.join("libQiluHost.dylib"))
        .status()
        .expect("Install Xcode command line tools");
    assert!(ok.success(), "Swift host bridge failed");
    println!("cargo:rustc-link-search=native={}", dir.display());
    println!("cargo:rustc-link-lib=dylib=QiluHost");
    for path in [
        "@executable_path/../Frameworks",
        "@executable_path",
        "@executable_path/..",
    ] {
        println!("cargo:rustc-link-arg=-Wl,-rpath,{path}");
    }
}
