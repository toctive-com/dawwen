// SPDX-License-Identifier: AGPL-3.0-only
// Lighthouse CI on the Expo web export (06-quality §5, T0.7-19): `pnpm --filter @dawwen/mobile lighthouse` after
// `pnpm exec turbo run build --filter=@dawwen/mobile`. LHCI serves dist/ itself, gzipped; nothing leaves the computer.
//
// The budget's "4G, mid-range mobile" is Lighthouse's mobile profile: a Moto G Power screen, slow 4G (150 ms,
// 1.6 Mbit/s) and a CPU 4× slower. The throttling is applied in the browser rather than simulated: the simulation
// cannot see that the page paints only after its JavaScript ran, and reports the paint of an unthrottled load.
// A page load has no interaction, so Total Blocking Time with the 200 ms of INP stands in for it here; INP itself is
// checked on production pages (docs/dev-setup.md "Performance budgets").
const MEDIAN = { aggregationMethod: 'median-run' };

module.exports = {
  ci: {
    collect: {
      staticDistDir: './dist',
      // Routes come from the router in the browser; every path gets index.html, as from Caddy (infra/web/Caddyfile).
      isSinglePageApplication: true,
      // Signed out, the first route sends the browser to /sign-in.
      url: ['http://localhost/'],
      numberOfRuns: 3,
      settings: {
        onlyCategories: ['performance'],
        throttlingMethod: 'devtools',
        // GitHub's runners give Chrome no user namespaces for its sandbox.
        chromeFlags: '--no-sandbox',
      },
    },
    assert: {
      assertions: {
        // A warning until the first route paints within 2.5 s on slow 4G (about 7 s at T0.7-19); then an error.
        'largest-contentful-paint': ['warn', { ...MEDIAN, maxNumericValue: 2500 }],
        'total-blocking-time': ['error', { ...MEDIAN, maxNumericValue: 200 }],
        'cumulative-layout-shift': ['error', { ...MEDIAN, maxNumericValue: 0.1 }],
      },
    },
    // The reports stay on the runner and go up as an artifact of the run, never to temporary public storage.
    upload: { target: 'filesystem', outputDir: './build/lighthouse' },
  },
};
