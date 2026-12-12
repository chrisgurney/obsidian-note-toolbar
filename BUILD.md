# Releasing

## For major releases

- [ ] Create and update the latest _What's New_ documentation in `src/Help/Releases/en`.
  - If you're working in a beta branch, make sure this done is in the `master` branch (or cherry picked from the branch).
- [ ] Update versions in `package.json`:
  - [ ] `releaseVersion`: updates reference to release notes for the What's New view
  - [ ] `settingsVersion`: update when settings structure changes to trigger migrations

## Release process

1. Run the **Prepare release** workflow from the [Actions tab](https://github.com/chrisgurney/obsidian-note-toolbar/actions/workflows/prepare-release.yml), entering the numeric version number. Run stable releases from `master`. For a beta, enable **prerelease** and select either `master` or the beta branch; use the dry-run option to validate the release without committing, tagging, or creating a release.
2. Wait for the Prepare release and Release workflows to finish. A stable release updates and commits the version files on `master` before tagging. A prerelease tags the selected branch's current commit without changing its version files, and the Release workflow sets the uploaded `manifest.json` version to the tag and marks the draft as a pre-release.
3. Edit and publish the release [on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases).

Local fallback: run `npm run check:install` if any dependencies were updated since the latest release, then run `npm run release VERSIONNUMBER`.

## Betas

Test with the [BRAT plugin ↗](https://github.com/TfTHacker/obsidian42-brat). See also the [BRAT Guide for Plugin Developers](https://github.com/TfTHacker/obsidian42-brat/blob/main/BRAT-DEVELOPER-GUIDE.md).

### Method 1: Using a beta branch

1. Create a branch and make the beta changes. Update `releaseVersion` in `package.json` if needed; the branch `manifest.json` may already carry the beta version, but it does not have to.
1. Make sure the branch contains the Prepare release and Release workflow files. Branches created after those workflows land on `master` inherit them; older branches need them merged or cherry-picked in.
1. Run **Prepare release** from the beta branch with the numeric beta version and **prerelease** enabled.
1. Edit and publish the draft pre-release [on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases).
1. Use the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat/) to get the latest version.

### Method 2: Using the `master` branch

1. Merge the beta changes to `master` and update `releaseVersion` in `package.json` if needed. Do not update the version in `manifest.json` or `package.json` for the beta.
1. Run **Prepare release** from `master` with the numeric beta version and **prerelease** enabled.
1. Edit and publish the draft pre-release [on GitHub](https://github.com/chrisgurney/obsidian-note-toolbar/releases).
1. Use the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat/) to get the latest version.