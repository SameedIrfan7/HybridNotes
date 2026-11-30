# Cloud usage guardrails

The browser quietly permits 6 cloud attempts per rolling minute and 60 per rolling 24 hours per browser profile. Requests reserve a slot after cloud approval, immediately before sending; failures still count because the provider may have processed them. Cross-tab reservations use Web Locks. Local Gemini Nano is not limited. Cloud input is capped at 24,000 characters and output at 2,048 tokens. See src/cloud-limits.js.

These are courtesy limits, NOT a security boundary: clearing browser data or modifying the client bypasses them. No server quotas were changed by this code update.

Required production controls:
- In Google Cloud > Firebase AI Logic API > Quotas, set Generate content requests per minute per user to 6. Also set a project-wide quota appropriate for your budget.
- Verify Firebase App Check enforcement for Firebase AI Logic and configure the deployed reCAPTCHA Enterprise site key and allowed domains. Do not enable enforcement blindly before valid clients have tokens.
- A tamper-resistant daily allowance requires authenticated identities and a server-side quota store with atomic reservations; direct client calls must not bypass that server.

Official instructions: https://firebase.google.com/docs/ai-logic/quotas and https://firebase.google.com/docs/ai-logic/app-check
