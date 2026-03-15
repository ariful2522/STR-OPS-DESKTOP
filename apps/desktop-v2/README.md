# STR Ops Desktop v2

This app now supports two runtime modes from the same renderer:

- Electron desktop mode using preload IPC
- Web API mode using backend HTTP endpoints
- Static web fallback mode using browser-local demo data

## Web deployment

Use these commands from the repository root:

```powershell
npm run dev:web
npm run build:web
```

The web build is emitted to `apps/desktop-v2/web-dist` and can be deployed to any static host, including Vercel, Netlify, GitHub Pages, Cloudflare Pages, or an S3-backed CDN.

### Included host configs

- `vercel.json` at the repository root deploys `apps/desktop-v2/web-dist`
- `netlify.toml` at the repository root publishes `apps/desktop-v2/web-dist`

For either host, point the project at the repository root and use the included build configuration.

## Security model

The browser bundle never needs direct provider secrets. Hostaway and OpenAI credentials stay on the server through environment variables.

- `web-api` mode: the frontend calls your backend (`VITE_STR_OPS_API_URL`)
- `web` fallback mode: browser-local seeded data when no API URL is provided

## Web API mode

This repository now includes a lightweight backend scaffold at `apps/desktop-v2/server/index.mjs`.

Create a `.env` for the backend using `apps/desktop-v2/server/.env.example` as a template.

Required for live integrations:

- `HOSTAWAY_TOKEN`
- `OPENAI_API_KEY` (optional, only needed for AI summaries)
- `ALLOWED_ORIGINS` (comma-separated frontend origins)

Run it from the repository root:

```powershell
npm run dev:api -w @str-ops/desktop-v2
```

Then run the web app with an API URL:

```powershell
$env:VITE_STR_OPS_API_URL = "http://localhost:8787"
npm run dev:web -w @str-ops/desktop-v2
```

For production hosting, set `VITE_STR_OPS_API_URL` in your static host build environment to your deployed API base URL.

### Backend deploy options

You can deploy `apps/desktop-v2/server` as a lightweight container service.

- Build context: `apps/desktop-v2/server`
- Dockerfile: `apps/desktop-v2/server/Dockerfile`
- Exposed port: `8787` (override with `PORT`)

Required backend env vars in production:

- `ALLOWED_ORIGINS` (example: `https://your-web-app.vercel.app`)
- `HOSTAWAY_BASE_URL`
- `HOSTAWAY_TOKEN`
- `OPENAI_API_KEY` (optional)
- `OPENAI_MODEL` (optional)

### One-click templates

Repository-level deploy templates are included:

- `render.yaml` for Render Web Service deployment
- `railway.json` for Railway deployment

#### Render quick start

1. Create a new Render Blueprint from this repository.
2. Render detects `render.yaml` and provisions `str-ops-v2-api`.
3. In Render environment settings, set:
   - `ALLOWED_ORIGINS` to your frontend URL (for example `https://your-web-app.vercel.app`)
   - `HOSTAWAY_TOKEN`
   - `OPENAI_API_KEY` (optional)
4. Deploy and copy the backend URL.
5. Set frontend `VITE_STR_OPS_API_URL` to that backend URL.

#### Railway quick start

1. Create a new Railway project from this repository.
2. Railway uses `railway.json` and the backend Dockerfile path automatically.
3. In Railway variables, set:
   - `PORT=8787`
   - `ALLOWED_ORIGINS` with your frontend URL
   - `HOSTAWAY_BASE_URL=https://api.hostaway.com`
   - `HOSTAWAY_TOKEN`
   - `OPENAI_API_KEY` (optional)
   - `OPENAI_MODEL=gpt-4o-mini`
4. Deploy and copy the backend URL.
5. Set frontend `VITE_STR_OPS_API_URL` to that backend URL.

### Live mode behavior

When `HOSTAWAY_TOKEN` is set, the backend runs in `live` mode and builds daily metrics from Hostaway reservations/listings.

When `OPENAI_API_KEY` is set, generated reports can include AI summaries (`withAiSummary: true`).
