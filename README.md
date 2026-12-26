# DEADSHIFT — 3v3 Tactical Bomb/Defuse FPS

Ein browserbasierter **3v3 Modern-Tactical First-Person Shooter** (Three.js + TypeScript + Node/Socket.io), angesiedelt in einem verlassenen zweistöckigen Betongebäude auf einem stillgelegten Firmenareal (**WERK 04**) — mit 4 Treppenhäusern, 3D-PBR-Waffen & -Operatoren, 4 sichtbaren Waffenaufsätzen, Material-Wallbangs, 3D-Spatial-Beton-Audio, Schadens-HUD, taktischer Bot-KI und vollständig anpassbarer Tastatur- & Mausbelegung.

---

## Features

- **3v3 Tactical Bomb/Defuse (First to 7, Seitenwechsel nach 6 Runden):**
  - `150 HP + 50 Ballistic Armor` (`200 EHP`) mit balancierter TTK, 8 s Freeze-Time (freier Loadout-Wechsel via `B`), 95 s Rundenzeit, 40 s Bomb-Timer, 3,5 s Plant (`F`), **5 s Defuse ohne 50 %-Checkpoint** (`F`) und Friendly Fire (35 % Team-Schaden).
- **Vollständige Schadensanzeige & Feedback:**
  - Taktischer Hitmarker (Body / Headshot / Kill), 3D-projizierte schwebende Schadenszahlen, kumulatives Zielschaden-Readout, 360°-Richtungs-Schadensbögen, `HP + AP`-Doppelbalken und Death-Combat-Recap.
- **Realistische 3D-Grafik & Gunsmith (5 Primär + 2 Sekundär + Messer):**
  - Geriggter High-Poly-Soldat (`/models/Soldier.glb`), Poly-Haven-CC0-Industrie-HDRI (`/env/warehouse_1k.hdr`), CAD-gefastes Waffen-Lineup inkl. Poly-Haven-PBR-Modellen (`P-900`, `AX-50`), 5-Finger-Ego-Hände mit taktischer Uhr sowie 4 sichtbare 3D-Aufsatz-Slots (Mündung, Optik mit klarem 2×/Sniper-Scope, Unterlauf inkl. Taktik-Laser, Magazin) und 2 freie Granaten-Slots.
- **Vollständig anpassbare Tastatur- & Mausbelegung:**
  - Alle 22 Aktionen frei belegbar (Tastatur & Maustasten `Maus 1–5`), automatischer Konflikt-Tausch, **Ducken umschalten** & **Zielen (ADS) umschalten**, `localStorage`-Persistenz und dynamische HUD-Tastenanzeigen.
- **2 Schauplätze:**
  - **WERK 04:** Zweistöckiges Betongebäude + Werkhof, 4 Treppenhäuser, Site A im 1. OG, Site B im EG.
  - **TESTBAHN 04 (Schießstand):** Reaktive Ziele auf 10 m / 25 m / 45 m, Wallbang-Teststation (Beton / Holz / Blech / Trockenbau) & Live-Gunsmith.
- **Offline & Online-Multiplayer:**
  - Solo & Testbahn laufen **100 % ohne Server**. Online-Modus bietet 6-stellige Raum-Codes mit **1-Klick-Einladungslink (`/?room=XXXXXX`)**, Quick-Matchmaking, automatische Bot-Auffüllung, Lag-Compensation & 30-Sekunden-Reconnect.

---

## Start & Befehle

```powershell
npm install
npm run typecheck
npm test
npm run dev
```

- **Entwicklung (Client):** `http://localhost:5173`
- **Multiplayer-Server:** `http://localhost:3001` (Health: `http://localhost:3001/api/health`)
- **Single-Origin Produktion:** `npm run start:prod`
- **24/7 Live-Website (GitHub Pages):** https://samuelnancyo2008-droid.github.io/deadshift/
- **Cloud-Deployment (Render / Railway / Docker / Cloudflare):** Siehe [DEPLOY.md](DEPLOY.md)
- **3D-PBR-Asset-Lizenzen & Credits:** Siehe [CREDITS.md](CREDITS.md)
