# gloss

Adds the `/sharpen` command. Type `/sharpen <task>` and gloss asks Opus for 5 to 10 best-practice terms a senior engineer would apply, then sends the task with those terms after it.

If Opus gives no usable terms, the task goes out as typed.

## Install

claudzilla's `install.sh` installs it.

## Needs

Tested with Claude Code 2.1.346; mod events and methods can change between releases.

## Develop

`claude --plugin-dir plugins/gloss` loads it and writes the API types `tsconfig.json` points at; `claude plugin test plugins/gloss` runs the tests.
