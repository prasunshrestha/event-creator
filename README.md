# Gather — event creator

Paste text or screenshots to create an editable event and download an Apple Calendar-compatible `.ics` file. Visitors do not need API keys or accounts. A backend is required for automatic extraction.

## Local preview

The optional Gemini-powered local preview uses the API key in `worker/.dev.vars`, excluded by `.gitignore`. Never commit or share this file. The key was previously shared in chat; rotate it in Google AI Studio and replace the local value to remove that exposure.

With Node.js 20 or newer, run:

```sh
node dev-server.js
```

Open [http://localhost:8000](http://localhost:8000). The local server is loopback-only and uses the local key. It does not require visitor credentials. The public Render service applies its own request limits.

## Deployment

GitHub Pages serves the frontend from `prasunshrestha.github.io/event-creator/`. Render runs the Gemini backend.

1. On Render, create a Free Node.js web service from this repository's `main` branch. Use `npm test` for the build, `npm start` for the start command, and `/health` for the health check.
2. Create a [free managed Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) for `prasunshrestha.github.io`.
3. On Cloudflare's Free plan, create a [D1 database](https://developers.cloudflare.com/d1/get-started/) and apply `quota-worker/schema.sql`. Deploy `quota-worker/index.js` as a Worker with the database bound as `QUOTA_DB`. Set `GEMINI_DAILY_CAP` to a positive integer below the active model's Requests per day limit in [Google AI Studio](https://aistudio.google.com/rate-limit). Set `QUOTA_SECRET` as a Worker secret using a random 32-byte value encoded as hex.
4. On Render, set `GEMINI_QUOTA_URL` to the Worker's HTTPS `/reserve` endpoint. Set `QUOTA_SECRET` to the same value used by the Worker. Set `GEMINI_API_KEY` and `TURNSTILE_SECRET` in Render's environment too. Keep secret values out of GitHub.
5. Set `API_BASE` in `config.js` to the Render service's public HTTPS origin and `TURNSTILE_SITE_KEY` to the widget's public site key. The GitHub Pages workflow publishes the configured frontend on pushes that change it. Deploy the matching backend commit on Render.

Opening the page starts a health check, so [Render can wake its free instance](https://render.com/docs/free#spinning-down-on-idle) while you enter event details. Render checks its per-minute limits and verifies Turnstile and the event input before reserving one daily request in D1. The daily count survives Render restarts and follows [Gemini's midnight Pacific reset](https://aistudio.google.com/docs/rate-limits). If the daily cap has been reached or the reservation fails, Render blocks the Gemini call. The quota Worker receives no event text or images. Locations are editable and unverified.

## Calendar behavior

Timed events are interpreted in the event's IANA time zone and exported as UTC. Ambiguous and nonexistent local times around daylight-saving transitions are rejected. The end date of an all-day event is inclusive in the form. Review the event before downloading.

## Tests

```sh
npm test
```

The tests cover calendar conversion, daylight-saving transitions, `.ics` formatting, verification, rate limits, and provider request shapes.
