# Real account data: Gmail and Drive

The workspace no longer loads sample stores, storage totals, recommendations,
notifications or simulated assistant actions. Profile data is from the verified
Guardrail account. Registered devices, capacity and selected-folder results come
from the existing owner-authenticated database/companion APIs.

Google sign-in proves identity; it does not grant Gmail or Drive access. A separate
read-only OAuth connection now authorizes the **same verified registered email**.
Choosing another Google email fails. A linked Google subject must also match.

## Local setup (Google Cloud and VS Code)

1. Select the existing sign-in project at https://console.cloud.google.com/.
2. APIs & Services → Library → enable **Gmail API** and **Google Drive API**.
3. Google Auth Platform → Clients → open the existing Web application client.
4. Add this **Authorized redirect URI**, then Save:
   `http://localhost:4000/api/v1/google-storage/callback`.
   Keep the existing authorized JavaScript origin `http://localhost:3000`.
5. Data Access → Add or remove scopes → add:
   - `https://www.googleapis.com/auth/gmail.metadata`
   - `https://www.googleapis.com/auth/drive.metadata.readonly`
   The connection also requests `openid` and `email` to verify account identity.
6. Audience → Test users → add the Gmail address registered with Guardrail.
7. Clients → your client → create/copy a new client secret. A previously shared
   secret should be replaced. This is an OAuth client secret, **not** a Gmail
   password or SMTP App Password.
8. In VS Code open `backend/.env` and set:

   ```dotenv
   GOOGLE_CLIENT_ID=your_existing_web_client_id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your_current_private_web_client_secret
   GOOGLE_STORAGE_REDIRECT_URI=http://localhost:4000/api/v1/google-storage/callback
   GOOGLE_TOKEN_ENCRYPTION_KEY=64_random_hex_characters
   ```

   The local callback and a securely generated encryption key were added during
   implementation. Preserve that key; changing it makes existing encrypted Google
   credentials unreadable, requiring reconnect. Never commit `.env` or print keys.
   For a new environment generate the key using
   `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
   Use a distinct key from JWT signing. Store production keys in secret management.
9. Restart `npm run dev` in `backend` after changing `.env`. Keep PostgreSQL running.
   The additive `20261115000100_add_google_storage` migration is already applied
   locally. New environments run `npm run db:generate` and `npm run db:deploy`.
10. Sign in on `http://localhost:3000`, open **Connections & Devices**, click
    **Connect Google account**, choose the same registered email and approve the
    requested read-only permissions. Return to Guardrail and refresh account data.

Google restricts these metadata scopes. Local testing uses approved test users;
public deployment may require Google verification/security assessment. Testing
authorizations can expire under Google's testing rules; reconnect if needed.
Do not claim public launch readiness from local OAuth tests.

## Data shown and limits

- Account quota and Drive usage are Google's `about.storageQuota` values. A missing
  limit or size is **unavailable**, not zero. No Gmail/Photos usage breakdown is
  inferred by subtracting Drive from total usage.
- On explicit refresh or opening a source view: up to **50 Gmail messages**
  (subject, Google size estimate, received timestamp) and **100 recently modified
  non-trashed Drive items** (name, type, size if supplied, modified timestamp).
  More pages/incomplete search are labeled partial. This is not a mailbox-wide
  scan, duplicate detector, whole-account large-file search or cleanup analysis.
- Gmail metadata scope cannot use Gmail search `q`. Metadata reads request only
  the fields the workspace shows. Write scopes are requested through Trash actions.
- Cleanup Review considers the retrieved records regardless of size. It flags
  possible Drive copies and newsletter subject matches for review, and previews
  Drive folders and Gmail labels. Organization, execution,
  protection, restore, AI generation and notification/activity feeds are explicitly
  unavailable rather than simulated. Device folder scans remain usable separately.
- Provider metadata remains in component memory, not local/session storage or a
  server content index. Refresh starts new provider reads. Google may report
  delayed quota values. Network/provider failures show unavailable data.

## Security and API

Add `https://www.googleapis.com/auth/drive` and
`https://www.googleapis.com/auth/gmail.modify` in Google Auth Platform → Data Access
to support the Trash actions. These scopes allow Google content changes. When an
authorized user clicks Move to Trash, GuardRail moves that selection in batches.
For Drive items it checks ownership and Google’s `canTrash` permission. If the
connection lacks write access, the user can choose to review Google permissions.
Return to Cleanup Review and submit your selection after granting access. The **Trash**
panel reads each provider’s Trash. **Load more** in Cleanup Review and Trash
continues through each provider’s results when another page is available.

In Trash, select the Gmail messages or Drive items and confirm **Delete permanently**.
Gmail requires the additional scope `https://mail.google.com/`. Add it in
Google Auth Platform → Data Access for the GuardRail project. Drive uses the existing
`drive` scope. If a scope is missing, the user can grant it from the Trash section.
The callback checks that the saved authorization can obtain the requested scope and
returns to Cleanup Review. Select the items again after consent. The app never
replays a deletion after authorization.

`POST /api/v1/google-storage/:source/trash/delete` takes selected IDs for Gmail or
Drive. It verifies that each item is in Trash before deleting it from Google. Drive
also requires ownership and `canDelete`. Deleting a Drive folder also deletes the
descendants the user owns. Restore remains available through Google.

`POST /api/v1/google-storage/start`: authenticated Bearer + configured Origin;
accepts optional Trash permission flags in the JSON body. Generates PKCE, nonce and
five-minute random state. A same-site
HttpOnly callback cookie binds the request to the browser; DB state binds it to
the verified owner. Callback claim is single use and final save is serialized
against disconnect with an owner lock. Late callbacks cannot undo disconnect.

`GET /api/v1/google-storage/callback`: verifies cookie/state, code exchange,
signature/audience/nonce and exact verified registered identity. Fixed frontend
redirects contain only fixed connection or consent outcomes. No callback query
string enters application access logs (also case-insensitive/trailing-slash routes).
Configure upstream proxy logs to redact OAuth callback queries in production too.

`GET /api/v1/google-storage`: owner Bearer read; no query parameters. Returns
configuration/connection status and bounded live metadata. No provider credentials
are returned. A disconnected/replaced connection is rechecked before returning data.

`DELETE /api/v1/google-storage`: owner Bearer + Origin; deletes the local credential
and outstanding authorization attempts. This removes Guardrail's ability to refresh
Google data; revoke the grant itself under Google Account → Third-party connections
if desired. An already sent Google read cannot be recalled, but late results are
discarded. User/account deletion cascades authorization rows.

All endpoints are no-store and rate limited. Refresh tokens and temporary PKCE
verifiers use AES-256-GCM with per-owner authenticated data and random IVs. Only
encrypted refresh authorization is retained; never user content. Production needs
HTTPS, trusted reverse-proxy configuration and shared rate limiting as appropriate.

## Verification

`npm test` covers encryption/tampering/owner binding, wrong Google identities and
quota parsing. `npm run test:registration` applies all migrations to a temporary
database and tests real HTTP authorization, browser state, wrong email/replay,
metadata mapping, cross-owner isolation and disconnect races. Google network/OAuth
responses in these tests are fixtures; they never contact a personal mailbox.
Browser tests assert only owner/provider results appear, legacy demo data is ignored,
and device CRUD/pairing/reporting continue working.

Official references:
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list
- https://developers.google.com/workspace/drive/api/reference/rest/v3/about
