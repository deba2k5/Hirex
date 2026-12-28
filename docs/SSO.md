# Enterprise single sign-on (OpenID Connect) and account recovery

## Single sign-on for recruiters

An institution can let its recruiters sign in with its own identity provider: Google Workspace, Microsoft
Entra ID, Okta, Keycloak or any other OpenID Connect provider.

### Setting it up (Institution tab → Single sign-on)

1. Register Hirex with your provider as a web application, using the **redirect URI** shown in the panel
   (`https://<api host>/api/auth/sso/callback`, or `SSO_REDIRECT_URI` if set). Request the scopes `openid
   email profile`.
2. Enter the provider's **issuer URL** (it must be `https://`, and its `/.well-known/openid-configuration`
   must name the same issuer), the **client ID** and the **client secret**. The secret is write-only: the API
   never sends it back.
3. List the institution's **email domains**. A domain can belong to one institution only, so nobody can send
   another institution's staff to their own provider.
4. Choose whether to **create recruiter logins on first sign-in** (just-in-time provisioning, which uses a
   seat), and whether to **require SSO**, which turns off password login for the institution's recruiters.

Every change is audited (`org.sso_change`). The audit entry never contains the secret.

### How sign-in works and what is checked

- The recruiter enters their email and chooses **Sign in with your institution**. The email domain picks the
  institution's configuration. **The organization never comes from a request value or a token claim.**
- The API redirects to the provider with `state`, `nonce` and PKCE (`S256`). The state is single-use and
  expires after 10 minutes.
- On return, the code is exchanged at the provider's token endpoint, and the ID token is accepted only if:
  - its signature verifies against the provider's JWKS (RS256 or ES256);
  - the issuer matches exactly;
  - the audience includes the client ID (and `azp` is the client ID when there are several audiences);
  - it has not expired (60 seconds of clock skew allowed);
  - the nonce matches;
  - `email_verified` is `true` and the email domain is on the institution's list.
- Hirex then issues its own session. The browser receives only a one-time code, valid for 2 minutes, which
  it exchanges for the session. No token is placed in a URL.

### Account linking

| Situation | Result |
|---|---|
| A recruiter already linked to this provider subject | signed in |
| A recruiter of **the same institution** with the same verified email, not yet linked | linked to the provider subject (audited `recruiter.sso_link`), then signed in |
| The email belongs to a recruiter of **another institution**, or to a candidate | **refused** (`account_conflict`); accounts are never merged across institutions or roles |
| No account, provisioning on, a seat free | a recruiter login is created (audited `recruiter.sso_provision`) |
| No account, provisioning off | refused (`not_provisioned`); the placement cell adds them first |

### Logout, recovery and removal

- **Logout:** signing out of Hirex ends the Hirex session only. It does not sign the person out of their
  identity provider, and signing out of the provider does not end an open Hirex session. That session
  expires after 7 days.
- **Recovery:** SSO recruiters recover access through their own provider. Password reset is for password
  logins only. A recruiter created by SSO has no password.
- **Removal:** removing a recruiter in the Institution tab signs them out at once (the existing check on every
  console request). Their email is also put on the institution's removed list, so provisioning does not
  recreate the login. Adding them back by hand takes them off the list.
- **Password login:** this stays available unless the institution chooses **Require single sign-on**. Then the
  institution's recruiters get `403 sso_required` from the password login. The platform admin login is not
  affected.
- **SCIM** (automatic provisioning and deprovisioning from the provider) is not included. It is a follow-up
  if a pilot needs it.

## Email verification and password reset

- New candidate accounts get a confirmation link. It is single-use and valid for 24 hours, with only a
  SHA-256 hash stored. The account works at once, and a banner reminds the candidate to confirm, with **Send
  it again** (at most 3 an hour). Accounts created before this feature count as verified.
- **Forgot your password?** on both sign-in pages asks for the email. The reply is the same whether or not an
  account exists, and whether or not a rate limit was hit (10 requests an hour per IP, 3 per email, 3 tokens an
  hour per account). The email is sent in the background, so timing does not give the answer away either.
- The reset link is single-use and valid for 30 minutes. Setting a new password retires every other reset
  link, audits `account.password_reset`, and emails a "your password was changed" notice. It changes only the
  password: profile, exam attempts (including one in progress), results and reports are kept.
- Links point at `APP_URL`, so set it to the public address of the web app.
