---
name: expiry-inclusive
description: Token expiry is inclusive, so a token is valid through its exp second
metadata:
  type: project
---

`isValid` in `auth/token.js` must accept a token at exactly its `exp` second.

**Why:** the login service issues tokens with `exp` as the last valid second.

**How to apply:** compare with `<=`, never `<`.
