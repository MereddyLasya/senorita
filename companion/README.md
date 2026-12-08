# Senorita Desktop Companion

Separately installed local desktop automation daemon for **Senorita Spatial OS**.
Senorita strictly separates **headless Playwright browser automation** (which runs inside the backend sandbox) from **native OS desktop control** (which requires running this companion on your local workstation with explicit pairing and step approvals).

## Installation & Startup

```bash
export SENORITA_COMPANION_TOKEN="replace-with-your-paired-secret"
node senorita-companion.mjs
```

Set the same `SENORITA_COMPANION_TOKEN` on your Senorita backend environment so authenticated requests from Senorita can communicate with `http://127.0.0.1:47291` after you approve each desktop step.

## OS Dependencies

- **Linux (X11)**: `xdotool`, `wmctrl`, `scrot`
- **macOS**: built-in `osascript`, `screencapture`, `open` (grant Accessibility & Screen Recording permissions in System Settings)
