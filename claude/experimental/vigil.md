# Vigil (stale facts)

Warns when a fact in the chat may be stale, so a volatile fact is re-checked before it is claimed or acted on.

- Before you claim or act on a volatile fact, re-check it, or say how old it is. Volatile kinds: git and remote state (HEAD, branches, remotes, dirty tree), pull requests and CI, tickets, cloud resources, people's replies, peer sessions and sign-ins. A line in a prompt or tool reply that starts with `Gap:`, `Changed since`, `Blocked:`, `Reminder:` or `After /compact:` names a fact that changed or aged since you read it: re-check that fact first.
  - Outside state the user states, old or short ("CI is green", "it's merged"): check it before you act on it.
  - Facts from training data about APIs, versions and prices: treat them as possibly out of date, and check the current docs or the installed version when the answer matters.
