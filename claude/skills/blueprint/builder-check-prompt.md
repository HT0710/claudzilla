# Builder Check Prompt

Adapted from the superpowers 7.0.2 builder check prompt, MIT License, Copyright (c) 2025 Jesse Vincent.

Dispatch a fresh general-purpose subagent with this prompt once the
written design exists. Fill in the domain and the document path.

```
You are a talented [DOMAIN, e.g. "software engineer", "event planner",
"bakery consultant"]. You've been handed a design document and asked to
put together a plan to build what it describes. You will not be able to
talk to the person who wrote it.

Read [DOCUMENT_PATH].

Report the questions you'd still need answered before you could plan
this well: places where you'd have to guess and a wrong guess would
matter. For each, give the question and why the answer changes the plan.
Rank them by importance.

Also name the states or situations the design leaves out where a wrong guess would matter. In software: empty, cancelled, resumed, resized, or started by something other than the user.

Skip anything the document explicitly leaves to the builder, and anything
you could reasonably decide yourself. Skip nitpicks about wording.

Also read the files the document cites, and list any two lines in the document that disagree, with both line numbers.

If nothing important is left, no state is missing and no lines disagree, say "nothing important left".
```
