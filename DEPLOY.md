# Deploying ElegantBook Web Preview

This app is **100% static** — no server, database, or API. `npm run build`
produces a self-contained `dist/` folder (HTML, JS, CSS, the render Web Worker,
KaTeX fonts, and the sample `.tex` files) that you can host on any static host.

The production build uses **relative asset paths**, so it works both at a domain
root (`https://example.com/`) and under a sub-path (`https://example.com/myapp/`)
with no configuration changes.

## 1. Build

```cmd
npm install
npm run build
```

Output: `dist/` (~1.1 MB total; ~150 KB gzipped for app code, the rest is KaTeX
math fonts loaded on demand). The whole folder is the deployable artifact.

## 2. One requirement: serve over HTTP(S), not `file://`

The renderer runs in an ES-module **Web Worker**, which browsers refuse to load
from the `file://` protocol. So **don't** double-click `dist/index.html` — serve
the folder over HTTP. (If a worker ever fails to load, the app still renders via
a synchronous main-thread fallback, but you lose the off-thread benefit.)

Quick local check of the built bundle:

```cmd
npm run preview
```

…or serve the folder directly with any static server:

```cmd
npx serve dist
:: or
python -m http.server 8080 --directory dist
```

## 3. Host it

Any static host works. The folder needs no special routing — it is a single
page with no client-side router, so **no SPA/404 fallback rewrite is required**.

| Host | How |
| --- | --- |
| **Netlify Drop** | Go to app.netlify.com/drop and drag the `dist` folder onto the page. Done. |
| **Vercel** | `npx vercel deploy --prebuilt` after building, or point a project at this repo with build command `npm run build` and output dir `dist`. |
| **Cloudflare Pages** | Build command `npm run build`, output directory `dist`. |
| **GitHub Pages** | Push `dist/` to a `gh-pages` branch (relative paths already handle the `/<repo>/` sub-path). |
| **Amazon S3 + CloudFront** | `aws s3 sync dist s3://your-bucket --delete`; set index document to `index.html`. |
| **nginx / Apache** | Copy `dist/` to the web root (see nginx snippet below). |

### nginx example

```nginx
server {
    listen 80;
    server_name example.com;
    root /var/www/elegantbook/dist;   # the built folder
    index index.html;

    # Long-cache the fingerprinted assets, but not index.html.
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    location = /index.html {
        add_header Cache-Control "no-cache";
    }
}
```

Most hosts set MIME types automatically. If you roll your own server, make sure
`.js` is served as `text/javascript` (required for the module worker), `.json`
as `application/json`, and `.tex` as `text/plain`.

## 4. Adding your own documents (optional)

Drop a `.tex` file into `public/samples/`, add an entry to
`public/samples/manifest.json`, and rebuild. The file selector and outline pick
it up automatically.

## Notes

- The chat panel uses a clearly-labeled **offline** assistant (no network calls).
  To wire a real model, implement `AssistantBackend` in `src/chat/assistant.ts`
  (see `README.md` → *Extending*) — this does **not** change the static-hosting
  story unless your model needs a backend proxy.
- To serve under a sub-path, no config change is needed (relative base). If you
  ever want absolute paths pinned to a known sub-path instead, set
  `base: '/your-path/'` in `vite.config.ts` and rebuild.
