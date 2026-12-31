# Contributing

Thank you for helping.

- **A problem or an idea:** open an issue. For a report that looks wrong, add a picture from Power BI Desktop and one from OpenPBI. Do not attach a report with real data.
- **A security problem:** do not open an issue. See [SECURITY.md](SECURITY.md).
- **A change to the code:** open an issue first when it is more than a small fix. Run `npm test` and `npm run build` before the pull request, and add a test for what you changed.
- **A change to how measures are calculated** (`src/engine`): compare with Power BI Desktop as well. `python tests/measure_project.py <new folder>` writes a project with an invented shop and 112 measures, and its first lines say how to go on.

## Licence of contributions

OpenPBI is published under the AGPL-3.0-or-later, and companies can also get it under a commercial licence. For that to work, the project needs the right to use every contribution in both.

By opening a pull request you confirm that the work is yours to give, that it may be published under the AGPL-3.0-or-later, and that Faizaan Fareed may also license it under other terms. You keep the copyright of your work.
