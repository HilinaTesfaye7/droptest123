# DropTest

Drop an APK, a website URL, or an API collection → get an automated test report back. No account, no payment (for now).

## What actually runs

| Offer | Tool | Runs on Vercel out of the box? |
|---|---|---|
| Website Test — $20 | Playwright (headless Chromium via `@sparticuz/chromium`) | ✅ Yes |
| API Test — $100 | Node + axios, Gherkin-style Given/When/Then report | ✅ Yes |
| App Test — $40 | Google Firebase Test Lab **Robo test** (auto-crawls any APK, no scripting needed) | ⚠️ Needs a Google Cloud project (free tier works) |

**Why Robo test instead of hand-written Appium scripts:** Appium automation needs to know an app's specific button IDs and screen flow. A stranger can drop *any* APK with a UI you've never seen, so there's nothing to script against. Firebase Test Lab's Robo test solves exactly this — it auto-crawls any app's UI on a real Android device and reports crashes/ANRs, with zero test-writing required. That's the realistic version of "just drop your apk and get a report."

**Why not literal RestAssured:** RestAssured is a Java library. This deployment runs on Vercel's Node.js runtime, so the API tester reproduces the same Given/When/Then behavior and report format using axios instead — same test logic, different language.

## Deploy

```bash
npm install
vercel deploy
```
(or connect this repo in the Vercel dashboard — it auto-detects the `api/` folder and `public/` folder, no config needed beyond `vercel.json`, which is already included.)

Website Test and API Test work immediately after deploy — no extra setup.

## Setting up App Test (Firebase Test Lab)

This is the only piece that needs configuration:

1. **Create a Google Cloud project** (or use an existing one) at [console.cloud.google.com](https://console.cloud.google.com). Firebase Test Lab requires billing to be enabled on the project, but Google gives a free daily quota of device-testing minutes — small volume costs nothing.
2. **Enable two APIs** in that project: "Cloud Testing API" and "Cloud Tool Results API" (search for them in the Cloud Console API Library).
3. **Create a Cloud Storage bucket** (any name, e.g. `droptest-apks`) — this is where uploaded APKs and results are stored.
4. **Create a service account**:
   - IAM & Admin → Service Accounts → Create
   - Grant it roles: `Cloud Testing Service Agent` and `Storage Object Admin`
   - Create a JSON key and download it
5. **Set these environment variables in your Vercel project settings**:
   - `GCP_PROJECT_ID` — your Google Cloud project ID
   - `GCS_BUCKET` — the bucket name from step 3
   - `GCP_SERVICE_ACCOUNT_JSON` — paste the entire contents of the JSON key file as a single-line string
6. Redeploy so the new env vars take effect.

Until these are set, the App Test button will return a clear "server not configured" error instead of failing silently.

## Known limitations to be aware of

- **No malware scanning on uploaded APKs**, per your instruction. Uploaded files go straight to Google's Test Lab, which runs them in Google's own sandboxed device — you're relying on their isolation, not anything you control. Worth revisiting once this gets real traffic.
- **No payment collection** — every test currently runs for free. Since it's free and public, consider adding basic rate-limiting (e.g. Vercel's built-in or a simple IP-based limiter) before sharing the link widely, or your Vercel/Google Cloud usage bill could grow faster than expected.
- **Website Test timeout**: Vercel serverless functions are capped at 60s here (see `vercel.json`). Very heavy or slow sites may time out — that's a Vercel plan limit, not a bug.
- **App Test takes minutes, not seconds**: Robo tests genuinely take 3–6 minutes on a real device. The frontend polls `/api/test-app-status` every 8 seconds until it's done — this is expected, not a hang.
- **API Test collection format**: expects a Postman Collection v2.1 JSON export (`item` array with nested `request` objects). OpenAPI/Swagger files aren't parsed by this version.

## Project structure

```
droptest/
├── public/
│   └── index.html          # the landing page + drop zones + live report UI
├── api/
│   ├── test-website.js     # Playwright test runner
│   ├── test-api.js         # API test runner (Gherkin-style, axios)
│   ├── test-app.js         # starts a Firebase Test Lab Robo run
│   └── test-app-status.js  # polled by the frontend until the Robo run finishes
├── package.json
└── vercel.json
```
