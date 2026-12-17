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
3. Set `GEMINI_API_KEY` and `TURNSTILE_SECRET` in the Render service environment. Keep both secrets on Render and out of GitHub.
4. Set `API_BASE` in `config.js` to the service's public HTTPS origin. Set `TURNSTILE_SITE_KEY` to the widget's public site key. The GitHub Pages workflow publishes the configured frontend on pushes that change it. Deploy the matching backend commit on Render.

Opening the page starts a health check, so [Render can wake its free instance](https://render.com/docs/free#spinning-down-on-idle) while you enter event details. Render verifies the Turnstile token and checks its hostname and action before sending event text and images to Gemini. Render also limits requests and tracks recently used tokens in memory. That state resets when the service restarts. Locations are editable and unverified.

## Calendar behavior

Timed events are interpreted in the event's IANA time zone and exported as UTC. Ambiguous and nonexistent local times around daylight-saving transitions are rejected. The end date of an all-day event is inclusive in the form. Review the event before downloading.

## Tests

```sh
npm test
```

The tests cover calendar conversion, daylight-saving transitions, `.ics` formatting, rejection of invalid verification and excessive traffic, and provider request shapes.
