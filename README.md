# lawyer-check

A free, private, single-page web tool that helps someone tell a real, licensed attorney from a notario or scam before they pay or sign anything. Live at [lawyercheck.swapniltamse.com](https://lawyercheck.swapniltamse.com).

It is the browser-facing companion to the [verify-attorney](https://github.com/swapniltamse/verify-attorney-skill) Claude skill: the same licensure-first checks, usable by anyone without an AI agent.

## What it does

1. **Verify the license first** — pick the attorney's state and open the official bar directory (direct deep links for CA, NY, NJ, TX, FL; the ABA aggregator for the rest). Confirm the license is active and the name on record matches.
2. **Red-flag checklist** — tick what's true of the provider. Dealbreakers (guaranteed outcome, notario/consultant posing as counsel, bar-number mismatch, irreversible upfront payment) force a scam verdict on their own; softer flags accumulate to a caution.
3. **Live verdict** — a sticky panel updates as you tick, with a clear recommended action and authoritative links to verify and report (state bars, USCIS, DOJ EOIR, AILA, FTC).

## Privacy

The license step and the checklist run client-side, and nothing you tick is sent anywhere. The optional "Analyze this for me" box sends the pasted text to one serverless function (`api/analyze.js`). The page loads Vercel Web Analytics, which counts page views without cookies.

## Not legal advice

This is a safety screen, not legal advice, and does not create an attorney-client relationship. Always confirm licensure yourself in the official state bar directory before hiring anyone.

## Develop

It is one self-contained `index.html` with no build step and no dependencies. Open the file in a browser, or serve the folder with any static server.

## License

MIT. See [LICENSE](LICENSE).
