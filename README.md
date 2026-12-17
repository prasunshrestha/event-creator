# Patro — event creator

Paste text or screenshots to create an editable event and download an Apple Calendar-compatible `.ics` file. Visitors do not need API keys or accounts. A backend is required for automatic extraction.

## Local preview

The optional Gemini-powered local preview uses the API key in `worker/.dev.vars`, excluded by `.gitignore`. Never commit or share this file. The key was previously shared in chat; rotate it in Google AI Studio and replace the local value to remove that exposure.

With Node.js 20 or newer, run:

```sh
node dev-server.js
```

Open [http://localhost:8000](http://localhost:8000). The local server is loopback-only and uses the local key. It does not require visitor credentials. The public Worker applies its own request limits.

## Deployment

GitHub Pages serves the frontend from `prasunshrestha.github.io/event-creator/`. Cloudflare Workers Free runs the Gemini backend.

1. Use a [free managed Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) for the GitHub Pages hostname.
2. Bind the [D1 database](https://developers.cloudflare.com/d1/get-started/) in `worker/wrangler.toml` as `QUOTA_DB`. Apply `quota-worker/schema.sql` when provisioning a new database. Keep the existing database when redeploying so current usage is preserved.
3. Deploy with `npx wrangler deploy --config worker/wrangler.toml`. Configure `GEMINI_API_KEY` and `TURNSTILE_SECRET` as Worker secrets, then set `API_BASE` in `config.js` to the deployed Worker's HTTPS origin and `TURNSTILE_SITE_KEY` to the widget's public site key. Keep both secrets out of GitHub.
4. Push the frontend to `main` to publish through the GitHub Pages workflow.

The Worker rate-limits requests and verifies Turnstile and event input before reserving one daily request in D1. The 100-request cap follows [Gemini's midnight Pacific reset](https://aistudio.google.com/docs/rate-limits). If the cap has been reached or D1 cannot confirm the reservation, the Worker blocks the Gemini call. D1 stores daily counts and receives neither event text nor images. Locations are editable and unverified.

## Calendar behavior

Timed events are interpreted in the event's IANA time zone and exported as UTC. Ambiguous and nonexistent local times around daylight-saving transitions are rejected. The end date of an all-day event is inclusive in the form. Review the event before downloading or sharing.

On the published site, the Worker encrypts the reviewed event into the link and stops opening it 48 hours after creation. Sharing uses Turnstile and requires no event storage or Gemini requests. Keep the `SHARE_LINK_KEY` secret stable across deploys. Changing it invalidates every outstanding encrypted link. Previously created `#event=` links still contain their original encoded data. Downloaded calendar files remain usable after links expire.

## Tests

```sh
npm test
```

The tests cover calendar conversion, daylight-saving transitions, `.ics` formatting, verification, rate limits, and provider request shapes.
