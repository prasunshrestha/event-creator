# Gather — event creator

Paste text or screenshots to create an editable event and download an Apple Calendar-compatible `.ics` file. Visitors do not need API keys or accounts. A backend is required for automatic extraction.

## Local preview

The optional Gemini-powered local preview uses the API key in `worker/.dev.vars`, excluded by `.gitignore`. Never commit or share this file. The key was previously shared in chat; rotate it in Google AI Studio and replace the local value to remove that exposure.

With Node.js 20 or newer, run:

```sh
node dev-server.js
```

Open [http://localhost:8000](http://localhost:8000). The local server is loopback-only and uses the local key. It does not require visitor credentials. Local development bypasses Turnstile and Cloudflare's rate-limit bindings; the deployed Worker never uses that bypass.

## Optional: Google Maps verification (not enabled in the current app)

**Find on Google Maps** needs a separate Google Maps Platform key. Gemini does not automatically enable Places.

1. In [Google Cloud Console](https://console.cloud.google.com/), select a project, enable **Places API (New)** and configure billing if required. Check [current pricing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing); this app uses Text Search Pro fields.
2. Create a separate Maps Platform key and [restrict it](https://developers.google.com/maps/api-security-best-practices) to Places API (New). A server-side Worker cannot use an HTTP-referrer-restricted browser key.
3. Add `GOOGLE_MAPS_API_KEY=your-maps-key` to `worker/.dev.vars` and restart the local server. For deployment, add the key as a Worker secret as described below.

## Optional: deploy the AI backend

GitHub Pages hosts the public static frontend. A separate Cloudflare Worker keeps Gemini and Maps credentials server-side. Deployment needs a GitHub repository and Cloudflare account; it has not been completed just by running the local preview.

1. Create a GitHub repository and publish the contents of this folder with GitHub Pages. Keep `.gitignore`; do not commit `.dev.vars`, `.wrangler`, or `node_modules`. Pages sites are public. Your site will look like `https://YOUR-NAME.github.io/REPOSITORY/`.
2. Create a [Cloudflare Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/) for the GitHub Pages hostname (for example, `YOUR-NAME.github.io`). Choose **Managed** so Cloudflare can request a user interaction if necessary. The widget has a public site key and a private secret key. Allow only your site's hostname.
3. Set `ALLOWED_ORIGINS` in `worker/wrangler.toml` to the exact frontend origin, for example `https://YOUR-NAME.github.io`, without a path or trailing slash. Multiple origins can be comma-separated. Check that the two rate-limit namespace IDs are not already used by other Workers in your Cloudflare account.
4. Install or run [Cloudflare Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/) version 4.36 or later and sign in. From this folder:

   ```sh
   cd worker
   npx wrangler deploy
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put TURNSTILE_SECRET
   npx wrangler secret put GOOGLE_MAPS_API_KEY
   ```

   Wrangler prompts for each secret. The Maps secret can be omitted until you have a key. Never put any secret in `wrangler.toml`, `config.js`, frontend code, or GitHub. The Worker fails closed if Turnstile or rate-limit bindings are missing.
5. Edit `config.js` once with the public Worker origin (e.g. `https://gather-event-creator.YOUR-SUBDOMAIN.workers.dev`) and Turnstile **site key**. Commit and publish the change. These two values are public configuration, not secret credentials. Users are not asked to configure them.
6. Test the deployed site: verify successful extraction, rejected missing/invalid/replayed challenges, and rate limiting. Add the Maps key and test venue search when available.

Each paid-service request is protected by a single-use Turnstile token validated on the Worker, including checks of its action and originating hostname. Per-IP and overall rate-limit bindings reduce abuse, and the Worker limits input size. Cloudflare's rate limits are approximate and apply per location, not a strict global spending cap. They can also affect users sharing an IP address. Turnstile can require interaction, and these controls cannot guarantee that public access will never exhaust a free quota. Keep usage limits, alerts and API billing settings appropriate to your budget, monitor usage, and consider more restrictive access if needed. The frontend's origin check is not an authentication mechanism.

Text and images are sent to Gemini; location searches are sent to Google Places. Review provider data-use terms before submitting sensitive content.

## Calendar behavior

Timed events are interpreted in the event's IANA time zone and exported as UTC. A selected Google Maps place can suggest a time zone but does not replace an explicit existing zone. Ambiguous and nonexistent local times around daylight-saving transitions are rejected. The end date of an all-day event is inclusive in the form. Review the event and venue before downloading.

## Tests

```sh
npm test
```

The tests cover calendar conversion, daylight-saving transitions, `.ics` formatting, rejection of invalid verification and excessive traffic, and provider request shapes. Production Turnstile and a live Google Maps lookup require deployed credentials and must be tested after setup.
