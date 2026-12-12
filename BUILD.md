# Releasing

## For major releases

- [ ] Create and update the latest _What's New_ documentation in `src/Help/Releases/en`.
  - If you're working in a beta branch, make sure this done is in the `master` branch (or cherry picked from the branch).
- [ ] Update versions in `package.json`:
  - [ ] `releaseVersion`: updates reference to release notes for the What's New view
  - [ ] `settingsVersion`: update when settings structure changes to trigger migrations

## Release process

1. Run the **Prepare release** workflow from the [Actions tab](https://github.com/chrisgurney/obsidian-note-toolbar/actions/workflows/prepare-release.yml), entering the numeric version number. For a beta, enable **prerelease**; use the dry-run option to validate the release without committing, tagging, or creating a release.
2. Wait for the Prepare release and Release workflows to finish. A stable release updates and commits the version files on `master` before tagging. A prerelease tags the current `master` commit without changing its version files, and the Release workflow sets the uploaded `manifest.json` version to the tag and marks the draft as a pre-release.
3. Edit and publish the release [on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases).

Local fallback: run `npm run check:install` if any dependencies were updated since the latest release, then run `npm run release VERSIONNUMBER`.

## Betas

Test with the [BRAT plugin ↗](https://github.com/TfTHacker/obsidian42-brat). See also the [BRAT Guide for Plugin Developers](https://github.com/TfTHacker/obsidian42-brat/blob/main/BRAT-DEVELOPER-GUIDE.md).

### Method 1: Using feature branches

1. Create a new branch.
1. Make changes.
1. Update `releaseVersion` in `package.json`.
1. In the feature branch, run `npm run release 1.x.yy`
1. [Edit the release on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases) and **Set as a pre-release**.
1. Use the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat/) to get the latest version.

### Method 2: Using the `master` branch

1. Make changes.
1. Update `releaseVersion` in `package.json`.
1. Create `manifest-beta.json` a copy of `manifest.json`.
    1. Set the `version` as `1.x.yy`.
1. Update the `package.json` with the beta version. _Do not_ run `npm run release`.
1. Commit and push.
1. Tag the release.
1. Edit and **Set as a pre-release** [on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases).
1. Use the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat/) to get the latest version.