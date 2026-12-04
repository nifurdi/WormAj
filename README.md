# 🐍 WormAj

**Igraj odmah:** https://gamenik-gns3.onrender.com

Primitivna, ali zarazna .io igra: **pojedi ili budi pojeden**.

- Upravljaš bićem koje raste skupljajući svjetleće kuglice po mapi.
- Zabiješ li se **glavom u tuđe tijelo – gubiš** i raspršiš se u kuglice.
- Zabije li se netko **glavom u tvoje tijelo – pobjeđuješ** i kupiš njegove ostatke.
- Glava u glavu: veći pobjeđuje.
- Rub svijeta je smrtonosan.
- **TURBO** (klik / razmak / gumb na mobitelu) ubrzava, ali troši volumen i ostavlja trag kuglica.
- Uživo **Top 10 rang lista u postocima** (udio ukupnog volumena svih živih bića na mapi).
- **Rekordi (Hall of Fame)** – top 10 najvećih postignutih udjela mape, posebno offline (u pregledniku) i online (na poslužitelju).

## Načini igre

| Način | Što treba |
|---|---|
| **Offline** – protiv botova | Samo preglednik. Radi i iz `public/index.html` ili `dist/gamenik.html`. |
| **Online** – protiv ljudi | Pokrenut `server.js` (Node 18+). Botovi popunjavaju svijet dok je malo ljudi. |

## Pokretanje lokalno

```bash
node server.js
# otvori http://localhost:3000
```

Nema npm ovisnosti – server koristi samo ugrađene Node module (vlastita minimalna WebSocket implementacija).

## Objava online (besplatno)

**Render.com:** New → Blueprint → odaberi ovaj repo (koristi `render.yaml`). Igra će biti na `https://gamenik-xxxx.onrender.com` – i offline i online način rade s te adrese.

**Bilo koji Docker host (Fly.io, Railway…):** `Dockerfile` je spreman.

**GitHub Pages (samo offline + spajanje na vanjski server):** u Settings → Pages odaberi *GitHub Actions*. Workflow `.github/workflows/pages.yml` objavljuje mapu `public/`. Za online na Pages verziji upiši adresu svog servera u „Online poslužitelj” (npr. `wss://gamenik-xxxx.onrender.com`).

## Struktura

```
public/engine.js   zajednička logika igre (preglednik + server)
public/client.js   crtanje, upravljanje, offline/online, rekordi
public/index.html  sučelje
server.js          HTTP + WebSocket poslužitelj, 30 Hz simulacija
build.js           spaja sve u jednu datoteku dist/gamenik.html
```
