# Sample vault

A small vault for developing and smoke-testing Note Toolbar. It comes with seeded settings (three toolbars, a folder rule, and a text toolbar) and notes that exercise each of them, so a fresh checkout can go from clone to a rendering toolbar without creating anything by hand.

## Setup

1. Copy this folder (`tests/vault`) somewhere outside the repository, and open the copy as a vault in Obsidian. Opening it in place also works; Obsidian's workspace files are gitignored. A copy is safer, since a development build can change saved data.
2. Build the plugin in the repository (`npm ci`, then `npm run dev` or `npm run build`), and symlink the repository into the vault as described in [CONTRIBUTING.md](../../CONTRIBUTING.md):

```bash
ln -s "<path-to-repository>" "<path-to-vault>/.obsidian/plugins/obsidian-note-toolbar"
```

3. Copy `seed/data.json` from this folder into the plugin folder, as `data.json`. With the symlink above, that is the repository root.

> [!warning]
> Copying the seed overwrites the `data.json` already in the plugin folder. If you have development settings you want to keep, back that file up first.

4. In Obsidian, enable Note Toolbar under Settings → Community plugins. The vault already lists it in `.obsidian/community-plugins.json`, but Obsidian may still ask you to trust the vault first.

## What to check

Start at [[Home]] and follow the links. Each note says what should render and what to try. Together they cover the manual smoke checklist in CONTRIBUTING.md:

- [[Home]]: the default toolbar renders in a note.
- [[Folder note]]: a rule maps the `Folder` folder to a different toolbar.
- [[Callouts]]: Note Toolbar callouts render inside note content.
- [[Text selection]]: selecting text shows the text toolbar.
- [[Property]]: the `notetoolbar` property overrides the default toolbar.

Also check the developer console for new errors or warnings, per the checklist.

## About the seed

`seed/data.json` is a minimal settings file: only the keys it overrides, with everything else falling back to the plugin defaults when it loads. It was seeded at settings version `20260812.1`. When the settings version moves on, the plugin's migration should carry the seed forward like any other saved data; if a future settings change breaks it, update the seed and the version together.
