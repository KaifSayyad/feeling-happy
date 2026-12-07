# Coding agent context

## Project purpose

This is a planned single-purpose website that asks a visitor to share their current location, finds up to five nearby liquor stores, reports open/closed status when available, and provides walking directions. The navigation UI should use one compass as its central element.

## Current state

The repository currently has no application source, dependency manifest, or configured build, lint, or test commands. Do not assume a framework, maps provider, or deployment pipeline has already been selected. Check the repository before choosing tools, and document any new setup in the README.

## Product and implementation guidance

- Keep the experience focused on nearby store discovery and walking navigation.
- Request location permission in context and only use coordinates for the requested search and directions. Handle denied permission and unavailable location gracefully.
- Keep provider credentials out of browser code and version control. Avoid collecting or retaining location data unless a future requirement explicitly calls for it.
- Treat store-hours and route results as provider data that may be missing or stale; communicate uncertainty instead of implying certainty.
- Keep the central compass clear and usable, and make the interface accessible on mobile and to keyboard and assistive-technology users.
- Do not describe planned behavior as implemented until the corresponding application code exists.

## Validation

Use the checks and scripts that are actually present in the repository. Add or update tests as application functionality is introduced; do not invent commands for tooling that has not been configured.

## Deployment reference

The EC2 and GitHub Actions setup reviewed in Ohmegle is recorded in [`.github/knowledge/ci_cd.md`](.github/knowledge/ci_cd.md). Treat it as reference material only; adapt and verify it before applying it to this project.
