# music-visualizer

**Dither Phrase**: listens to music (mic, file or a built-in demo) and draws a live ornamental
dot-matrix picture that follows the music's phrase shape, tempo and key. It's ported from the
`dither-audio` experiment in Playground and restructured so it can grow, and so it can drive an
e-ink panel later.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + headless end-to-end tests
npm run build      # static site in dist/
```

Click to listen with the mic (needs `https://` or `localhost`). Open the settings panel with
Ctrl/Cmd+V to switch to **demo** or a **file**. Keys: `f` fullscreen · `d` debug · `1/2/3`
background · `b` dither · `e` e-ink preview.
URL options: `?demo` (first click plays the demo) · `?output=eink` · `&panel=2in9|2in13|4in2|7in5`.

## How it's built

```
src/
  core/            platform-free: no DOM, no Web Audio
    features.ts      loudness, centroid, bands, chroma, onsets, kicks, music/noise gate
    tempo.ts         BPM from onset-envelope autocorrelation
    key.ts           Krumhansl–Schmuckler key finding
    visualizer.ts    phrase engine + composition + dither → DotFrame + musical events
    scene/           ornaments: starburst (ARCH), vine (RISING), rings (FLAT), gather (breakdown), sparkle
    dither.ts color.ts math.ts types.ts
  audio/           Web Audio input: mic / file / demo → AudioFrame
  outputs/
    screen.ts        WebGL dot renderer (the original look)
    eink/            panel presets, rasterize, 1/2-bpp packing, refresh policy, preview, transport
  app/             page wiring: panel, keys, debug overlay, main loop
```

Data flows one way:

```
AudioInput ──AudioFrame──▶ Visualizer.step() ──DotFrame + VisEvent[]──▶ Output (screen | e-ink)
```

- **AudioFrame**: a time-domain buffer and two dB spectra. Anything that can produce these (a Pi
  with ALSA and an FFT, a recorded file in a test) can drive the core.
- **DotFrame**: a W×H grid of dot sizes 0–3, plus a ghost mask and the ink colour. It doesn't
  depend on any screen.
- **VisEvent**: `beat` (with `downbeat`), `kick`, `onset`, `phrase`, `key`, `silence`. Slow
  displays refresh on these.
- **Output**: picks its own grid size, so the same core renders 140×90 dots on a laptop or
  100×75 on a 4.2″ panel.

To add a visual, write a class in `core/scene/` and spawn it from `Visualizer.spawn`. To add an
input, produce `AudioFrame`s. To add a display, implement `Output`.

## E-ink

E-paper can't animate: a partial refresh takes ~0.3 s and a full one 2–4 s, with a flash. So the
e-ink output redraws on musical moments instead of every frame (`outputs/eink/policy.ts`):

| event | refresh |
|---|---|
| new phrase, silence | full (flash, clears ghosting) |
| shape change within a phrase, key change | partial |
| every bar (default) / every beat / phrase only | partial |
| every 12th partial | promoted to full |

Requests that arrive while the panel is busy wait, and the strongest one wins.

Press `e` to preview it in the browser. The preview shows panel resolution, 1-bit or 4-grey,
the full-refresh flash and partial-refresh ghosting. Every refresh is also packed into the byte
layout drivers expect (`pack1bpp`: MSB-first, set bit = white; `pack2bpp`: 11 = white) and
passed to a `FrameTransport`. Today that's `MemoryTransport` (inspect
`__dp.eink.transport.last` in the console).

**Next steps for hardware:** pick a panel, then add a transport. Two routes:

1. **Phone/laptop + ESP32 driving the panel**: Web Serial or Web Bluetooth, the same pattern as
   Playground's `oled-link`. The browser keeps doing the listening.
2. **Standalone (Raspberry Pi + panel + USB mic)**: run `core/` under Node with a capture + FFT
   front end that produces `AudioFrame`s, and a node-canvas `SurfaceFactory`.

## Deploy

`vercel.json` builds with Vite and serves `dist/`.
