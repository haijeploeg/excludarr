# Run now for rules

**Why:** the web UI can preview a rule, but only a scheduled run executes it. An active rule
without a schedule never runs from the UI.

## Behavior

- A "Run now" button on every rule in the list and in the rule editor.
- Available only for active rules. Preview-only rules, paused rules and unsaved edits disable it
  and state the reason.
- A click previews the saved rule, then a dialog shows how many titles are acted on now and how
  many enter the grace queue. Nothing changes before confirmation.
- The grace period still applies, exactly as in a scheduled run.
- A short message reports what was executed, queued or failed. Actions appear in Activity.
- When another run holds the execution lock, the request fails with a clear message.
- The schedule and its watermarks do not change.

## Constraints

- The server enforces confirmation, the current revision, a preview of that revision, and an
  active rule. The UI is not the safety boundary.
- Execution goes through `execute_rules`, so locking and notifications are shared.
- The rule is evaluated again after confirmation, so the result can differ from the preview when
  the library changes in between.

## Approaches

1. **Run inside the API request (chosen):** direct result, reuses the shared execution path.
2. Queue a job for the scheduler: no direct result, and nothing happens when the scheduler is down.

## Non-goals

Skipping the grace period, running all rules at once, selecting individual titles, live progress.
