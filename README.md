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
2. Set `GEMINI_API_KEY` in the service's environment variables. Keep the key out of GitHub and the browser.
3. Set `API_BASE` in `config.js` to the service's public HTTPS origin. The GitHub Pages workflow publishes the frontend on pushes that change it.

The first extraction after inactivity can take about a minute while [Render wakes the free instance](https://render.com/docs/free#spinning-down-on-idle). The backend uses in-memory request limits, which reset when the service restarts. Event text and images are sent to Gemini. Locations are editable and unverified.

## Calendar behavior

Timed events are interpreted in the event's IANA time zone and exported as UTC. Ambiguous and nonexistent local times around daylight-saving transitions are rejected. The end date of an all-day event is inclusive in the form. Review the event before downloading.

## Tests

```sh
npm test
```

The tests cover calendar conversion, daylight-saving transitions, `.ics` formatting, rejection of invalid verification and excessive traffic, and provider request shapes.
