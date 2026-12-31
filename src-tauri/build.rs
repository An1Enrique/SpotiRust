use std::env;
use std::fs;
use std::path::PathBuf;

fn main() {
    // Copy yt-dlp.exe from project root into the Cargo profile target dir
    // so the compiled executable always sits next to yt-dlp.exe for portability.
    println!("cargo:rerun-if-changed=../yt-dlp.exe");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=icons/32x32.png");
    println!("cargo:rerun-if-changed=icons/128x128.png");
    println!("cargo:rerun-if-changed=icons/128x128@2x.png");

    if let Ok(out_dir) = env::var("OUT_DIR") {
        let out_path = PathBuf::from(out_dir);
        // Walk up to the Cargo `build` directory, then take its parent (`target/<profile>`).
        if let Some(target_profile_dir) = out_path
            .ancestors()
            .find(|p| p.file_name().and_then(|n| n.to_str()) == Some("build"))
            .and_then(|build_dir| build_dir.parent())
            .map(|p| p.to_path_buf())
        {
            let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
            let src_ytdlp = manifest_dir.join("..").join("yt-dlp.exe");
            let dst_ytdlp = target_profile_dir.join("yt-dlp.exe");

            if src_ytdlp.exists() {
                let should_copy = match (fs::metadata(&src_ytdlp), fs::metadata(&dst_ytdlp)) {
                    (Ok(src_m), Ok(dst_m)) => src_m.len() != dst_m.len(),
                    (Ok(_), Err(_)) => true,
                    _ => false,
                };
                if should_copy {
                    let _ = fs::copy(&src_ytdlp, &dst_ytdlp);
                }
            }
        }
    }

    tauri_build::build();
}
