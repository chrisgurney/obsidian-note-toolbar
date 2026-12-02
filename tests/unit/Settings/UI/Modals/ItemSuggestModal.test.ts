/**
 * Tier 0 tests: the create-row keyword definitions and matcher used by the
 * Add item modal. Both now live in the modal module itself; importing it
 * pulls in the Obsidian API, which the test mocks provide.
 */
import { ItemType } from 'Settings/NoteToolbarSettings';
import { CREATE_ROW_DEFINITIONS, getFileFolder, isPerItemCommandId, matchesCreateRowKeywords } from 'Settings/UI/Modals/ItemSuggestModal';
import { describe, expect, it } from 'vitest';

function keywordsFor(type: ItemType): string[] {
	const definition = CREATE_ROW_DEFINITIONS.find(def => def.type === type);
	if (!definition) throw new Error(`no create-row definition for ${type}`);
	return definition.keywords;
}

function matchesFor(type: ItemType, query: string): boolean {
	return matchesCreateRowKeywords(query, keywordsFor(type));
}

describe('matchesCreateRowKeywords', () => {

	it('matches "js" to JavaScript and JS Engine only', () => {
		expect(matchesFor(ItemType.JavaScript, 'js')).toBe(true);
		expect(matchesFor(ItemType.JsEngine, 'js')).toBe(true);
		expect(matchesFor(ItemType.Templater, 'js')).toBe(false);
		expect(matchesFor(ItemType.Dataview, 'js')).toBe(false);
	});

	it('matches "script" to all four script types', () => {
		for (const type of [ItemType.JavaScript, ItemType.Dataview, ItemType.JsEngine, ItemType.Templater]) {
			expect(matchesFor(type, 'script')).toBe(true);
		}
		expect(matchesFor(ItemType.Command, 'script')).toBe(false);
	});

	it('matches "javascript" to JavaScript only, not the other script rows', () => {
		expect(matchesFor(ItemType.JavaScript, 'javascript')).toBe(true);
		expect(matchesFor(ItemType.Dataview, 'javascript')).toBe(false);
		expect(matchesFor(ItemType.JsEngine, 'javascript')).toBe(false);
		expect(matchesFor(ItemType.Templater, 'javascript')).toBe(false);
	});

	it('matches each script keyword to its own type', () => {
		expect(matchesFor(ItemType.Templater, 'template')).toBe(true);
		expect(matchesFor(ItemType.Dataview, 'query')).toBe(true);
		expect(matchesFor(ItemType.JsEngine, 'engine')).toBe(true);
		expect(matchesFor(ItemType.JsEngine, 'jsengine')).toBe(true);
		expect(matchesFor(ItemType.JavaScript, 'template')).toBe(false);
	});

	it('matches a keyword inside a longer phrase', () => {
		expect(matchesFor(ItemType.File, 'create a file item')).toBe(true);
		expect(matchesFor(ItemType.Command, 'create a file item')).toBe(false);
	});

	it('matches the plain type words', () => {
		expect(matchesFor(ItemType.Command, 'command')).toBe(true);
		expect(matchesFor(ItemType.File, 'file')).toBe(true);
		expect(matchesFor(ItemType.Group, 'group')).toBe(true);
		expect(matchesFor(ItemType.Menu, 'menu')).toBe(true);
		expect(matchesFor(ItemType.Uri, 'uri')).toBe(true);
		expect(matchesFor(ItemType.Uri, 'url')).toBe(true);
	});

	it('ignores single-character and empty queries', () => {
		expect(matchesFor(ItemType.JavaScript, 'j')).toBe(false);
		expect(matchesFor(ItemType.File, '')).toBe(false);
		expect(matchesFor(ItemType.File, ' ')).toBe(false);
	});

});

describe('CREATE_ROW_DEFINITIONS', () => {

	it('covers all nine creatable item types', () => {
		const types = CREATE_ROW_DEFINITIONS.map(def => def.type).sort();
		expect(types).toEqual([
			ItemType.Command,
			ItemType.Dataview,
			ItemType.File,
			ItemType.Group,
			ItemType.JavaScript,
			ItemType.JsEngine,
			ItemType.Menu,
			ItemType.Templater,
			ItemType.Uri,
		].sort());
	});

	it('gives every row at least one keyword', () => {
		for (const def of CREATE_ROW_DEFINITIONS) {
			expect(def.keywords.length).toBeGreaterThan(0);
		}
	});

});

describe('isPerItemCommandId', () => {

	it('matches namespaced per-item command ids', () => {
		expect(isPerItemCommandId('note-toolbar:use-toolbar-item-abc')).toBe(true);
	});

	it('does not match toolbar or other commands', () => {
		expect(isPerItemCommandId('note-toolbar:open-toolbar-abc')).toBe(false);
		expect(isPerItemCommandId('note-toolbar:open-item-suggester')).toBe(false);
		expect(isPerItemCommandId('editor:toggle-bold')).toBe(false);
	});

	it('matches an unnamespaced id', () => {
		expect(isPerItemCommandId('use-toolbar-item-abc')).toBe(true);
	});

});

describe('getFileFolder', () => {

	it('returns the folder for a nested file', () => {
		expect(getFileFolder('Notes/Meeting notes.md')).toBe('Notes');
		expect(getFileFolder('Notes/Work/Meeting notes.md')).toBe('Notes/Work');
	});

	it('returns undefined for a vault-root file', () => {
		expect(getFileFolder('Meeting notes.md')).toBeUndefined();
	});

});
