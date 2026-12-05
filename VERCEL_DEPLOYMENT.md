# Deploying Locomotive on Vercel

The Vite client is deployed as static files from `public/`. The root Express app in `index.ts` runs as a Vercel Function, handles `/api` requests, and sends the SPA HTML for client-side routes. The app does not require an always-running server.

## Before the first deployment

1. Run `supabase/migrations/20261205000000_wallet_auth_challenges.sql` in the Supabase SQL Editor. The `wallet_auth_challenges` table is required so wallet login works when challenge and verification requests land on different serverless instances. The same table is also included in `supabase/schema.sql` for fresh Supabase projects.
2. Import this repository into Vercel. The included `vercel.json` selects the Express preset and runs `npm run build:vercel`, which builds the Vite client and stages its output in `public/` for Vercel's CDN.
3. Add the environment variables below to Vercel for Production and Preview as appropriate.
4. Deploy a Preview and verify wallet sign-in, storefront browsing, checkout/payment callbacks, shipping, support messages and attachments, admin collection image uploads, and mockup generation before moving the production domain.

## Environment variables

Set these in Vercel Project Settings → Environment Variables. Use the same values currently configured in Render, unless a value is specific to a deployment URL.

Required for the application:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-only; never use a `VITE_` prefix)
- `AUTH_SESSION_SECRET` (use a strong random secret)
- `ADMIN_WALLET_ADDRESS`

Feature-dependent variables to copy if the feature is in use:

- `PUBLIC_APP_URL` (set to the production URL for payment redirects)
- `SUPABASE_UPLOADS_BUCKET` (optional; defaults to `uploads`)
- `DOGEMEATPAY_API_BASE_URL`, `DOGEMEATPAY_API_KEY`, `DOGEMEATPAY_PAYOUT_WALLET`, `DOGEMEATPAY_WEBHOOK_SECRET`
- `REDSPEED_API_BASE_URL`, `REDSPEED_API_KEY` or `REDSPEED_SECRET_KEY`, `REDSPEED_DEFAULT_PAYMENT_TYPE`, `REDSPEED_DEFAULT_WEIGHT`, `REDSPEED_PICKUP_TYPE`, `REDSPEED_MAX_RETRIES`, `REDSPEED_REQUEST_TIMEOUT_MS`, `REDSPEED_FX_BUFFER_PERCENT`, `REDSPEED_FX_NGN_PER_USD`, `REDSPEED_SENDER_NAME`, `REDSPEED_SENDER_PHONE`, `REDSPEED_SENDER_ADDRESS`, `REDSPEED_SENDER_CITY`, `REDSPEED_SENDER_TOWN_ID`, `REDSPEED_DISABLE_PICKUP`
- `GROK_API_KEY`
- `DESIGN_SERVICE_WHATSAPP_URL` or `DESIGN_SERVICE_WHATSAPP_NUMBER`, and optionally `DESIGN_SERVICE_WHATSAPP_MESSAGE`

The public browser variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` must be set at build time too. Vercel's default `NODE_ENV` is production; do not set it to development.

## Upload behavior

Admin collection images and support attachments are authorized by the Express API, then the browser uploads each file directly to Supabase Storage using a short-lived signed upload URL. This avoids Vercel's 4.5 MB Function request/response body limit. The Supabase anon key is used only to exercise the signed upload; the service-role key stays on the server.

The generic admin upload endpoint retains the 50 MB limit configured for the `uploads` bucket. Support attachments remain limited to 5 MB. Confirm the buckets and limits in Supabase Storage before launch.

## Notes

- Update the payment provider's webhook/return URL configuration to the production Vercel domain.
- Add the Vercel production and preview domains to the Supabase project's allowed URL/origin settings where applicable.
- Keep Render available until the production domain has been switched and the Vercel deployment has passed the flow checks.
