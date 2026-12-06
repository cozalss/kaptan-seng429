# Third-party notices

Third-party work shipped with the site is listed below; a ported file would keep an attribution
comment at its top. Image credits (all visuals are generated for this project) are in `public/images/CREDITS.md`.

Two npm libraries are bundled (below); no third-party source file is copied in. OGL (Unlicense) was used for the hero's ink
sea and the Pusula scene until October 2026; the sea now runs on plain WebGL
(`src/components/hero/sea/sea-renderer.js`) and the Pusula scene on Canvas 2D, so OGL is no longer
part of the build.

## Libraries (npm, bundled)

| Package | Use | License |
|---|---|---|
| grabfold 0.2.0 — https://github.com/JavocSoft/grabfold | Page turns in the "Altı adımda" / "In six steps" drawer (`src/ui/page-turn/`), DOM fold only | MIT, © JavocSoft |
| spectral.js 3.0.0 — https://github.com/rvanwijnen/spectral.js | Kubelka–Munk pigment mixing for the ink scenes' washes (`src/lib/pigment/pigment.js`) | MIT, © 2025 Ronald van Wijnen |

## Adapted techniques (original code, following MIT-licensed work)

- **Hero ink sea craft layer** (`src/components/hero/sea/sea-craft.js`): hatching, paper fibre, Voronoi blooms,
  ink bleed and gradient map adapted (techniques, not code) from "Ink Shader" by Propagande Studio for Codrops —
  https://github.com/propagande-studio/Codrops-Ink-Shader — MIT License, Copyright (c) 2009 - 2026 Codrops.
- **Colophon ink drop** (`src/components/ink-drop/`): an original compact solver whose structure follows
  ink-drop (advect / divergence / Jacobi pressure / gradient-subtract; after Xing Mei et al.) and suminagashi
  (vorticity confinement, area-preserving drop, brush fed by stroke speed).

### ink-drop — https://github.com/Volcomix/ink-drop

```
MIT License

Copyright (c) 2022 Sébastien Jalliffier Verne

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### suminagashi — https://github.com/MarinovM03/suminagashi

```
MIT License

Copyright (c) 2026 Martin Marinov

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Fonts (self-hosted in `public/fonts/`, declared in `src/styles/fonts.css`)

Subset to Latin + Turkish with fontTools (`pyftsubset`, `varLib.instancer`) from the sources below; family
names are unchanged, as the OFL allows when no Reserved Font Name is declared (none of these declare one).
The full licence text ships next to the files as `public/fonts/OFL.txt`.

| File | Source | License |
|---|---|---|
| `instrument-serif-latin-tr.woff2`, `instrument-serif-italic-latin-tr.woff2` | Instrument Serif — https://github.com/Instrument/instrument-serif (via https://github.com/google/fonts/tree/main/ofl/instrumentserif) | SIL OFL 1.1, © 2022 The Instrument Serif Project Authors |
| `inter-latin-tr.woff2` (opsz 14, wght 400–500) | Inter — https://github.com/rsms/inter (via https://github.com/google/fonts/tree/main/ofl/inter) | SIL OFL 1.1, © 2020 The Inter Project Authors |
| `bodoni-moda-display-latin-tr.woff2`, `bodoni-moda-display-italic-latin-tr.woff2` (Pusula section and agent detail titles) | Bodoni Moda — https://github.com/indestructible-type/Bodoni (via https://github.com/google/fonts/tree/main/ofl/bodonimoda) | SIL OFL 1.1, © 2020 The Bodoni Moda Project Authors |
| `bodoni-moda-wordmark.woff2` (700, opsz 11, "KAPtan" / "KAPTAN" glyphs only; instanced and subset with fontTools) | Bodoni Moda — https://github.com/indestructible-type/Bodoni (via https://github.com/google/fonts/tree/main/ofl/bodonimoda) | SIL OFL 1.1, © 2020 The Bodoni Moda Project Authors |
