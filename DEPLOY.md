# DEADSHIFT — Online-Hosting & Deployment-Anleitung

**DEADSHIFT** ist als **Single-Origin-Anwendung** aufgebaut: Der Node.js-/Express-Server liefert sowohl den kompletten 3D-Client (inkl. PBR-Modellen & HDRI) als auch den Echtzeit-Multiplayer-Server (`Socket.io` / WebSockets `WSS`) unter einer einzigen HTTPS-Adresse aus.

---

## 1. Kostenloses 24/7-Hosting auf Render.com (Empfohlen · Frankfurt)

1. Öffne [render.com](https://render.com) und melde dich mit deinem GitHub-Konto an.
2. Klicke oben rechts auf **New → Blueprint**.
3. Wähle das Repository **`samuelnancyo2008-droid/deadshift`** aus.
4. Render erkennt automatisch die vorkonfigurierte [render.yaml](render.yaml):
   - **Region:** Frankfurt (niedriger Ping in Deutschland/Europa)
   - **Plan:** Free (0 €/Monat)
   - **Build:** `NODE_ENV=development npm install --include=dev --no-audit --no-fund && NODE_ENV=production npm run build`
   - **Start:** `NODE_ENV=production npm start`
   - **Health Check:** `/api/health`
5. Klicke auf **Apply** — nach ca. 2–3 Minuten ist deine dauerhafte HTTPS-URL live (z. B. `https://deadshift.onrender.com`).

> **Hinweis zum Render Free Tier:** Nach 15 Minuten Inaktivität schläft der kostenlose Server ein und wacht beim nächsten Besuch innerhalb von ca. 15–30 Sekunden automatisch wieder auf. Solo-Matches & Testbahn funktionieren jederzeit direkt im Browser.

---

## 2. Alternative: 1-Klick-Hosting auf Railway.app

1. Öffne [railway.app](https://railway.app) → **New Project → Deploy from GitHub Repo**.
2. Wähle **`samuelnancyo2008-droid/deadshift`**.
3. Railway erkennt automatisch [railway.json](railway.json) und das Multi-Stage-[Dockerfile](Dockerfile).
4. Unter **Settings → Networking → Generate Domain** eine öffentliche HTTPS-Domain erzeugen.

---

## 3. Alternative: Eigener Server / VPS mit Docker

```bash
docker build -t deadshift .
docker run -d --name deadshift -p 3001:3001 -e PORT=3001 deadshift
```

Health-Check: `http://<dein-server>:3001/api/health`

---

## 4. Sofortiger öffentlicher Live-Link vom eigenen PC (Cloudflare Quick Tunnel)

Wenn du sofort und ohne Cloud-Account mit Freunden spielen möchtest (solange dein PC läuft):

```powershell
# Terminal 1: Produktions-Build starten
npm run start:prod

# Terminal 2: Öffentlichen HTTPS-Tunnel öffnen (inkl. WebSockets)
cloudflared tunnel --url http://localhost:3001
```

Cloudflare erzeugt sofort eine kostenlose `https://<zufallsname>.trycloudflare.com`-Adresse.

---

## 5. Mit Freunden spielen (1-Klick-Einladungslink)

1. Wähle im Hauptmenü **PRIVATE LOBBY → NEUE LOBBY ERSTELLEN**.
2. Klicke neben dem 6-stelligen Raum-Code auf **LINK KOPIEREN** (`https://<deine-url>/?room=XXXXXX`).
3. Sende den Link an deine Freunde — beim Öffnen ist der Raum-Code direkt vorausgefüllt und sie treten mit einem Klick auf **BEITRETEN** bei.
