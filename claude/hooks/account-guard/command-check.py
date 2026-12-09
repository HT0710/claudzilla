#!/usr/bin/env python3
"""Claude Code PreToolUse check (Bash), run by guard.sh: every git command names its repository by full path
and the account it acts as. Owner's rule of 2026-11-23, "at any cost, with or without rtk".

Each git call at a command's head (after `&&`, `;`, `|`, `(`, `$(`, a line break, variable assignments, `rtk` or
`rtk proxy`) must carry, before its subcommand:
  -C <absolute path>                  the repository, never the shell's current folder
  -c user.name=<login> -c user.email=<email>
                                      the row of the identity table (CLAUDZILLA_GIT_IDENTITIES, default
                                      ~/.config/claudzilla/git-identities) for that repository's remote, or its claudzilla.env;
                                      for a folder with neither, any row of the table.
A read-only call (status, log, diff, fetch, a branch listing, a config read and the like; read_only() below)
needs neither: it cannot commit or act as an account (owner's rule of 2026-12-03).
A push to main, master, develop or test is refused: the owner merges into those (owner's rule of 2026-12-07).

Each gh call that can write (owner's rule of 2026-12-07, after Claude merged PRs with a bare `gh pr merge` as gh's
active account) must name its repository with -R owner/repo (or an api path repos/owner/repo) and its account with
GH_TOKEN="$(gh auth token --user <login>)", the login the table names for that owner. A merge, an account switch
or a repository delete is refused whatever it names: the owner runs those. A read-only gh call (a view, a list, an
api GET; gh_reads_only() below) needs neither, like a read-only git call. A passing gh write prints the account it
acts as on stdout, for guard.sh to show the user.
Refusal: exit 2 with the reason and the command written right. Bad input passes (exit 0): guard.sh is the
fallback for what this cannot read, and git's own hooks (chain.sh) check every commit and push behind it.
"""

import json
import os
import re
import shlex
import subprocess
import sys

TABLE = os.environ.get("CLAUDZILLA_GIT_IDENTITIES") or os.path.expanduser("~/.config/claudzilla/git-identities")
SEPARATORS = set(";&|()\n`")
# Operators end a call and start a head; a keyword is a head only where one already is, else an ordinary argument.
HEADS = {"&&", "||", ";", "|", "(", "$(", "\n", "&", "|&", "`", "{"}
KEYWORDS = {"then", "do", "else", "!", "if", "elif", "while", "until"}
ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
# Words that run the command after them: a git call behind one is still a git call.
PREFIXES = {"rtk", "command", "exec", "env", "time", "sudo", "nohup", "timeout"}
# Options of a prefix word that take a value, which is not the command.
WRAPPER_VALUES = {"sudo": "ughCp", "env": "uCS", "time": "of", "timeout": "sk"}
GITHUB = {"github.com", "ssh.github.com", "www.github.com"}


def table_rows():
    rows = []
    try:
        with open(TABLE, encoding="utf-8") as table:
            for line in table:
                parts = line.split()
                if len(parts) >= 4 and not parts[0].startswith("#"):
                    rows.append({"env": parts[0], "prefix": parts[1].lower(), "email": parts[2], "login": parts[3]})
    except OSError:
        pass
    return rows


def where(url):
    """host/path of a remote URL, as chain.sh's where(): lower case, no scheme, user or port; ssh aliases resolved."""
    url = url.lower()
    ssh_form = True
    scheme = re.match(r"^([a-z][a-z0-9+.-]*)://", url)
    if scheme:
        ssh_form = scheme.group(1) in ("ssh", "git+ssh", "ssh+git")
        rest = url[scheme.end():]
        host, _, path = rest.partition("/")
    elif re.match(r"^[^/:]+:", url):
        host, _, path = url.partition(":")
    else:
        return url
    host = host.rsplit("@", 1)[-1].split(":", 1)[0]
    if host in GITHUB:
        host = "github.com"
    elif ssh_form:
        resolved = subprocess.run(["ssh", "-G", host], check=False, capture_output=True, text=True).stdout
        name = next((line.split()[1].lower() for line in resolved.splitlines() if line.startswith("hostname ")), "")
        host = "github.com" if name in GITHUB else (name or host)
    return f"{host}/{path.lstrip('/')}"


def git_out(repo, *args):
    done = subprocess.run(["git", "-C", repo, *args], check=False, capture_output=True, text=True,
                          env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    return done.stdout.strip() if done.returncode == 0 else ""


def account_for(repo, rows):
    """The table row the repository's remotes (or claudzilla.env) name, or None when they name none."""
    for url in sorted(set(git_out(repo, "remote", "-v").split()[1::3])):
        place = where(url)
        row = next((row for row in rows if place.startswith(row["prefix"] + "/")), None)
        if row:
            return row
    marked = git_out(repo, "config", "--get", "claudzilla.env")
    return next((row for row in rows if row["env"] == marked), None) if marked else None


HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n(.*?)^[ \t]*\2[ \t]*$", re.DOTALL | re.MULTILINE)


def without_heredoc_bodies(command):
    """The command with each here-document's body taken out: it is data, not commands. An unquoted body still runs
    its $(...) and `...`, so those are kept, each on a line of its own."""
    def body(match):
        quoted, text = match.group(1), match.group(3)
        kept = "" if quoted else "\n".join(re.findall(r"\$\([^\n]*|`[^`\n]*`", text))
        return match.group(0)[: match.start(3) - match.start(0)] + kept + "\n"
    return HEREDOC.sub(body, command)


def is_separator_run(token):
    """A run of separators read as one token (a blank line, `;\n`, `)|`): a command starts after it."""
    return bool(token) and set(token) <= SEPARATORS and bool(set(token) - {")"})


# An unquoted NAME=$(...) would split into words and hide the command after it, so it is read as if quoted.
UNQUOTED_SUBSTITUTION = re.compile(r"(?<![\w\"'=])([A-Za-z_][A-Za-z0-9_]*)=\$\(([^()\"'`]*)\)")


def substitutions(text):
    """The inner text of each $(...) and `...` that runs: not in single quotes, not backslash-escaped."""
    found, index, quote = [], 0, None
    while index < len(text):
        char = text[index]
        if char == "\\" and quote != "'":
            index += 2
            continue
        if quote == "'":
            quote = None if char == "'" else quote
        elif char == "'" and quote is None:
            quote = "'"
        elif char == '"':
            quote = None if quote == '"' else '"'
        elif text.startswith("$(", index):
            depth, end = 1, index + 2
            while end < len(text) and depth:
                depth += (text[end] == "(") - (text[end] == ")")
                end += 1
            found.append(text[index + 2:end - 1 if depth == 0 else end])
            index = end
            continue
        elif char == "`":
            end = text.find("`", index + 1)
            end = len(text) if end < 0 else end
            found.append(text[index + 1:end])
            index = end
        index += 1
    return found


def calls_of(command, program):
    """(assignments, arguments) of each call of `program` at a command's head; an absolute path to it counts too."""
    command = UNQUOTED_SUBSTITUTION.sub(r'\1="$(\2)"', without_heredoc_bodies(command))
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n`")
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    tokens = list(lexer)
    calls, head, assignments = [], True, []
    # A substitution inside a quoted word is a command of its own: "$(git …)", "`git …`".
    for inner in substitutions(command):
        calls.extend(calls_of(inner, program))
    wrapper, takes_value = None, False
    for index, token in enumerate(tokens):
        if token in HEADS or token.endswith("$(") or is_separator_run(token):
            head, assignments, wrapper, takes_value = True, [], None, False
            continue
        if not head:
            continue
        if token in KEYWORDS:
            assignments, wrapper, takes_value = [], None, False
            continue
        if ASSIGNMENT.match(token):
            assignments.append(token)
            continue
        if takes_value:
            takes_value = False
            continue
        if wrapper and token.startswith("-"):
            takes_value = len(token) == 2 and token[1] in WRAPPER_VALUES.get(wrapper, "")
            continue
        if wrapper == "timeout":
            wrapper = None  # the duration
            continue
        wrapper = None
        if token in PREFIXES or (token == "proxy" and index and tokens[index - 1] == "rtk"):
            wrapper = token
            continue
        if token == program or (token.startswith("/") and token.rsplit("/", 1)[-1] == program):
            end = next((later for later in range(index + 1, len(tokens)) if tokens[later] in HEADS), len(tokens))
            calls.append((assignments, tokens[index + 1:end]))
        head, assignments = False, []
    return calls


def git_calls(command):
    """The argument list of each git call at a command's head."""
    return [arguments for _, arguments in calls_of(command, "git")]


def options_of(arguments):
    """The -C path and the -c settings given before the subcommand."""
    path, settings, index = None, {}, 0
    while index < len(arguments) and arguments[index].startswith("-"):
        option = arguments[index]
        value = arguments[index + 1] if index + 1 < len(arguments) else ""
        if option == "-C":
            path, index = value, index + 2
        elif option == "-c":
            key, _, setting = value.partition("=")
            settings[key.lower()], index = setting, index + 2
        elif option.startswith(("-C", "-c")):
            return None, {}  # glued forms are not written by this rule
        else:
            index += 1
    return path, settings


def without_place_and_account(arguments):
    """The arguments less the -C and user.name/user.email settings before the subcommand."""
    rest, index = [], 0
    while index < len(arguments) and arguments[index].startswith("-"):
        option, value = arguments[index], arguments[index + 1] if index + 1 < len(arguments) else ""
        if option == "-C" or (option == "-c" and value.lower().split("=", 1)[0] in ("user.name", "user.email")):
            index += 2
        elif option == "-c":
            rest += [option, value]
            index += 2
        else:
            rest.append(option)
            index += 1
    return rest + arguments[index:]


def written_right(path, row, arguments):
    rest = without_place_and_account(arguments)
    shown = " ".join(shlex.quote(word) for word in rest)
    return f"git -C {shlex.quote(path or '/absolute/path/to/repo')} -c user.name={row['login']} -c user.email={row['email']} {shown}"


def session_account(event, rows):
    """The account of the session's own repository, the hint for a folder that names none; None when it names none."""
    # A clean room is a remote-less copy of the session's repository, so its account is the likely one.
    # No fallback to the table's first row: that guess can hint a client's account for personal work.
    for folder in (os.environ.get("CLAUDE_PROJECT_DIR"), event.get("cwd")):
        row = account_for(folder, rows) if folder and os.path.isdir(folder) else None
        if row:
            return row
    return None


VALUE_OPTIONS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"}
READ_ONLY = {"status", "log", "show", "diff", "rev-parse", "ls-files", "ls-tree", "ls-remote", "cat-file", "describe",
             "blame", "annotate", "grep", "shortlog", "rev-list", "merge-base", "for-each-ref", "show-ref",
             "show-branch", "name-rev", "check-ignore", "check-attr", "check-ref-format", "var", "help", "version",
             "count-objects", "diff-tree", "diff-files", "diff-index", "whatchanged", "cherry", "range-diff",
             "verify-commit", "verify-tag",
             # fetch only reads the remote and moves remote-tracking refs; credential.sh picks the table's account.
             "fetch"}
LISTING = {"-l", "--list", "--show-current"}
LISTING_VALUES = {"--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--format", "--sort"}
BRANCH_WRITES = {"-d", "-D", "--delete", "-m", "-M", "--move", "-c", "-C", "--copy", "-u", "--set-upstream-to",
                 "--unset-upstream", "--edit-description", "-f", "--force", "-t", "--track", "--no-track",
                 "--create-reflog", "--recurse-submodules"}
TAG_WRITES = {"-a", "--annotate", "-s", "--sign", "-u", "--local-user", "-f", "--force", "-d", "--delete", "-m",
              "--message", "-F", "--file", "-e", "--edit", "--create-reflog"}
CONFIG_READS = {"--get", "--get-all", "--get-regexp", "--get-urlmatch", "--get-color", "--get-colorbool", "--list",
                "-l", "get", "list"}
CONFIG_WRITES = {"set", "unset", "--unset", "--unset-all", "--add", "--replace-all", "--edit", "-e", "edit",
                 "rename-section", "remove-section", "--rename-section", "--remove-section"}


def lists_only(rest, writes):
    """A branch or tag call that only lists: no writing option, and a listing option or nothing but options."""
    if any(word.split("=", 1)[0] in writes for word in rest):
        return False
    if set(rest) & LISTING:
        return True
    takes_value = False
    for word in rest:
        if takes_value:
            takes_value = False
        elif word in LISTING_VALUES:
            takes_value = True
        elif not word.startswith("-"):
            return False
    return True


def read_only(arguments):
    """True for a git call that only reads; anything not recognised counts as a write, so it is checked."""
    index = 0
    while index < len(arguments) and arguments[index].startswith("-"):
        index += 2 if arguments[index] in VALUE_OPTIONS else 1
    if index >= len(arguments):
        return True  # git --version, git --help
    sub, rest = arguments[index], arguments[index + 1:]
    words = set(rest)
    if sub in READ_ONLY:
        return True
    if sub == "branch":
        return lists_only(rest, BRANCH_WRITES)
    if sub == "tag":
        return lists_only(rest, TAG_WRITES)
    if sub == "remote":
        return not rest or rest[0] in ("-v", "--verbose", "get-url", "show")
    if sub == "config":
        # `git config <key>` with one name and no value reads it.
        named = [word for word in rest if not word.startswith("-")]
        return not words & CONFIG_WRITES and (bool(words & CONFIG_READS) or len(named) == 1)
    if sub == "stash":
        return bool(rest) and rest[0] in ("list", "show")
    if sub == "worktree":
        return bool(rest) and rest[0] == "list"
    if sub == "reflog":
        return not rest or rest[0] not in ("expire", "delete", "drop")
    return False


def problem(arguments, rows, event):
    if read_only(arguments):
        return None, None
    path, settings = options_of(arguments)
    if not path or not os.path.isabs(path):
        return "it does not name its repository by full path (-C /absolute/path before the subcommand)", None
    if not os.path.isdir(path):
        return f"its folder {path} does not exist", None
    row = account_for(path, rows)
    name, email = settings.get("user.name"), settings.get("user.email")
    if row:
        if (name, email) != (row["login"], row["email"]):
            return f"it does not act as {row['login']} <{row['email']}>, the {row['env']} account for this repository", row
    else:
        row = next((row for row in rows if (name, email) == (row["login"], row["email"])), None)
        if not row:
            return "it does not state an account from the identity table (-c user.name=<login> -c user.email=<email>)", session_account(event, rows)
    branch = protected_push(path, arguments)
    if branch:
        return f"it pushes to {branch}, which the owner merges into: ask the user to run it as `! <command>`", None
    return None, row


PROTECTED = {"main", "master", "develop", "test"}
PUSH_VALUE_OPTIONS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}


def protected_push(path, arguments):
    """The branch the owner merges into that this push writes ("every branch" for --all), else None."""
    rest, index = without_place_and_account(arguments), 0
    while index < len(rest) and rest[index].startswith("-"):
        index += 2 if rest[index] in VALUE_OPTIONS else 1
    if index >= len(rest) or rest[index] != "push":
        return None
    positional, skip = [], False
    for word in rest[index + 1:]:
        if skip:
            skip = False
        elif word in ("--all", "--mirror", "--branches"):
            return "every branch"
        elif word in PUSH_VALUE_OPTIONS:
            skip = True
        elif not word.startswith("-"):
            positional.append(word)
    current = git_out(path, "branch", "--show-current")
    for spec in positional[1:] or [current]:
        target = spec.lstrip("+").split(":")[-1]
        target = current if target == "HEAD" else target.removeprefix("refs/heads/")
        if target in PROTECTED:
            return target
    return None


CRITICAL_API = re.compile(r"/pulls/\d+/merge\b|/merges\b|mergePullRequest|enablePullRequestAutoMerge|mergeBranch")
AUTH_CHANGES = {"switch", "login", "logout", "refresh", "setup-git"}
# Commands that act on one repository; gh would take it from the current folder when none is named.
REPO_SCOPED = {"pr", "issue", "run", "workflow", "release", "secret", "variable", "label", "cache", "ruleset", "browse",
               "repo"}


def token_login(value):
    """The login of a `$(gh auth token --user <login>)` value for github.com, else None."""
    match = re.fullmatch(r"\$\(gh auth token((?:\s+(?:--user|-u|--hostname|-h)\s+[\w.-]+)+)\s*\)", value)
    if not match:
        return None
    words = match.group(1).split()
    options = dict(zip(words[::2], words[1::2]))
    if options.get("--hostname", options.get("-h", "github.com")) != "github.com":
        return None
    return options.get("--user") or options.get("-u")


def exported_login(command):
    """The login of the last `export GH_TOKEN="$(gh auth token --user <login>)"` in the command, else None."""
    values = re.findall(r"\bexport\s+GH_TOKEN=[\"']?(\$\([^)]*\))", without_heredoc_bodies(command))
    return token_login(values[-1]) if values else None


def repo_named(arguments):
    """The owner/repo a gh call names: -R or --repo, an api path repos/<owner>/<repo>, or gh repo's argument."""
    for index, word in enumerate(arguments):
        if word in ("-R", "--repo") and index + 1 < len(arguments):
            return arguments[index + 1]
        if word.startswith("--repo="):
            return word.split("=", 1)[1]
        if word.startswith("-R") and len(word) > 2:
            return word[2:]
    if arguments[:1] == ["api"]:
        for word in arguments[1:]:
            match = re.match(r"^/?repos/([^/\s]+)/([^/?\s]+)", api_path(word))
            if match:
                return f"{match.group(1)}/{match.group(2)}"
    if arguments[:1] == ["repo"]:
        return next((word for word in arguments[2:] if "/" in word and not word.startswith("-")), None)
    return None


# Subcommands per gh command that only read GitHub (a download or a clone writes only to this machine).
GH_READS = {"pr": {"view", "list", "status", "diff", "checks"}, "issue": {"view", "list", "status"},
            "run": {"view", "list", "watch", "download"}, "workflow": {"view", "list"},
            "release": {"view", "list", "download"}, "repo": {"view", "list", "clone"}, "label": {"list"},
            "cache": {"list"}, "secret": {"list"}, "variable": {"list", "get"}, "ruleset": {"view", "list", "check"},
            "gist": {"view", "list"}, "org": {"list"}, "extension": {"list"}, "alias": {"list"}, "config": {"get", "list"},
            "project": {"view", "list", "field-list", "item-list"}}
API_VALUE_OPTIONS = {"-X", "--method", "-H", "--header", "-f", "-F", "--field", "--raw-field", "--input", "-q", "--jq",
                     "-t", "--template", "--hostname", "-p", "--preview", "--cache"}


def api_path(word):
    """An api endpoint without a leading https://api.github.com/."""
    return re.sub(r"^https?://api\.github\.com/", "", word)


def sub_action(arguments):
    """(command, action) of a gh call: the action is the first word after the command that is not a flag or a flag's value."""
    sub, skip = (arguments[:1] or [""])[0], False
    values = API_VALUE_OPTIONS if sub == "api" else {"-R", "--repo"}
    for word in arguments[1:]:
        if skip:
            skip = False
        elif word in values:
            skip = True
        elif not word.startswith("-"):
            return sub, word
    return sub, ""


def gh_reads_only(arguments):
    """True for a gh call that cannot change anything on GitHub; anything not recognised counts as a write."""
    sub, action = sub_action(arguments)
    if sub in ("search", "status", "browse"):
        return True
    if sub != "api":
        return action in GH_READS.get(sub, ())
    if action == "graphql":
        return "mutation" not in " ".join(arguments)
    return api_method(arguments) == "GET"


def api_method(arguments):
    """The HTTP method of a gh api call, upper case."""
    method = None
    for index, word in enumerate(arguments):
        if word in ("-X", "--method") and index + 1 < len(arguments):
            method = arguments[index + 1]
        elif word.startswith("--method="):
            method = word.split("=", 1)[1]
        elif word.startswith("-X") and len(word) > 2:
            method = word[2:].removeprefix("=")
    if method:
        return method.upper()
    # A field or an input body switches gh api's default method from GET to POST.
    return "POST" if api_options(arguments) else "GET"


def api_options(arguments):
    """(option, value) of each field or --input of a gh api call, in any spelling: -f v, -fv, --field=v and the like."""
    found = []
    for index, word in enumerate(arguments):
        following = arguments[index + 1] if index + 1 < len(arguments) else ""
        for option in ("--field", "--raw-field", "--input"):
            if word == option:
                found.append((option, following))
            elif word.startswith(option + "="):
                found.append((option, word.split("=", 1)[1]))
        if word in ("-f", "-F"):
            found.append((word, following))
        elif word[:2] in ("-f", "-F") and len(word) > 2:
            found.append((word[:2], word[2:].removeprefix("=")))
    return found


def api_fields(arguments):
    """The values of the field options of a gh api call."""
    return [value for option, value in api_options(arguments) if option != "--input"]


def api_critical(arguments):
    """Why a gh api call is critical (the owner runs it) or cannot be checked, else None."""
    path = api_path(sub_action(arguments)[1])
    method, fields = api_method(arguments), api_fields(arguments)
    # A query read from a file or built by a substitution is not text that can be checked.
    if path == "graphql" and (any(option == "--input" for option, _ in api_options(arguments)) or any(
            field.startswith("query=") and (field[6:7] in ("", "@") or "$(" in field or "`" in field) for field in fields)):
        return "its graphql query is in a file, so it cannot be checked: inline it with -f query='...'"
    protected = "|".join(sorted(PROTECTED))
    query = " ".join(field for field in fields if field.startswith("query="))
    ref_write = path == "graphql" and re.search(r"\b(?:create|update|delete)Ref\b", query) and \
        re.search(rf"refs/heads/(?:{protected})\b", query)
    if method == "GET" and not ref_write:
        return None
    if (method == "DELETE" and re.fullmatch(r"/?repos/[^/]+/[^/]+/?", path)) or \
            ref_write or re.search(rf"git/refs/heads/(?:{protected})(?:[/?]|$)", path) or \
            any(field.partition("=")[::2] in [("branch", name) for name in PROTECTED] for field in fields):
        return (f"`gh api {method} {path}` here is a critical action (a repository delete or a write to a branch the "
                "owner merges into): the owner runs it, so ask the user to type it as `! <command>`")
    return None


def _wrapper_pattern(word):
    values = WRAPPER_VALUES.get(word)
    options = (rf"-[{values}]\s+\S+|" if values else "") + r"-\S+"
    return rf"{word}(?:\s+(?:{options}))*" + (r"(?:\s+[\d.]+[smhd]?)?" if word == "timeout" else "")


CALL_HEAD = (r"(?:^|[;&|(\n`]|\$\()\s*(?:(?:[A-Za-z_]\w*=(?:\"[^\"]*\"|'[^']*'|\S*)|" +
             "|".join(_wrapper_pattern(word) for word in sorted(PREFIXES)) + r")\s+)*")
GH_WORD = re.compile(CALL_HEAD + r"gh\s+(\S+)(?:\s+(\S+))?")
GIT_PUSH_WORD = re.compile(CALL_HEAD + r"git\b[^;&|\n]*\bpush\b")


def unparsable_gh_write(command):
    """True when raw text holds a gh call that is not plainly read-only; used when it cannot be tokenized."""
    for sub, action in GH_WORD.findall(command):
        if sub in ("--version", "version", "help", "--help") or (sub == "auth" and action in ("token", "status")):
            continue
        if sub != "api" and gh_reads_only([sub, action]):
            continue
        return True
    return False


def gh_problem(assignments, arguments, exported, rows):
    """(why it is refused, the login to suggest, the notice for the user) for one gh call."""
    sub, action = sub_action(arguments)
    if sub in ("", "--version", "version", "help", "--help") or (sub == "auth" and action in ("token", "status")):
        return None, None, None
    if (sub, action) in (("pr", "merge"), ("repo", "delete")) or (sub == "auth" and action in AUTH_CHANGES) or \
            (sub == "api" and CRITICAL_API.search(" ".join(arguments))):
        return (f"`gh {sub} {action}` here is a critical action (a merge, an account change or a delete): the owner "
                f"runs it, so ask the user to type it as `! <command>`"), None, None
    if sub == "api" and (reason := api_critical(arguments)):
        return reason, None, None
    if gh_reads_only(arguments):
        return None, None, None
    logins = [token_login(word.split("=", 1)[1]) for word in assignments if word.startswith("GH_TOKEN=")]
    login = logins[-1] if logins else exported
    repo = repo_named(arguments)
    if not repo:
        if sub in REPO_SCOPED and not (sub == "repo" and action in ("list", "create")):
            return "it does not name its repository (-R owner/repo, or an api path repos/owner/repo)", None, None
        if not login:
            return ('it does not name its account (GH_TOKEN="$(gh auth token --user <login>)" before gh, with a '
                    f"login from {TABLE})"), None, None
        if not any(row["login"].lower() == login.lower() for row in rows):
            return f"{login} is not an account in the identity table ({TABLE})", None, None
        return None, None, f"gh acts as {login}"
    parts = re.sub(r"^(https?://)?(www\.)?github\.com/", "", repo).removesuffix(".git").split("/")
    owner, place = parts[0].lower(), "/".join(parts[:2])
    row = next((row for row in rows if row["prefix"] == f"github.com/{owner}"), None)
    if not row:
        return (f"the identity table names no account for {owner}: ask the user which account {owner} uses, then "
                f"add its row to {TABLE}"), None, None
    if not login:
        return (f'it does not name its account (GH_TOKEN="$(gh auth token --user {row["login"]})" before gh, the '
                f"{row['env']} account for {owner})"), row["login"], None
    if login.lower() != row["login"].lower():
        return f"it does not act as {row['login']}, the {row['env']} account for {owner}", row["login"], None
    return None, None, f"gh acts as {login} on {place}"


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    if event.get("tool_name") != "Bash":
        return 0
    command = (event.get("tool_input") or {}).get("command") or ""
    if "git" not in command and "gh" not in command:
        return 0
    try:
        calls, gh_calls = git_calls(command), calls_of(command, "gh")
    except ValueError:
        # The git hooks (chain.sh) check a git call's account but never its branch, so an unparsable push is refused
        # too; gh has no hook, so an unparsable gh write is refused.
        if table_rows() and GIT_PUSH_WORD.search(command):
            print("Blocked (git command): it cannot be parsed (for example an unclosed quote), so "
                  "its branch cannot be checked. Run the push as a command of its own, without backticks or escapes.",
                  file=sys.stderr)
            return 2
        if table_rows() and unparsable_gh_write(command):
            print("Blocked (gh command): it cannot be parsed (for example an unclosed quote), so its "
                  "repository and account cannot be checked. Write the body to a file and pass --body-file <path>, and "
                  'keep -R owner/repo and GH_TOKEN="$(gh auth token --user <login>)" on the call.', file=sys.stderr)
            return 2
        return 0
    rows = table_rows()
    if not rows:
        return 0  # no identity table: this machine never set the guard up
    for arguments in calls:
        why, row = problem(arguments, rows, event)
        if why:
            fix = f"\n  write it as: {written_right(options_of(arguments)[0], row, arguments)}" if row else ""
            print(f"Blocked (git command): {why}. Owner's rule: every git command names its repository by full path "
                  f"and its account (CLAUDE.local.md, Git identity).{fix}", file=sys.stderr)
            return 2
    exported, notices = exported_login(command), []
    for assignments, arguments in gh_calls:
        why, login, notice = gh_problem(assignments, arguments, exported, rows)
        if why:
            fix = f'\n  write it as: GH_TOKEN="$(gh auth token --user {login})" gh {shlex.join(arguments)}' if login else ""
            print(f"Blocked (gh command): {why}. Owner's rule: every gh command names its repository and its account, "
                  f"and the owner merges.{fix}", file=sys.stderr)
            return 2
        if notice and notice not in notices:
            notices.append(notice)
    if notices:
        print("\n".join(notices))
    return 0


if __name__ == "__main__":
    sys.exit(main())
