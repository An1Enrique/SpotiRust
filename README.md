# SpotiRust

**SpotiRust** es un cliente de escritorio portable para Windows, inspirado en Spotify, construido con **Rust + Tauri v2**, **HTML5**, **TailwindCSS v4** y **JavaScript vanilla**.

Permite buscar y reproducir música en **streaming directo en RAM sin descargar archivos al disco**, importar playlists públicas de Spotify, recibir recomendaciones locales personalizadas, mostrar tu actividad en **Discord Rich Presence** y disfrutar de un **Visualizador de Audio en Modo Inmersivo**.

---

## ¿Para qué sirve SpotiRust?

- **Streaming puro sin descargas:** Reproduce tu música directamente sin llenar tu disco duro, con recuperación automática si un enlace caduca.
- **Playlists sin límite de canciones:** Crea listas locales del tamaño que quieras o importa desde **Spotify**, **YouTube / YouTube Music** (sin límite de 100 canciones) o archivos **CSV / M3U / TXT**, con buscador interno y reordenamiento arrastrando.
- **Letras sincronizadas (`L`):** Sigue la letra de cada canción en tiempo real en el panel lateral o dentro del Modo Inmersivo, y pulsa cualquier verso para saltar a ese segundo.
- **Visualizador real (`F`) y Ecualizador de 5 bandas:** Visualizador a 60 FPS (*Barras*, *Onda* y *Orbital*) que reacciona a la música real y ecualizador con estilos rápidos (*Más graves*, *Voces claras*, *Rock*, *Electrónica*, *Suave*).
- **Teclas multimedia y segundo plano:** Controla la música desde tu teclado, auriculares Bluetooth, el panel de Windows o el icono junto al reloj (System Tray).
- **Actualizador automático y Botón de Reparar:** Comprueba e instala nuevas versiones desde la propia app sin perder tus listas ni tu tema, y repara problemas de YouTube o Spotify con un solo clic desde *Ajustes y Tema*.
- **Perfil local y Recomendaciones:** Inicio personalizado según tus géneros y artistas favoritos, *Tus Me Gusta*, **Radio automática**, **Discord Rich Presence** y personalización visual completa (temas, color libre e imagen/GIF de fondo).
- **Cuenta opcional y sincronización en la nube:** Crea una cuenta gratis para sincronizar tus playlists, *Tus Me Gusta*, gustos y tema entre todos tus dispositivos, o usa la **Copia de seguridad en 1 clic** sin cuenta.
- **Experiencia 1.0 y base lista para móvil:** Recuerda tu última sesión al abrir la app, iguala el volumen entre canciones, ofrece transición suave (*crossfade*), salto automático si falla una pista, menú contextual (clic derecho), diseño adaptable a móvil y proveedor de música desacoplado listo para **Android e iOS**.
- **100 % portable:** Toda tu configuración y playlists se guardan en la misma carpeta que `spotirust.exe`.

---

## Releases (Descarga Portable para Windows)

Ve al apartado **[Releases](https://github.com/An1Enrique/SpotiRust/releases)** de este repositorio para descargar la versión lista para usar:

1. Descarga el archivo **`SpotiRust-v1.0.1-Windows-Portable.zip`** desde la última Release.
2. Descomprime el ZIP en cualquier carpeta (incluso un USB).
3. Ejecuta **`spotirust.exe`** (asegúrate de mantener `yt-dlp.exe` en la misma carpeta).

> Al iniciar por primera vez se crearán `config.json` y `library.json` en esa misma carpeta de forma automática. Cuando salga una nueva versión, podrás actualizar directamente desde **Ajustes y Tema → Actualizaciones**.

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
