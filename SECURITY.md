# Security notes

This repository is public by design. Do not commit credentials, employee access keys, admin keys, database passwords, API secret keys, private certificates, or production data.

## Current prototype status

- No production credentials are included in this repository.
- The chief-physician login is intentionally disabled until server-side authentication is implemented.
- Browser `localStorage` is user-controlled and local to one browser. It must not be treated as an authorization system or a shared database.
- The visible admin UI is a prototype, not a security boundary. Hiding a button or checking a value in frontend JavaScript does not protect data.

## Before production

- Verify users and roles on a trusted server.
- Store secrets in the backend provider's secret manager / environment settings, never in the public frontend bundle.
- Store only password/key hashes where possible; use short-lived, revocable access credentials.
- Enforce date eligibility, one-claim-per-user-per-day, and archive permissions in the database or backend.
- Enable row-level access policies for all exposed tables and test them with separate employee/admin accounts.
- Do not use patient information or other special-category personal data in this application.

If a secret is ever committed to Git, removing it in a later commit does not erase it from Git history. Revoke/rotate it immediately and clean history where appropriate.
