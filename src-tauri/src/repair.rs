use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{Mutex, RwLock};

use crate::lyrics::check_lyrics_connectivity;
use crate::models::{RecommendationsCache, RepairReport, RepairStepResult};
use crate::music_provider::{provider_resolve_stream_url, provider_search_limit};
use crate::spotify::check_spotify_connectivity;
use crate::storage::{load_or_init_library, save_library_file};
use crate::ytdlp::{clear_stream_cache, CachedStream};
#[cfg(desktop)]
use crate::ytdlp::update_or_reinstall_ytdlp;

/// Runs a friendly, step-by-step repair and health check when YouTube or Spotify breaks playback.
pub async fn run_repair_and_diagnostics(
    use_nightly_engine: bool,
    stream_cache: &Arc<RwLock<HashMap<String, CachedStream>>>,
    recs_cache: &Arc<RwLock<Option<RecommendationsCache>>>,
    io_lock: &Mutex<()>,
) -> RepairReport {
    let mut steps: Vec<RepairStepResult> = Vec::new();

    // Step 1: Clear temporary playback & recommendation caches (never touches playlists or settings)
    let cleared_streams = clear_stream_cache(stream_cache).await;
    {
        let mut guard = recs_cache.write().await;
        *guard = None;
    }
    if let Ok(mut lib) = load_or_init_library(io_lock).await {
        lib.recommendations_cache = None;
        let _ = save_library_file(&lib, io_lock).await;
    }
    steps.push(RepairStepResult {
        id: "clear_cache".to_string(),
        title: "Limpiar datos temporales".to_string(),
        ok: true,
        detail: format!(
            "Se limpiaron {cleared_streams} enlaces temporales de audio y las recomendaciones antiguas. Tus listas y ajustes siguen intactos."
        ),
    });

    // Step 2: Update or reinstall yt-dlp music engine (Desktop only)
    #[cfg(desktop)]
    {
        match update_or_reinstall_ytdlp(use_nightly_engine).await {
            Ok(msg) => steps.push(RepairStepResult {
                id: "update_engine".to_string(),
                title: "Actualizar motor de música".to_string(),
                ok: true,
                detail: msg,
            }),
            Err(err) => steps.push(RepairStepResult {
                id: "update_engine".to_string(),
                title: "Actualizar motor de música".to_string(),
                ok: false,
                detail: err,
            }),
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = use_nightly_engine;
        steps.push(RepairStepResult {
            id: "update_engine".to_string(),
            title: "Motor de música integrado".to_string(),
            ok: true,
            detail: "En móvil el motor de música está integrado y no necesita descargas externas.".to_string(),
        });
    }

    // Step 3: Verify YouTube search + audio stream resolution
    let yt_step = match provider_search_limit("Daft Punk Instant Crush official audio", 1).await {
        Ok(tracks) => {
            if let Some(first) = tracks.first() {
                match provider_resolve_stream_url(&first.id, stream_cache).await {
                    Ok(_) => RepairStepResult {
                        id: "check_youtube".to_string(),
                        title: "Comprobar reproducción de música".to_string(),
                        ok: true,
                        detail: "Búsqueda y audio de YouTube funcionando correctamente.".to_string(),
                    },
                    Err(e) => RepairStepResult {
                        id: "check_youtube".to_string(),
                        title: "Comprobar reproducción de música".to_string(),
                        ok: false,
                        detail: format!(
                            "La búsqueda funciona, pero el audio no cargó en este momento. ({e})"
                        ),
                    },
                }
            } else {
                RepairStepResult {
                    id: "check_youtube".to_string(),
                    title: "Comprobar reproducción de música".to_string(),
                    ok: false,
                    detail: "No llegaron resultados de prueba. Revisa tu conexión a internet.".to_string(),
                }
            }
        }
        Err(e) => RepairStepResult {
            id: "check_youtube".to_string(),
            title: "Comprobar reproducción de música".to_string(),
            ok: false,
            detail: e,
        },
    };
    steps.push(yt_step);

    // Step 4: Verify Spotify public playlist import reachability
    match check_spotify_connectivity().await {
        Ok(msg) => steps.push(RepairStepResult {
            id: "check_spotify".to_string(),
            title: "Comprobar importación de Spotify".to_string(),
            ok: true,
            detail: msg,
        }),
        Err(err) => steps.push(RepairStepResult {
            id: "check_spotify".to_string(),
            title: "Comprobar importación de Spotify".to_string(),
            ok: false,
            detail: err,
        }),
    }

    // Step 5: Verify synced lyrics service
    match check_lyrics_connectivity().await {
        Ok(msg) => steps.push(RepairStepResult {
            id: "check_lyrics".to_string(),
            title: "Comprobar letras de canciones".to_string(),
            ok: true,
            detail: msg,
        }),
        Err(err) => steps.push(RepairStepResult {
            id: "check_lyrics".to_string(),
            title: "Comprobar letras de canciones".to_string(),
            ok: false,
            detail: err,
        }),
    }

    let failed_count = steps.iter().filter(|s| !s.ok).count();
    let overall_ok = failed_count == 0;
    let summary = if overall_ok {
        "¡Todo reparado y funcionando! Ya puedes volver a escuchar música con normalidad.".to_string()
    } else if failed_count == 1 {
        "Casi todo funciona, pero hubo un aviso en una de las comprobaciones.".to_string()
    } else {
        "Se detectaron problemas de conexión o cambios recientes. Revisa los pasos marcados en rojo o prueba la opción experimental.".to_string()
    };

    RepairReport {
        overall_ok,
        summary,
        steps,
    }
}
