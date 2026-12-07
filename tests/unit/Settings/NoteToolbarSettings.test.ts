/**
 * Tier 0 tests: the default icon a newly created item starts with, per
 * item type. The defaults match the type meta icons shown in suggesters;
 * types without an icon field get none.
 */
import { Platform } from 'obsidian';
import { getCommandIcon, getDefaultItemIcon, ItemType } from 'Settings/NoteToolbarSettings';
import { describe, expect, it } from 'vitest';

describe('getDefaultItemIcon', () => {

	it('matches the suggester meta icons for icon-bearing types', () => {
		expect(getDefaultItemIcon(ItemType.File)).toBe('file');
		expect(getDefaultItemIcon(ItemType.Uri)).toBe('globe');
		expect(getDefaultItemIcon(ItemType.Menu)).toBe('menu');
		expect(getDefaultItemIcon(ItemType.JavaScript)).toBe('scroll');
		expect(getDefaultItemIcon(ItemType.Dataview)).toBe('scroll');
		expect(getDefaultItemIcon(ItemType.JsEngine)).toBe('scroll');
		expect(getDefaultItemIcon(ItemType.Templater)).toBe('templater-icon');
	});

	it('uses the platform command icon for commands', () => {
		const expected = (Platform.isMacOS || Platform.isIosApp) ? 'command' : 'terminal';
		expect(getCommandIcon()).toBe(expected);
		expect(getDefaultItemIcon(ItemType.Command)).toBe(expected);
	});

	it('gives no default to types without an icon field', () => {
		expect(getDefaultItemIcon(ItemType.Group)).toBe('');
		expect(getDefaultItemIcon(ItemType.Break)).toBe('');
		expect(getDefaultItemIcon(ItemType.Separator)).toBe('');
		expect(getDefaultItemIcon(ItemType.Spreader)).toBe('');
	});

	it('gives no default to internal types', () => {
		expect(getDefaultItemIcon(ItemType.Additional)).toBe('');
		expect(getDefaultItemIcon(ItemType.Folder)).toBe('');
		expect(getDefaultItemIcon(ItemType.Plugin)).toBe('');
	});

});
