# Settings fixtures

Snapshots of the plugin's saved settings (`data.json`) from different points in its history. They exist to check settings migration: loading an old snapshot should migrate it to the current settings version without errors, lost toolbars, or broken rendering.

The fixtures are covered by an automated test (`tests/unit/Settings/SettingsMigrator.test.ts`), which loads each one the way the plugin loads saved settings and checks that migration reaches the current settings version without losing toolbars. The manual steps below are for checking how a migrated configuration actually renders.

## The fixtures

Filenames carry the snapshot date. The `version` field inside each file is the settings version it was saved at; the current settings version is in `package.json` (`settingsVersion`), and every fixture here is older, so every one exercises migration.

| File | Settings version | Toolbars | Notes |
| --- | --- | --- | --- |
| `data-20240318.1_a.json` | 20240318.1 | 4 | Earliest shape |
| `data-20240318.1_b.json` | 20240318.1 | 2 | Earliest shape |
| `data-20240322.1.json` | 20240322.1 | 5 | |
| `data-20240330.1.json` | 20240330.1 | 9 | |
| `data-20240416.1_a.json` | 20240416.1 | 12 | |
| `data-20240416.1_b.json` | 20240416.1 | 1 | Single toolbar |
| `data-20240426.1_a.json` | 20240426.1 | 12 | Pre-1.7 positions/contexts |
| `data-20240426.1_b.json` | 20240426.1 | 5 | Pre-1.7 positions/contexts |
| `data-20240426.1_c.json` | 20240426.1 | 5 | Pre-1.7 positions/contexts |
| `data-20260104.json` | 20250313.1 | 69 | Full-size configuration |
| `data-20260104-465.json` | 20250313.1 | 1 | Issue #465 reproduction |
| `data-20260104_notoolbars.json` | 20250313.1 | 0 | Empty configuration |
| `data-20260428.json` | 20260122.1 | 65 | Full-size configuration |

## Checking migration manually

1. Use a test vault, such as the [sample vault](../vault/README.md), with the development build linked in.
2. Back up the plugin folder's current `data.json`, then copy a fixture over it, renamed to `data.json`.
3. Reload the plugin (disable and re-enable it, or reload Obsidian).
4. Check the developer console for migration errors, confirm the toolbars render, and spot-check Settings: toolbar names, items, and mappings should survive.
5. Restore your backed-up `data.json` when done. The plugin re-saves migrated settings, so the fixture copy in the plugin folder is no longer the original; the file here is untouched.

When a settings change adds a migration, run the oldest and newest fixtures through these steps at minimum, plus `data-20260104_notoolbars.json` for the empty case.
