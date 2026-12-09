# SpotiRust

**SpotiRust** es un cliente de escritorio portable para Windows, inspirado en Spotify, construido con **Rust + Tauri v2**, **HTML5**, **TailwindCSS v4** y **JavaScript vanilla**.

Permite buscar y reproducir música en **streaming directo en RAM sin descargar archivos al disco**, importar playlists públicas de Spotify, recibir recomendaciones locales personalizadas, mostrar tu actividad en **Discord Rich Presence** y disfrutar de un **Visualizador de Audio en Modo Inmersivo**.

---

## ¿Para qué sirve SpotiRust?

- **Streaming puro sin descargas:** Resuelve los flujos de audio mediante `yt-dlp.exe` en segundo plano (sin ventanas de consola gracias a `CREATE_NO_WINDOW`) y los reproduce directamente en el cliente.
- **Caché inteligente en memoria y precarga:** Guarda las URLs de audio en RAM durante 4 horas y, tras 10 segundos de reproducción, precarga automáticamente la siguiente canción de la cola para que el cambio sea instantáneo.
- **Perfil local y Motor de Recomendaciones dinámicas:**
  - Onboarding inicial y editor *"Mi Perfil y Gustos"* (nombre, avatar local o URL, géneros favoritos con etiquetas personalizadas y hasta 5 artistas favoritos).
  - Inicio personalizado con secciones reales (*"Hecho para [Nombre]"*, *"Porque escuchas a [Artista]"* y *"Explora tu vibra ([Género])"*), filtrando mixes largos para priorizar canciones individuales, con caché de 6 horas en RAM y disco (`library.json`).
- **Tus Me Gusta y Modo Radio (Autoplay):** Icono de corazón en todas las tarjetas y barra de reproducción para guardar canciones en la playlist fija *"Tus Me Gusta"*, e interruptor **Radio** para encadenar temas similares automáticamente al terminar la cola.
- **Visualizador de Audio en Modo Inmersivo (`F`):** Pantalla completa con fondo reactivo difuminado, controles integrados y 3 visualizadores a 60 FPS (*Barras*, *Onda* y *Orbital*) sincronizados con el tema activo.
- **Discord Rich Presence nativo:** Cliente IPC directo en Rust para mostrar en tu perfil de Discord lo que estás escuchando (título, artista, portada y barra de tiempo) configurable desde *Personalizar Tema*.
- **Importación desde Spotify sin API Keys:** Pega el enlace de cualquier playlist o álbum público de Spotify para importarlo al instante y emparejar automáticamente sus pistas al reproducirlas.
- **Personalización visual en vivo (Variables CSS):**
  - Presets rápidos: *Spotify Clásico* (`#1DB954`), *Rust Cobrizo* (`#E43B26`), *AMOLED Negro* (`#000000`), *Cyberpunk Morado* (`#A855F7`) y *Minimalista Cian* (`#06B6D4`).
  - Selector de color libre (`input type="color"`).
  - Fondo personalizado mediante URL o archivo local (imagen o GIF animado) con sliders de opacidad y desenfoque (`backdrop-blur`).
- **100 % portable:** Toda tu configuración, perfil (`config.json`) y playlists/historial/caché (`library.json`) se guardan en la misma carpeta que `spotirust.exe`, junto a `yt-dlp.exe`.
- **Controles completos y atajos:** Cola lateral de reproducción, Shuffle, Repeat (`off` / `all` / `one`), seek al segundo exacto, volumen con mute y atajos (`Espacio` Play/Pausa, `←`/`→` -5 s/+5 s, `F` Modo inmersivo, `Esc` cerrar).
- **Auto-actualización silenciosa de `yt-dlp.exe`:** Al abrir la app ejecuta `yt-dlp.exe -U` en segundo plano sin bloquear la interfaz.

---

## Releases (Descarga Portable para Windows)

Ve al apartado **[Releases](https://github.com/An1Enrique/SpotiRust/releases)** de este repositorio para descargar la versión lista para usar:

1. Descarga el archivo **`SpotiRust-v0.2.0-Windows-Portable.zip`** desde la última Release.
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
