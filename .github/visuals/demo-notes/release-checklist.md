**1.2 ships** once the token fix lands.

## Steps

- [x] token expiry: valid through its last second
- [ ] rotate the signing key once the audit lands
- [ ] bump the version in `package.json`

## Waiting on

| who | what | since |
|---|---|---|
| ops | `/login` times out after 5 s | Mon |
| audit | sign-off on `auth/token.js` | Wed |

> Do not tag before the audit signs off.

```bash
npm test && npm version minor
```
