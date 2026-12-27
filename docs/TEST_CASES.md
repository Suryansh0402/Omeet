# OMeet regression and acceptance tests

Use the [API contracts](API_CONTRACTS.md) for expected payloads and the [schema](DATABASE_SCHEMA.md) for persistent state. Run the automated suite from the repository root after installing backend dependencies.

    npm --prefix backend run build
    npm --prefix backend test

The Node test runner discovers test files automatically. Tests use ephemeral HTTP ports, query doubles and a stub Google verifier. The rollback case deliberately logs a simulated error. CI builds the backend before invoking the same suite.

## Automated coverage

| Cases | What must pass |
| --- | --- |
| Google identity and personal chat in auth.test.cjs | Reject missing, invalid and unverified credentials before account access. Resolve the verified subject on success. Require a session, conversation membership and an administrator role for member management. |
| ORG-01 to ORG-04 | Reject blank name or owner title. Successful creation commits the owner and default channels. Failure during second-channel creation requests a rollback and releases the client. |
| INV-01 and INV-02 | Reject missing responder and unsupported invitation decisions before database queries. |
| MEET-01 and MEET-02 | Reject whitespace and non-text join codes. |
| SOC-01 and SOC-02 | Reject missing sender and self-directed friend requests. |

## Repeatable staging acceptance suite

Use a disposable database branch and a frontend/backend pair configured for it. Start from an empty staging baseline. Use three dedicated Google test accounts in separate browser profiles: A owns the organization, B joins it, and C remains outside. Prefix organization, group and meeting names with a fresh run ID. Run the cases in order. For an isolated rerun, recreate the prerequisite in the second column. Retain the same accounts across a single run. Restore the staging baseline or discard the disposable branch afterward.

| ID | Setup and action | Required outcome |
| --- | --- | --- |
| UI-01 | Signed out, open a protected meeting URL with query and fragment. Complete Google login and onboarding as A. | Login opens first. Successful onboarding returns to the original URL with query and fragment intact. Refresh retains the signed-in account. |
| UI-02 | A has claimed a username. Onboard B using that username, then choose a unique one. | Collision is shown, B stays on the form and can retry. Saving the unique name creates one completed profile. |
| ORG-05 | A creates a named organization with a job title. Reload its dashboard, hierarchy and channels. | The organization survives reload. A appears once as owner, employee count is one, and general and random are available. |
| INV-03 | A invites B with a role and manager. Check both notification drawers. B accepts, then revisits the invitation link. | Both users see the same decision. B appears once under the selected manager. Reopening the link creates no duplicate membership. |
| INV-04 | Invite C and have C decline. Refresh A and C. | Both invitation histories show the decision. C has no active membership in the organization. |
| SEARCH-01 | Search using B's unique username from A's dashboard and open the result. | The result and public profile refer to B. B's active organization is shown. An unmatched query gives a clear empty state. |
| SOC-03 | A sends B a friend request. B accepts. Both refresh and open their direct chat twice. | Both lists show the friendship. Both users reach the same conversation, with no duplicate thread. |
| CHAT-01 | A sends B 25 numbered messages. B opens the chat and loads older messages. | Latest page contains 20 messages; loading older messages yields all 25 exactly once, in order. Reopening clears the unread indicator. |
| CHAT-02 | A creates a personal group with B. B opens group details. A adds an eligible friend after establishing a friendship with C. C leaves. | Owner and member roles are correct. Only administrators see member management. The roster reflects each change after refresh. C loses access after leaving. |
| CHAT-03 | A and B exchange messages in the organization's general channel. Open the channel in both browser profiles, then check the personal conversation list. | Both members see the same messages in the channel. Organization messages do not appear in personal chat. |
| MEET-03 | A creates an organization meeting and invites B. Inspect participants before B responds, after acceptance, and after B joins. | Invitation status and participation are distinct. The invite alone does not add B as a participant. On joining, B appears once. |
| MEET-04 | A creates a public meeting. B joins by its short code, leaves, and rejoins. A ends the meeting. Try joining again. | Both browsers show the same room. Participant state follows join and leave. An ended meeting rejects further joins. |
| AUTH-03 | With personal chat open, A signs out. Open the protected link again. Repeat with a fixture session expired in staging. | Logout returns A to sign-in. Expired credentials cannot load chats. Signing in again restores access to A's conversations. |
| UI-03 | On a narrow mobile viewport and desktop, use the login switcher, dashboard navigation and primary chat controls with keyboard navigation. Repeat sign-in with reduced motion enabled. | Controls remain reachable, focus is visible, content fits the viewport, and the sign-in entrance animation honors reduced motion. |

## Recording results

For each run, record commit, environment, run ID, date, browser and tester. For each case, record Pass, Fail, Blocked or Not run, actual outcome and evidence or issue link. Redact credentials and personal data. A passing automated test establishes only its stated assertions. Record staging acceptance outcomes separately.

| Date | Environment | Automated | Staging acceptance |
| --- | --- | --- | --- |
| 2026-12-27 | Local Windows, working tree | 12 passed | 14 not run |

### Local PostgreSQL and preview checks, 2026-12-27

Working tree based on commit 3485245. Both builds passed, and the automated suite passed 12/12. The preview served three routes and all 30 compiled assets byte-for-byte. The database-backed smoke runner passed organization creation with owner and default channels, two-member group chat with 25 ordered messages across a 20-message page boundary, and session revocation on logout. These checks cover API portions of ORG-05, CHAT-01 and AUTH-03. All 14 full browser acceptance scenarios are pending. Browser discovery returned zero available browsers.

To repeat the database smoke test from the repository root in PowerShell, first build the backend. Use an available local port 55439. The runner creates a disposable cluster and two fixture users and shuts it down after verification.

    npm install --prefix "$env:TEMP/omeet-qa-postgres" embedded-postgres@19.0.0-beta.20
    $env:NODE_PATH = "$env:TEMP/omeet-qa-postgres/node_modules"
    node backend/qa/postgres-smoke.cjs

## Conference browser integration test

Build both projects and point the QA frontend build at http://localhost:5000. Run backend/qa/conference-smoke.cjs with embedded-postgres and playwright-core available through NODE_PATH and Edge installed (QA_BROWSER can select another installed Chromium channel). Use free local ports 5000 and 55438. The runner uses an isolated PostgreSQL cluster and independent browser sessions with synthetic devices. It verifies anonymous lobby rejection, restricted access, host-only ending, bidirectional inbound audio and decoded video, real microphone mute, cross-browser chat, meeting closure and rejected re-entry. It does not exercise TURN traversal, physical devices or screen-picker interaction.
