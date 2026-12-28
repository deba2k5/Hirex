# Candidate sign-in with Auth0

Candidates can sign in or sign up with Auth0's hosted login page, which can offer Google and other social
logins, passwordless email or multi-factor authentication, whatever the tenant has turned on. Email and password
sign-in keeps working alongside it. Recruiters are unchanged: the platform admin, institution logins and
institution SSO (see [SSO.md](SSO.md)).

Auth0 is off until all three variables below are set. The "Continue with Auth0" button appears only then.

## How it works

1. **Start:** "Continue with Auth0" opens `/api/auth/auth0/start`, which sends the browser to Auth0. The request uses the authorization code flow with PKCE, a nonce and a single-use state that expires after 10 minutes.
2. **Callback:** Auth0 returns to `/api/auth/auth0/callback`. The server exchanges the code with the client secret and verifies the ID token's signature, issuer, audience, expiry and nonce.
3. **Match the account:**
   - An account already linked to this Auth0 user signs in.
   - Otherwise an existing **candidate** with the same email is linked, but only if Auth0 has verified that email. Their password keeps working.
   - Otherwise a new candidate account is created. It fills in year, department and enrollment number once, before the first exam.
   - Recruiter accounts are never signed in or linked this way.
4. **Hand-off:** the app receives a one-time code, valid for 2 minutes, and trades it for the usual Hirex session. Roles and every other route stay as they are.
5. **Sign out:** signing out also ends the Auth0 session, so the next person at a shared lab computer is not signed straight back in.

## Set it up

1. In the Auth0 dashboard, create an application of type **Regular Web Application**.
2. Under its settings, add:
   - **Allowed Callback URLs:** `https://hirex-navy.vercel.app/api/auth/auth0/callback` (plus `http://localhost:8787/api/auth/auth0/callback` for local development)
   - **Allowed Logout URLs:** `https://hirex-navy.vercel.app/` (plus `http://localhost:5173/` locally)
3. Under **Authentication → Database**, turn on **email verification**, or rely on social connections, which verify the email themselves. An unverified email is never linked to an existing account.
4. Set these in Vercel (Project → Settings → Environment Variables) and redeploy:

| Variable | Value |
| --- | --- |
| `AUTH0_DOMAIN` | your tenant, e.g. `hirex.eu.auth0.com` (or a custom domain) |
| `AUTH0_CLIENT_ID` | the application's Client ID |
| `AUTH0_CLIENT_SECRET` | the application's Client Secret (keep it secret) |
| `AUTH0_REDIRECT_URI` | optional: the callback URL, if the API is not served on the site's own origin |
| `APP_URL` | the site's address, e.g. `https://hirex-navy.vercel.app` (used to return to the app) |

`GET /api/auth/auth0/config` answers `{"enabled": true}` once it is on.
