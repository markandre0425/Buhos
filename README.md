# Buhos

Philippine Residential Construction Ops PWA unifying **Hardware Canvass & BOM**, **Weekly Sueldo & Vale Payroll**, and **Milestones & Progress Billing** into one integer-centavos peso ledger.

## Quick Start

```bash
npm install
npm run dev
```

Open the local URL and click **Try Live Demo (3-Storey Baguio Build)** on the sign-in screen—or jump straight to any role:

- Contractor: `/?demo=contractor`
- Foreman: `/?demo=foreman`
- Homeowner: `/?demo=homeowner`

Demo Mode is enabled automatically in local dev (`npm run dev`) and **disabled in production builds** unless you set `VITE_ENABLE_DEMO=true` in Cloudflare Pages environment variables. Demo mutations live in memory for the current session only; real deployments use Cloudflare Pages Functions + D1 + R2 (see `docs/CLOUDFLARE_CLI_SETUP.md`).

## Verification & Tests

```bash
npm test                                  # Unit + formal math + Turnkey privacy tests
npx vitest run verify/properties.test.ts  # Exhaustive domain math property suite
npx vitest run verify/privacy.test.ts     # Turnkey & Foreman privacy redaction suite
npx tsc --noEmit && npm run build         # Type-check & production PWA build
```

## Screenshot QA (macOS Terminal)

Run the Playwright mobile (`390×844`) + desktop (`1440×900`) capture script across all 3 roles from your Mac Terminal:

```bash
npm run build
PLAYWRIGHT_BROWSERS_PATH=~/.100x/browsers BUHOS_PORT=4173 node .100x/capture-audit.mjs
```

(Start `npx vite preview --port 4173` in another terminal tab first.)

## Cut Hint: Removing Demo Mode

Demo Mode lives behind one reversible seam:
1. Delete `src/demo/`.
2. Remove the 3-line `if (isDemoMode())` guard in `src/lib/api.ts`, `<DemoBanner />` / `<DemoRouteSync />` in `src/App.tsx`, and the Demo button in `src/views/contractor/AuthScreen.tsx`.
