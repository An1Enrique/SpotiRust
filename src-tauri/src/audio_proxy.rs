use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::RwLock;

use crate::music_provider::provider_resolve_stream_url;
use crate::ytdlp::{invalidate_stream_cache_entry, is_valid_video_id, CachedStream};

/// Starts a lightweight localhost HTTP audio proxy with CORS headers so Web Audio API
/// (`AnalyserNode` + Equalizer) can analyze real audio frequencies without CORS restrictions.
pub async fn start_audio_proxy(
    stream_cache: Arc<RwLock<HashMap<String, CachedStream>>>,
) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("No se pudo iniciar el proxy local de audio: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("No se pudo leer el puerto del proxy de audio: {e}"))?
        .port();

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP del proxy: {e}"))?;

    tokio::spawn(async move {
        loop {
            let Ok((socket, _)) = listener.accept().await else {
                continue;
            };
            let cache = Arc::clone(&stream_cache);
            let http = client.clone();
            tokio::spawn(async move {
                let _ = handle_connection(socket, cache, http).await;
            });
        }
    });

    Ok(port)
}

async fn write_simple_response(
    socket: &mut TcpStream,
    status: &str,
    body: &str,
) -> std::io::Result<()> {
    let resp = format!(
        "HTTP/1.1 {status}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
         Access-Control-Allow-Headers: Range\r\n\
         Content-Type: text/plain; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Connection: close\r\n\r\n\
         {body}",
        body.len()
    );
    socket.write_all(resp.as_bytes()).await
}

async fn handle_connection(
    mut socket: TcpStream,
    stream_cache: Arc<RwLock<HashMap<String, CachedStream>>>,
    client: reqwest::Client,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let (read_half, _write_half) = socket.split();
    let mut reader = BufReader::new(read_half);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).await? == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_path = parts.next().unwrap_or("/");

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let n = reader.read_line(&mut line).await?;
        if n == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("range") {
                range_header = Some(v.trim().to_string());
            }
        }
    }
    drop(reader);

    if method.eq_ignore_ascii_case("OPTIONS") {
        let _ = write_simple_response(&mut socket, "204 No Content", "").await;
        return Ok(());
    }

    if !method.eq_ignore_ascii_case("GET") && !method.eq_ignore_ascii_case("HEAD") {
        let _ = write_simple_response(&mut socket, "405 Method Not Allowed", "Method Not Allowed").await;
        return Ok(());
    }

    let path_only = raw_path.split('?').next().unwrap_or(raw_path);
    let Some(video_id) = path_only.strip_prefix("/stream/") else {
        let _ = write_simple_response(&mut socket, "404 Not Found", "Not Found").await;
        return Ok(());
    };

    if !is_valid_video_id(video_id) {
        let _ = write_simple_response(&mut socket, "400 Bad Request", "Invalid ID").await;
        return Ok(());
    }

    let mut stream_url = match provider_resolve_stream_url(video_id, &stream_cache).await {
        Ok(u) => u,
        Err(e) => {
            let _ = write_simple_response(&mut socket, "502 Bad Gateway", &e).await;
            return Ok(());
        }
    };

    let mut req_builder = client.get(&stream_url);
    if let Some(ref r) = range_header {
        req_builder = req_builder.header("Range", r);
    }

    let mut upstream = match req_builder.send().await {
        Ok(r) => r,
        Err(e) => {
            let _ = write_simple_response(&mut socket, "502 Bad Gateway", &e.to_string()).await;
            return Ok(());
        }
    };

    // Auto-retry once if the cached YouTube stream URL expired (403 / 404 / 410)
    if matches!(upstream.status().as_u16(), 403 | 404 | 410) {
        invalidate_stream_cache_entry(video_id, &stream_cache).await;
        if let Ok(fresh_url) = provider_resolve_stream_url(video_id, &stream_cache).await {
            stream_url = fresh_url;
            let mut retry_req = client.get(&stream_url);
            if let Some(ref r) = range_header {
                retry_req = retry_req.header("Range", r);
            }
            if let Ok(r2) = retry_req.send().await {
                upstream = r2;
            }
        }
    }

    let status_code = upstream.status().as_u16();
    let status_reason = upstream.status().canonical_reason().unwrap_or("OK");
    let content_type = upstream
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/webm");

    let mut head = format!(
        "HTTP/1.1 {status_code} {status_reason}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\r\n\
         Accept-Ranges: bytes\r\n\
         Content-Type: {content_type}\r\n\
         Connection: close\r\n"
    );

    if let Some(cl) = upstream
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
    {
        head.push_str(&format!("Content-Length: {cl}\r\n"));
    }
    if let Some(cr) = upstream
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
    {
        head.push_str(&format!("Content-Range: {cr}\r\n"));
    }
    head.push_str("\r\n");

    if socket.write_all(head.as_bytes()).await.is_err() {
        return Ok(());
    }

    if method.eq_ignore_ascii_case("HEAD") {
        return Ok(());
    }

    while let Ok(Some(chunk)) = upstream.chunk().await {
        if socket.write_all(&chunk).await.is_err() {
            // Client closed connection (seek or track switch)
            break;
        }
    }

    Ok(())
}
