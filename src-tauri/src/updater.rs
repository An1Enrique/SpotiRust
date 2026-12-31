use std::time::Duration;
use tokio::fs;

use crate::models::UpdateCheckResult;
#[cfg(windows)]
use crate::storage::exe_dir;

const GITHUB_RELEASES_API: &str =
    "https://api.github.com/repos/An1Enrique/SpotiRust/releases/latest";
const GITHUB_RELEASES_LATEST_WEB: &str =
    "https://github.com/An1Enrique/SpotiRust/releases/latest";
const GITHUB_RELEASES_PAGE: &str = "https://github.com/An1Enrique/SpotiRust/releases";

pub fn current_app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next().unwrap_or(clean);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

/// Rate-limit-free fallback that follows `github.com/.../releases/latest` redirect
/// and checks `expanded_assets/<tag>` for the portable Windows `.zip` download link.
async fn check_via_web_redirect(client: &reqwest::Client) -> Result<UpdateCheckResult, String> {
    let resp = client
        .get(GITHUB_RELEASES_LATEST_WEB)
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con GitHub: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "No se pudo comprobar la última versión (error {}).",
            resp.status()
        ));
    }

    let final_url = resp.url().to_string();
    let tag = final_url
        .rsplit('/')
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "releases" && *s != "latest")
        .ok_or_else(|| "No se encontró ninguna versión publicada todavía.".to_string())?
        .to_string();

    let current = current_app_version().to_string();
    let latest_clean = tag.trim_start_matches(['v', 'V']).to_string();
    let has_update = is_newer_version(&current, &latest_clean);

    // Fetch expanded assets HTML fragment to locate the exact .zip/.exe asset
    let mut download_url: Option<String> = None;
    let assets_url = format!(
        "https://github.com/An1Enrique/SpotiRust/releases/expanded_assets/{tag}"
    );
    if let Ok(assets_resp) = client.get(&assets_url).send().await {
        if assets_resp.status().is_success() {
            if let Ok(html) = assets_resp.text().await {
                download_url = extract_asset_download_url(&html);
            }
        }
    }

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest_clean,
        has_update,
        release_notes: String::new(),
        download_url,
        release_page_url: final_url,
    })
}

fn extract_asset_download_url(html: &str) -> Option<String> {
    let mut fallback_exe: Option<String> = None;
    let needle = "/An1Enrique/SpotiRust/releases/download/";
    let mut rest = html;

    while let Some(idx) = rest.find(needle) {
        let after = &rest[idx..];
        let end = after.find('"').unwrap_or(after.len());
        let rel = &after[..end];
        let lower = rel.to_lowercase();
        let full = format!("https://github.com{rel}");

        if cfg!(target_os = "ios") {
            if lower.ends_with(".ipa") {
                return Some(full);
            }
        } else if lower.ends_with(".zip") && lower.contains("windows") {
            return Some(full);
        }
        if lower.ends_with(".zip") && fallback_exe.is_none() {
            fallback_exe = Some(full);
        } else if lower.ends_with(".exe") && fallback_exe.is_none() {
            fallback_exe = Some(full);
        }

        rest = &after[end..];
    }

    fallback_exe
}

/// Checks GitHub Releases for a newer portable version of VelvetBeat.
/// Tries the GitHub API first (for release notes) and automatically falls back
/// to the rate-limit-free web redirect if the API returns 403 / rate-limited.
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    let ua_platform = if cfg!(target_os = "ios") {
        "iOS"
    } else if cfg!(target_os = "macos") {
        "macOS"
    } else {
        "Windows; Portable"
    };
    let client = reqwest::Client::builder()
        .user_agent(format!(
            "VelvetBeat/{} ({ua_platform})",
            current_app_version()
        ))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("No se pudo preparar la comprobación de actualizaciones: {e}"))?;

    if let Ok(resp) = client
        .get(GITHUB_RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let tag = json
                    .get("tag_name")
                    .and_then(|v| v.as_str())
                    .unwrap_or(current_app_version())
                    .trim()
                    .to_string();

                let notes = json
                    .get("body")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();

                let release_page_url = json
                    .get("html_url")
                    .and_then(|v| v.as_str())
                    .unwrap_or(GITHUB_RELEASES_PAGE)
                    .to_string();

                let mut download_url: Option<String> = None;
                if let Some(assets) = json.get("assets").and_then(|a| a.as_array()) {
                    for asset in assets {
                        let name = asset
                            .get("name")
                            .and_then(|n| n.as_str())
                            .unwrap_or("")
                            .to_lowercase();
                        let url = asset
                            .get("browser_download_url")
                            .and_then(|u| u.as_str())
                            .map(String::from);
                        if name.ends_with(".zip") && name.contains("windows") {
                            download_url = url;
                            break;
                        }
                    }
                    if download_url.is_none() {
                        for asset in assets {
                            let name = asset
                                .get("name")
                                .and_then(|n| n.as_str())
                                .unwrap_or("")
                                .to_lowercase();
                            if name.ends_with(".zip") || name.ends_with(".exe") {
                                download_url = asset
                                    .get("browser_download_url")
                                    .and_then(|u| u.as_str())
                                    .map(String::from);
                                break;
                            }
                        }
                    }
                }

                let current = current_app_version().to_string();
                let latest_clean = tag.trim_start_matches(['v', 'V']).to_string();
                let has_update = is_newer_version(&current, &latest_clean);

                return Ok(UpdateCheckResult {
                    current_version: current,
                    latest_version: latest_clean,
                    has_update,
                    release_notes: notes,
                    download_url,
                    release_page_url,
                });
            }
        }
    }

    // Fallback when api.github.com is rate-limited (403 Forbidden)
    check_via_web_redirect(&client).await
}

/// Downloads the portable release archive and schedules a seamless self-replacement on Windows.
/// Keeps `config.json` and `library.json` untouched.
pub async fn install_portable_update(download_url: &str) -> Result<String, String> {
    #[cfg(not(windows))]
    {
        let _ = download_url;
        return Err(
            "La actualización automática directa está disponible para la versión portable de Windows. Puedes descargar la nueva versión desde la página de lanzamientos."
                .to_string(),
        );
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let url = download_url.trim();
        if !url.starts_with("https://github.com/")
            && !url.starts_with("https://objects.githubusercontent.com/")
        {
            return Err("La dirección de descarga no es válida.".to_string());
        }

        let app_dir = exe_dir();
        let stage_dir = app_dir.join(".velvetbeat_update");
        let _ = fs::remove_dir_all(&stage_dir).await;
        fs::create_dir_all(&stage_dir)
            .await
            .map_err(|e| format!("No se pudo crear la carpeta temporal de actualización: {e}"))?;

        let client = reqwest::Client::builder()
            .user_agent(format!("VelvetBeat/{}", current_app_version()))
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|e| format!("No se pudo iniciar la descarga: {e}"))?;

        let resp = client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("Error conectando para descargar la actualización: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "No se pudo descargar la nueva versión (error {}).",
                resp.status()
            ));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Error descargando el archivo de actualización: {e}"))?;

        let is_zip = url.to_lowercase().ends_with(".zip");
        let extract_dir = stage_dir.join("extracted");
        fs::create_dir_all(&extract_dir)
            .await
            .map_err(|e| format!("No se pudo preparar la extracción: {e}"))?;

        if is_zip {
            let zip_path = stage_dir.join("update.zip");
            fs::write(&zip_path, &bytes)
                .await
                .map_err(|e| format!("No se pudo guardar la descarga: {e}"))?;

            let ps_script = format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                zip_path.display().to_string().replace('\'', "''"),
                extract_dir.display().to_string().replace('\'', "''"),
            );

            let status = tokio::process::Command::new("powershell")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps_script])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .await
                .map_err(|e| format!("No se pudo descomprimir la actualización: {e}"))?;

            if !status.success() {
                return Err("No se pudo descomprimir el paquete de actualización.".to_string());
            }
        } else {
            let exe_path = extract_dir.join("velvetbeat.exe");
            fs::write(&exe_path, &bytes)
                .await
                .map_err(|e| format!("No se pudo guardar el nuevo ejecutable: {e}"))?;
        }

        let current_exe = std::env::current_exe()
            .map_err(|e| format!("No se pudo localizar el ejecutable actual: {e}"))?;
        let current_exe_name = current_exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("velvetbeat.exe");
        let pid = std::process::id();

        let script_path = stage_dir.join("apply_update.ps1");
        let ps_apply = format!(
            "$ErrorActionPreference = 'SilentlyContinue'\r\n\
             $targetPid = {pid}\r\n\
             for ($i = 0; $i -lt 30; $i++) {{\r\n\
               if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) {{ break }}\r\n\
               Start-Sleep -Milliseconds 300\r\n\
             }}\r\n\
             $srcRoot = '{}'\r\n\
             $dstRoot = '{}'\r\n\
             $newExe = Get-ChildItem -Path $srcRoot -Recurse -Filter 'velvetbeat.exe' | Select-Object -First 1\r\n\
             if (-not $newExe) {{ $newExe = Get-ChildItem -Path $srcRoot -Recurse -Filter 'spotirust.exe' | Select-Object -First 1 }}\r\n\
             if ($newExe) {{\r\n\
               Copy-Item -LiteralPath $newExe.FullName -Destination (Join-Path $dstRoot '{}') -Force\r\n\
             }}\r\n\
             $newYtdlp = Get-ChildItem -Path $srcRoot -Recurse -Filter 'yt-dlp.exe' | Select-Object -First 1\r\n\
             if ($newYtdlp) {{\r\n\
               Copy-Item -LiteralPath $newYtdlp.FullName -Destination (Join-Path $dstRoot 'yt-dlp.exe') -Force\r\n\
             }}\r\n\
             Start-Process -FilePath (Join-Path $dstRoot '{}')\r\n\
             Start-Sleep -Seconds 1\r\n\
             Remove-Item -LiteralPath '{}' -Recurse -Force\r\n",
            extract_dir.display().to_string().replace('\'', "''"),
            app_dir.display().to_string().replace('\'', "''"),
            current_exe_name.replace('\'', "''"),
            current_exe_name.replace('\'', "''"),
            stage_dir.display().to_string().replace('\'', "''"),
        );

        fs::write(&script_path, ps_apply.as_bytes())
            .await
            .map_err(|e| format!("No se pudo preparar el instalador de actualización: {e}"))?;

        std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-File",
                &script_path.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("No se pudo iniciar la actualización automática: {e}"))?;

        Ok("Actualización descargada. VelvetBeat se reiniciará ahora con la nueva versión.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_correctly() {
        assert!(is_newer_version("0.2.0", "0.3.0"));
        assert!(is_newer_version("0.3.0", "v0.3.1"));
        assert!(is_newer_version("0.3.0", "1.0.0"));
        assert!(!is_newer_version("0.3.0", "0.3.0"));
        assert!(!is_newer_version("0.3.0", "0.2.9"));
    }

    #[test]
    fn extracts_zip_asset_from_expanded_assets_html() {
        let html = r#"<a href="/An1Enrique/SpotiRust/releases/download/v0.3.1/SpotiRust-v0.3.1-Windows-Portable.zip">zip</a>"#;
        assert_eq!(
            extract_asset_download_url(html),
            Some("https://github.com/An1Enrique/SpotiRust/releases/download/v0.3.1/SpotiRust-v0.3.1-Windows-Portable.zip".to_string())
        );
    }
}
