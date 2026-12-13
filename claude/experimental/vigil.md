# Vigil (stale facts)

Warns when a fact in the chat may be stale, so a volatile fact is re-checked before it is claimed or acted on.

- Before you claim or act on a volatile fact, re-check it, or say how old it is. Volatile kinds: git and remote state (HEAD, branches, remotes, dirty tree), pull requests and CI, tickets, cloud resources, people's replies, peer sessions and sign-ins. A line in a prompt or tool reply that starts with `vigil:` names a fact that changed or aged since you read it: re-check that fact first.
  - After a `vigil: Blocked:` line, or any other `vigil:` line you acted on, add one italic line naming the fact and what you did at the end of the reply, right above **Next:** if it has one, such as `*vigil: blocked the commit, release/1.12 got new commits since 04:57; re-read with git log, then committed.*`
  - Outside state the user states, old or short ("CI is green", "it's merged"): check it before you act on it.
  - Facts from training data about APIs, versions and prices: treat them as possibly out of date, and check the current docs or the installed version when the answer matters.
