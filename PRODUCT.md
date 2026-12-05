# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The existing product is a Python >=3.12 Typer CLI with Pydantic configuration,
SQLAlchemy/SQLite storage, integration clients and an in-process daemon worker.
The user delegated the frontend-stack proposal. React with TypeScript and Vite, served by Python FastAPI, was approved for implementation. The real application is in ui/app; ui/prototype remains a throwaway visual comparison.

## Users

Self-hosted Radarr/Sonarr library administrators, including users who do not want
to write YAML. The initial implementation has one administrator.

## Product Purpose

Manage a media library using explicit rules informed by streaming availability,
watch history and requests. Make the consequences understandable before enabling
automated actions.

## Operating Context

Excludarr integrates with Radarr, Sonarr, JustWatch and optional Plex, Tautulli and
Seerr. Docker and standalone Python/CLI use exist. The daemon serves list feeds
and schedules serial jobs. A complete seeded local development stack is available.

The first UI must support a fresh installation: connect integrations and create
rules and lists without writing YAML. Existing configuration, preview, queue and
rescue, exceptions, history and scheduling are in scope. Friendly scheduling
controls must retain an advanced cron option.

## Capabilities and Constraints

- Reuse the Python rule engine, validation, execution locks and serial worker;
  do not duplicate decision logic in the browser.
- Keep standalone CLI use and existing configuration meaningful. YAML is the
  existing rule contract; the UI will read and write it.
- Three-valued evaluation preserves unknown data. Unknown must not become a
  destructive match. New rules are preview-only by default.
- Minimum streaming quality is sd, hd or 4k, with no minimum by default.
- List conditions exclude matching titles; unknowns follow each list's policy.
- Single-administrator bootstrap, authenticated sessions and revision-checked YAML updates are specified in docs/superpowers/plans/2026-11-14-web-ui.md.
- Product code, UI copy and documentation are English; this design conversation
  is Dutch.

## Brand Commitments

Name: Excludarr. The user rejected the earlier slate/cyan interface as ugly and unclear and asked for a fresh start whose style matches the *arr family: Sonarr v5, Maintainerr and Seerr. Rules must be readable at a glance; Maintainerr's long rows of dropdowns are the explicit anti-reference. Keep poster cards for media. Do not invent testimonials, adoption figures or media-library data.

## Evidence on Hand

Existing CLI reports, rule/configuration models, daemon status, published feeds,
queue/history storage and seeded development fixtures. The approved prototype and real app screenshots are available under .impeccable/review.

## Product Principles

- Users can complete setup and daily tasks without writing YAML.
- Explain matches, unknowns and side effects before actions run.
- Share behavior between CLI, web interface and scheduled jobs.
- Preserve advanced control without requiring it for common tasks.
- Keep deployment suitable for the existing self-hosted product.
