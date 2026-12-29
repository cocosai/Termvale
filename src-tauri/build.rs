fn main() {
    // On Windows GNU (MinGW), copy WebView2Loader.dll alongside the executable so
    // the app runs cleanly out-of-the-box without requiring MSVC static linking.
    #[cfg(all(target_os = "windows", target_env = "gnu"))]
    stage_webview2_loader_for_gnu();

    for icon in [
        "icons/32x32.png",
        "icons/128x128.png",
        "icons/128x128@2x.png",
        "icons/icon.ico",
    ] {
        println!("cargo:rerun-if-changed={icon}");
    }

    tauri_build::build()
}

#[cfg(all(target_os = "windows", target_env = "gnu"))]
fn stage_webview2_loader_for_gnu() {
    use std::env;
    use std::fs;
    use std::path::PathBuf;

    let out_dir = match env::var("OUT_DIR") {
        Ok(dir) => PathBuf::from(dir),
        Err(_) => return,
    };

    // OUT_DIR is typically: target/<profile>/build/<pkg>-<hash>/out
    // Profile output dir (target/<profile>) is 3 ancestors up.
    let profile_dir = match out_dir.ancestors().nth(3) {
        Some(p) => p.to_path_buf(),
        None => return,
    };
    let build_dir = profile_dir.join("build");
    let dest = profile_dir.join("WebView2Loader.dll");
    if dest.exists() {
        return;
    }

    // Search webview2-com-sys build artifacts or cargo cache for x64 WebView2Loader.dll
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86_64") => "x64",
        Ok("aarch64") => "arm64",
        Ok("x86") => "x86",
        _ => "x64",
    };

    // Search Cargo 1.x build directory layouts:
    //   - Classic: target/<profile>/build/webview2-com-sys-<hash>/out/<arch>/WebView2Loader.dll
    //   - Cargo 1.95+ build-dir: target/<profile>/build/webview2-com-sys/<hash>/out/<arch>/WebView2Loader.dll
    let nested_dir = build_dir.join("webview2-com-sys");
    if let Ok(hashes) = fs::read_dir(&nested_dir) {
        for hash_dir in hashes.flatten() {
            let candidate = hash_dir
                .path()
                .join("out")
                .join(arch)
                .join("WebView2Loader.dll");
            if candidate.exists() {
                let _ = fs::copy(&candidate, &dest);
                println!("cargo:rerun-if-changed={}", candidate.display());
                return;
            }
        }
    }

    if let Ok(entries) = fs::read_dir(&build_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with("webview2-com-sys-") {
                let candidate = entry
                    .path()
                    .join("out")
                    .join(arch)
                    .join("WebView2Loader.dll");
                if candidate.exists() {
                    let _ = fs::copy(&candidate, &dest);
                    println!("cargo:rerun-if-changed={}", candidate.display());
                    return;
                }
            }
        }
    }

    // Fallback: search CARGO_HOME registry src for webview2-com-sys
    let cargo_home = env::var("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|_| env::var("USERPROFILE").map(|u| PathBuf::from(u).join(".cargo")))
        .ok();

    if let Some(home) = cargo_home {
        let registry_src = home.join("registry").join("src");
        if let Ok(indices) = fs::read_dir(registry_src) {
            for index in indices.flatten() {
                if let Ok(crates) = fs::read_dir(index.path()) {
                    for krate in crates.flatten() {
                        if krate
                            .file_name()
                            .to_string_lossy()
                            .starts_with("webview2-com-sys-")
                        {
                            let candidate = krate
                                .path()
                                .join("Microsoft.Web.WebView2.1.0.3179.45")
                                .join("build")
                                .join("native")
                                .join(arch)
                                .join("WebView2Loader.dll");
                            if candidate.exists() {
                                let _ = fs::copy(&candidate, &dest);
                                return;
                            }
                            // Generic scan inside webview2-com-sys for any WebView2Loader.dll under arch dir
                            if let Ok(sub) = fs::read_dir(krate.path()) {
                                for s in sub.flatten() {
                                    let c = s
                                        .path()
                                        .join("build")
                                        .join("native")
                                        .join(arch)
                                        .join("WebView2Loader.dll");
                                    if c.exists() {
                                        let _ = fs::copy(&c, &dest);
                                        return;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
