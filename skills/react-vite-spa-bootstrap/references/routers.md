# Routers, pre-rendering and leaving Create React App

Checked on 2026-11-29 with React Router 8.5.3, Vite 8.4.0, `@tanstack/cli` 0.72.16. Look versions up again before use.

## Which one

| Situation | Use |
|---|---|
| Existing router and data library | keep them |
| Server rendering, server components or per-request pages needed now | `nextjs-web-bootstrap` |
| App behind a sign-in | Vite, React Router data mode, TanStack Query (the skill's files) |
| Public pages that must be pre-rendered, or server rendering is likely later | React Router framework mode with `ssr: false` and `prerender` |
| Many typed search parameters, or the team already uses it | Vite and TanStack Router |
| Create React App | Vite, with the router it has |

What stays the same in all of them: `lib/` (config, http, api-client, session), `container/`, `scripts/smoke.sh`, `/login`, the gateway. Only route files and the guard change.

## React Router framework mode without a server

```bash
npx create-react-router@<version> web --yes --no-git-init --no-install --no-agent-skills --package-manager npm
```

`--no-agent-skills` keeps the vendor's agent instructions out of the project. The template depends on `@react-router/node` at build time even without a server; remove its `Dockerfile` and `@react-router/serve`, set `"start": "bash scripts/e2e-server.sh --build-arg OUT_DIR=build/client ."`, and add the `lint` and `test` scripts: the gate fails without them.

```ts
// react-router.config.ts
import type { Config } from '@react-router/dev/config';

export default { ssr: false, prerender: ['/about'] } satisfies Config;
```

- `npm run typecheck && npm run build`. Output: `build/client`. `index.html` is the fallback for all other paths. `build/server` is a by-product; do not ship it.
- Do not pre-render `/` with this container: the fallback then becomes `__spa-fallback.html`. If you need it, change the last entry of `try_files` in `app.conf.template` to `/__spa-fallback.html`. The readiness check stays on `index.html`.
- Data: `clientLoader` and `clientAction`. Only pre-rendered routes and the root may have a `loader`, and it runs at build time, so it must not read private data. No `action`, no `headers`.
- Add a catch-all route (`route('*', 'routes/not-found.tsx')`). Without one the template reports React hydration error #418 on every unknown address: the page is the pre-rendered fallback, but the router starts with a 404 and renders the root `ErrorBoundary`. Seen with React Router 8.5.3 also without this container; with the route it is gone.
- The template links Google Fonts in `app/root.tsx`; the CSP blocks that. Remove the links or ship the font files.
- Every route is rendered once at build time: no `window` in the first render. Load `/app-config.json` in the root `clientLoader`.
- Guard: export `clientMiddleware = [requireSession(session)]` from the private layout route.
- Image: the same `container/` with `docker build --build-arg OUT_DIR=build/client`. Framework mode writes inline scripts into each page; the image build adds their hashes to the CSP. Many pre-rendered pages make the header long: above about 20 pages check that the edge accepts it.
- Server rendering later: `ssr: true` and a Node image (`deployable-service-contract`). Then the session belongs in the server, as in `nextjs-web-bootstrap`.

Docs: https://reactrouter.com/how-to/spa, https://reactrouter.com/how-to/pre-rendering, https://reactrouter.com/how-to/middleware

## TanStack Router

```bash
npx @tanstack/cli@<version> create web --router-only --blank --non-interactive --no-git --no-intent --no-install --package-manager npm
```

`--no-intent` skips the vendor's agent setup. Remove `--port 3000` from the `dev` script: the port belongs to another service. Create the router in `main.tsx` after `loadAppConfig()` with `context: { services }`. Guard: `beforeLoad` of a pathless layout route calls `context.services.session.load()` and throws `redirect({ to: '/login', search: { next: location.href } })`. Pass `next` through `safeReturnPath` before any redirect.

Docs: https://tanstack.com/router/latest/docs/framework/react/quick-start, https://tanstack.com/router/latest/docs/framework/react/guide/authenticated-routes

## React Router 7 to 8

Turn on one `future.v8_*` flag at a time on the latest 7.x, test, then upgrade. Needs Node 22.22, React 19.2.7. Guide: https://reactrouter.com/upgrading/v7

## Create React App to Vite

Deprecated since February 2025 (https://react.dev/blog/2025/02/14/sunsetting-create-react-app). One commit per step, baseline after each. **Stop for a yes** before step 2.

1. Baseline: `npm run build`, `npm test -- --watchAll=false`; keep counts and bundle size. List `REACT_APP_*`, `src/setupProxy.js`, `%PUBLIC_URL%`, `ReactComponent` SVG imports, `jsx` in `.js` files.
2. Add `vite` and `@vitejs/plugin-react` at exact versions and [vite.config.ts](../assets/vite.config.ts). Move `public/index.html` to the root, replace `%PUBLIC_URL%` with nothing and add `<script type="module" src="/src/index.tsx"></script>`. Rename `.js` files that contain JSX to `.jsx` or `.tsx`. Keep the output folder name if a deployment expects `build` (`build.outDir`).
3. `REACT_APP_*` that differs per environment becomes runtime configuration (`lib/config.ts`). The rest becomes `VITE_*`. A secret among them is already public: report it and rotate it.
4. `setupProxy.js` becomes `server.proxy`.
5. Scripts: `"dev": "vite"`, `"build": "vite build"`, `"typecheck"`, `"lint"` and `"test"` (the gate needs them). Delete `react-scripts` and its ESLint preset only when nothing imports them. Jest stays until a separate, approved step (`vitest-jest-unit-integration-testing`).
6. Then the container, then the API client, then cookies (brownfield path of the skill).

## Next.js static export

For a site that is mostly content, `output: 'export'` gives static files that this container can serve. It has no proxy, middleware or server actions: https://nextjs.org/docs/app/guides/static-exports
