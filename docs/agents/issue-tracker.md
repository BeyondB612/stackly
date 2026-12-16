# Issue tracker: Local Markdown

- Publish each spec at `.scratch/<feature>/spec.md`. Create the feature directory if needed.
- Publish implementation tickets as separate files at `.scratch/<feature>/issues/<NN>-<slug>.md`, starting at `01`.
- Fetch tickets by path or by number within the feature's `issues/` directory.
- Record triage in a `Status:` line near the top of each ticket using [the triage labels](triage-labels.md). Append discussion under `## Comments`.

## Wayfinding

- Store the map at `.scratch/<effort>/map.md` with notes, decisions, and open questions.
- Store child tickets in `.scratch/<effort>/issues/`, using the same numbering scheme. Put the question in the body and set `Type:` to `research`, `prototype`, `grilling`, or `task`.
- Record dependencies as `Blocked by: NN, NN`. A child is unblocked when every listed ticket is resolved.
- Pick the lowest-numbered open, unblocked, unclaimed child. Save `Status: claimed` before starting work.
- To resolve a child, append `## Answer`, set `Status: resolved`, and add a short summary and link under `## Decisions so far` in the map.
