# Firestore Security Validation Spec

## 1. Data Invariants
- **Authentication**: All writes and reads for `/users/{userId}/downloads/{downloadId}` must be bound to the authenticated user whose `request.auth.uid` matches the `{userId}` wildcard.
- **Immutability**: Once created, a log of download items cannot be mutated (updated) by clients.
- **Id Integrity**: Document IDs must be valid.
- **Type Safety**: All fields must enforce strict typing. No shadow fields are allowed on creation, validated via complete set key checks.

## 2. Attacker Payloads (The "Dirty Dozen" Attempted Violations)
The following payloads must trigger `PERMISSION_DENIED`:
1. **Unauthenticated Read**: Reading user download history without being logged in.
2. **Identity Spoofing on Read**: Authenticated as user A, but reading `/users/user-B/downloads/*`.
3. **Identity Spoofing on Create**: Authenticated as user A, but creating `/users/user-B/downloads/*`.
4. **Forged `userId` Attribute**: Authenticated as user A, writing to `/users/user-A/downloads/doc-1` but setting `"userId": "user-B"`.
5. **Unauthorized Update**: Attempting to update an existing download log (e.g. changing format payload).
6. **Malicious ID injection**: Attempting to create a download log where `{downloadId}` is a 1.5KB string containing control characters.
7. **Bypass Verification**: In environments requiring verified emails (if checked), attempting to write with `email_verified: false` (if strict check is active).
8. **Malicious Payload Size**: Overloading the `label` parameter with 1MB of garbage text.
9. **Shadow Fields**: Creating a doc with unrecognized fields or keys e.g. adding `isAdmin: true` in the download document payload.
10. **Missing Required Fields**: Creating a download record lacking a `timestamp` field.
11. **Type Mismatch (epoch timestamp)**: Setting `timestamp` to string or boolean value.
12. **Foreign Delete**: Authenticated as user A, deleting `/users/user-B/downloads/doc-1`.
