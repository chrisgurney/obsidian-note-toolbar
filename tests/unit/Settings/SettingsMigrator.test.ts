/**
 * Settings data tests: every fixture in tests/data/ and the sample
 * vault seed must load the way SettingsManager loads saved settings
 * (defaults merged under the stored data, then migration) without
 * throwing, losing toolbars, or leaving dangling references.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NoteToolbarSettings } from 'Settings/NoteToolbarSettings';
import { DEFAULT_SETTINGS } from 'Settings/NoteToolbarSettings';
import SettingsMigrator from 'Settings/SettingsMigrator';
import { SETTINGS_VERSION } from 'version';

const root = join(__dirname, '..', '..', '..');

function loadLikePlugin(data: unknown): NoteToolbarSettings {
	const loaded = JSON.parse(JSON.stringify(data)) as NoteToolbarSettings;
	const settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
	const ntb = { debug: () => {}, settings } as never;
	if (loaded && loaded.version !== SETTINGS_VERSION) {
		new SettingsMigrator(ntb).run(loaded, loaded.version);
	}
	return settings;
}

describe('tests/data fixtures', () => {
	const files = readdirSync(join(root, 'tests/data')).filter((f) => f.endsWith('.json'));
	for (const file of files) {
		it(`${file} migrates to the current settings version`, () => {
			const data = JSON.parse(readFileSync(join(root, 'tests/data', file), 'utf8'));
			const toolbarCount = (data.toolbars ?? []).length;
			const settings = loadLikePlugin(data);
			expect(settings.version).toBe(SETTINGS_VERSION);
			expect(settings.toolbars).toHaveLength(toolbarCount);
		});
	}
});

describe('sample vault seed', () => {
	const seed = JSON.parse(readFileSync(join(root, 'tests/vault/seed/data.json'), 'utf8'));
	const settings = loadLikePlugin(seed);

	it('is seeded at the current settings version', () => {
		expect(seed.version).toBe(SETTINGS_VERSION);
	});

	it('resolves every toolbar reference', () => {
		const uuids = settings.toolbars.map((t) => t.uuid);
		expect(settings.toolbars).toHaveLength(3);
		expect(uuids).toContain(settings.defaultToolbar);
		expect(uuids).toContain(settings.textToolbar);
		expect(settings.rules).toHaveLength(1);
		expect(uuids).toContain(settings.rules[0].toolbar);
		expect(settings.rules[0].conditions[0]).toMatchObject({
			field: 'folder', operator: 'is', value: 'Folder',
		});
	});

	it('has well-formed items', () => {
		for (const toolbar of settings.toolbars) {
			expect(toolbar.name).toMatch(/^Sample: /);
			for (const item of toolbar.items) {
				expect(item.uuid).toBeTruthy();
				expect(item.linkAttr.type).toBeTruthy();
				if (item.linkAttr.type === 'command') expect(item.linkAttr.commandId).toBeTruthy();
				if (item.linkAttr.type === 'file' || item.linkAttr.type === 'uri') expect(item.link).toBeTruthy();
			}
		}
	});
});
