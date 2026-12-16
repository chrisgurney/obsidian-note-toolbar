/**
 * Toolbar category grouping: the pure helpers behind the categorized
 * toolbar list in settings.
 */
import type { ToolbarSettings } from 'Settings/NoteToolbarSettings';
import { getToolbarCategories, groupToolbarsByCategory, normalizeToolbarCategory } from 'Utils/Utils';
import { describe, expect, it } from 'vitest';

const toolbar = (name: string, category?: string) => ({ name, category }) as ToolbarSettings;
const names = (toolbars: ToolbarSettings[]) => toolbars.map((t) => t.name);

describe('groupToolbarsByCategory', () => {
	it('puts uncategorized toolbars first, with no category', () => {
		const groups = groupToolbarsByCategory([
			toolbar('Beta', 'Projects'),
			toolbar('Alpha'),
			toolbar('Gamma', 'Projects'),
		]);
		expect(groups.map((g) => g.category)).toEqual([null, 'Projects']);
		expect(names(groups[0].toolbars)).toEqual(['Alpha']);
		expect(names(groups[1].toolbars)).toEqual(['Beta', 'Gamma']);
	});

	it('omits the uncategorized group when every toolbar has a category', () => {
		const groups = groupToolbarsByCategory([toolbar('Alpha', 'Projects')]);
		expect(groups.map((g) => g.category)).toEqual(['Projects']);
	});

	it('returns a single uncategorized group when no toolbar has a category', () => {
		const groups = groupToolbarsByCategory([toolbar('Beta'), toolbar('Alpha')]);
		expect(groups).toHaveLength(1);
		expect(groups[0].category).toBeNull();
		expect(names(groups[0].toolbars)).toEqual(['Alpha', 'Beta']);
	});

	it('treats empty and whitespace categories as uncategorized', () => {
		const groups = groupToolbarsByCategory([
			toolbar('Alpha', ''),
			toolbar('Beta', '   '),
			toolbar('Gamma', ' Projects '),
		]);
		expect(groups.map((g) => g.category)).toEqual([null, 'Projects']);
		expect(names(groups[0].toolbars)).toEqual(['Alpha', 'Beta']);
	});

	it('merges casing variants into one group', () => {
		const groups = groupToolbarsByCategory([
			toolbar('Alpha', 'Projects'),
			toolbar('Beta', 'projects'),
			toolbar('Gamma', 'PROJECTS'),
		]);
		expect(groups).toHaveLength(1);
		expect(names(groups[0].toolbars)).toEqual(['Alpha', 'Beta', 'Gamma']);
	});

	it('sorts categories and toolbars with localeCompare', () => {
		const groups = groupToolbarsByCategory([
			toolbar('Zulu', 'Écriture'),
			toolbar('apple', 'Admin'),
			toolbar('Banana', 'Admin'),
			toolbar('Álpha', 'Admin'),
			toolbar('Mid', 'admin'),
		]);
		expect(groups.map((g) => g.category)).toEqual(['Admin', 'Écriture']);
		expect(names(groups[0].toolbars)).toEqual(['Álpha', 'apple', 'Banana', 'Mid']);
	});
});

describe('getToolbarCategories', () => {
	it('returns distinct categories, sorted, without uncategorized', () => {
		expect(getToolbarCategories([
			toolbar('Alpha', 'Projects'),
			toolbar('Beta'),
			toolbar('Gamma', 'admin'),
			toolbar('Delta', 'projects'),
		])).toEqual(['admin', 'Projects']);
	});
});

describe('normalizeToolbarCategory', () => {
	it('trims and clears empty values', () => {
		expect(normalizeToolbarCategory('  Projects  ', [])).toBe('Projects');
		expect(normalizeToolbarCategory('   ', ['Projects'])).toBeUndefined();
		expect(normalizeToolbarCategory('', [])).toBeUndefined();
	});

	it('normalizes casing to the existing category', () => {
		expect(normalizeToolbarCategory('projects', ['Projects'])).toBe('Projects');
		expect(normalizeToolbarCategory('PROJECTS', ['Projects'])).toBe('Projects');
		expect(normalizeToolbarCategory('New', ['Projects'])).toBe('New');
	});
});
