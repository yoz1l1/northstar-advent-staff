# Security notes

This repository is public by design. It contains the Northstar frontend/backend source and schema, but must never contain live credentials.

## Supabase backend

The Northstar database tables use RLS with public-role table privileges revoked. Only the server-side Edge Function uses the Supabase service-role credential. The Edge Function implements its own key/session authorization; the browser never receives the service-role secret.

- Chief and employee access keys are stored as PBKDF2 hashes with per-key salts.
- Session tokens are random and only their SHA-256 hashes are stored in the database.
- Employee access keys do not expire automatically; they remain valid until the chief revokes or replaces them.
- A session expires after 12 hours. This is separate from the lifetime of the employee's access key.
- Revoking a staff code invalidates its stored password hash, disables the staff profile, and deletes active sessions while retaining prize history.
- Generating a new code for a revoked nickname reactivates that staff profile with a newly generated credential.
- One prize claim per employee per calendar day is enforced by a database unique constraint.
- The backend checks calendar eligibility using the Europe/Berlin date.
- The chief-only archive and staff/key management actions require an authenticated chief session.

## Never commit

Do not commit:
- Chief access key or employee access keys.
- Supabase secret/service-role API keys.
- Session tokens, passwords, database passwords, private certificates, or production data.
- Any patient or other sensitive medical information.

The Supabase publishable key is designed for browser use, but it does not replace RLS or server-side authorization.

## Current limitations

The backend is deployed to Supabase. The visual website still needs its frontend login/calendar/admin screens connected to the Northstar Edge Function before employees can use the live service. Do not use the local browser-storage prototype for real employee access or production records.

If a secret is ever committed to Git, removing it in a later commit does not erase it from Git history. Revoke/rotate it immediately and clean history where appropriate.
