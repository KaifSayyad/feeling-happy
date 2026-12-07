# Feeling Happy

Feeling Happy is planned as a focused website for finding nearby liquor stores and choosing one to walk to.

## Planned experience

1. Ask the visitor for permission to use their current location.
2. Use a maps/location service to find up to the five nearest liquor stores.
3. Show whether each store is open or closed, when that information is available.
4. Help the visitor walk to a selected store with walking directions and a single compass as the central navigation element.

Location access should be optional and used only to provide the requested nearby results and directions. Store hours and route availability depend on the selected data provider.

## Project status

This repository currently contains only this README and a `.gitignore`; the website, maps integration, and application code have not been implemented yet. No install, build, lint, or test commands are configured.

## Deployment knowledge

Notes on the EC2 Docker and GitHub Actions setup in the [Ohmegle repository](https://github.com/KaifSayyad/Ohmegle) are documented in [`.github/knowledge/ci_cd.md`](.github/knowledge/ci_cd.md). They describe a reference deployment, not a deployment already configured for this project.
