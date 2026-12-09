# SpotiRust

**SpotiRust** es un cliente de escritorio portable para Windows, inspirado en Spotify, construido con **Rust + Tauri v2**, **HTML5**, **TailwindCSS v4** y **JavaScript vanilla**.

Permite buscar y reproducir música en **streaming directo en RAM sin descargar archivos al disco**, importar playlists públicas de Spotify y personalizar toda la interfaz en tiempo real guardando tu configuración y biblioteca junto al ejecutable.

---

## ¿Para qué sirve SpotiRust?

- **Streaming puro sin descargas:** Resuelve los flujos de audio mediante `yt-dlp.exe` en segundo plano (sin ventanas de consola gracias a `CREATE_NO_WINDOW`) y los reproduce directamente en el cliente.
- **Caché inteligente en memoria y precarga:** Guarda las URLs de audio en RAM durante 4 horas y, tras 10 segundos de reproducción, precarga automáticamente la siguiente canción de la cola para que el cambio sea instantáneo.
- **Importación desde Spotify sin API Keys:** Pega el enlace de cualquier playlist o álbum público de Spotify para importarlo al instante y emparejar automáticamente sus pistas al reproducirlas.
- **Personalización visual en vivo (Variables CSS):**
  - Presets rápidos: *Spotify Clásico* (`#1DB954`), *Rust Cobrizo* (`#E43B26`), *AMOLED Negro* (`#000000`), *Cyberpunk Morado* (`#A855F7`) y *Minimalista Cian* (`#06B6D4`).
  - Selector de color libre (`input type="color"`).
  - Fondo personalizado mediante URL o archivo local (imagen o GIF animado) con sliders de opacidad y desenfoque (`backdrop-blur`).
- **100 % portable:** Toda tu configuración visual (`config.json`) y tus playlists/historial (`library.json`) se guardan en la misma carpeta que `spotirust.exe`, junto a `yt-dlp.exe`.
- **Controles completos y atajos:** Cola lateral de reproducción, Shuffle, Repeat (`off` / `all` / `one`), seek al segundo exacto, volumen con mute y atajos de teclado (`Espacio` para Play/Pausa y flechas `←`/`→` para retroceder/adelantar 5 s).
- **Auto-actualización silenciosa de `yt-dlp.exe`:** Al abrir la app ejecuta `yt-dlp.exe -U` en segundo plano sin bloquear la interfaz.

---

## Releases (Descarga Portable para Windows)

Ve al apartado **[Releases](https://github.com/An1Enrique/SpotiRust/releases)** de este repositorio para descargar la versión lista para usar:

1. Descarga el archivo **`SpotiRust-v0.1.0-Windows-Portable.zip`** desde la última Release.
2. Descomprime el ZIP en cualquier carpeta (incluso un USB).
3. Ejecuta **`spotirust.exe`** (asegúrate de mantener `yt-dlp.exe` en la misma carpeta).

> Al iniciar por primera vez se crearán `config.json` y `library.json` en esa misma carpeta de forma automática.

---

## Compilar desde el código fuente

### Requisitos
- [Rust & Cargo](https://rustup.rs/)
- [Node.js](https://nodejs.org/) (para compilar TailwindCSS)
- `tauri-cli` v2 (`cargo install tauri-cli --version "^2"`)
- WebView2 Runtime (incluido en Windows 10/11)

### Pasos
```powershell
git clone https://github.com/An1Enrique/SpotiRust.git
cd SpotiRust

# 1. Instalar dependencias de TailwindCSS
npm install

# 2. Descargar yt-dlp.exe en la raíz del proyecto
Invoke-WebRequest -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile "yt-dlp.exe"

# 3. Compilar el ejecutable portable (--no-bundle)
cargo tauri build --no-bundle
```

El ejecutable final y `yt-dlp.exe` quedarán listos junto a él en `src-tauri/target/release/`.
