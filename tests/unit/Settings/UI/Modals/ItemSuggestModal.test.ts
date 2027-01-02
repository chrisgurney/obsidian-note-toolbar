/**
 * Tier 0 tests: the create-row keyword definitions and matcher used by the
 * Add item modal. Both now live in the modal module itself; importing it
 * pulls in the Obsidian API, which the test mocks provide.
 */
import { DEFAULT_ITEM_SETTINGS, ItemType } from 'Settings/NoteToolbarSettings';
import type { ToolbarItemSettings, ToolbarSettings } from 'Settings/NoteToolbarSettings';
import ItemSuggestModal, { collectQuickToolsItems, CREATE_ROW_DEFINITIONS, getFileFolder, isPerItemCommandId, matchesCreateRowKeywords } from 'Settings/UI/Modals/ItemSuggestModal';
import { describe, expect, it, vi } from 'vitest';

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


describe('collectQuickToolsItems', () => {
	function makeItem(uuid: string, type: ItemType = ItemType.Command, link = uuid): ToolbarItemSettings {
		return {
			...DEFAULT_ITEM_SETTINGS,
			uuid,
			label: uuid,
			link,
			linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type }
		};
	}

	function makeToolbar(uuid: string, items: ToolbarItemSettings[]): ToolbarSettings {
		return { uuid, name: uuid, items } as ToolbarSettings;
	}

	it('flattens a visible group in place and includes Menu items', () => {
		const groupMenu = makeItem('group-menu', ItemType.Menu, 'menu-toolbar');
		const groupToolbar = makeToolbar('group-toolbar', [
			makeItem('group-first'),
			groupMenu,
			makeItem('nested-group', ItemType.Group, 'nested-toolbar'),
			makeItem('group-last')
		]);
		const toolbar = makeToolbar('main', [
			makeItem('before'),
			makeItem('group', ItemType.Group, 'group-toolbar'),
			makeItem('direct-menu', ItemType.Menu, 'menu-toolbar'),
			makeItem('after')
		]);
		const toolbars = new Map([
			[groupToolbar.uuid, groupToolbar],
			['menu-toolbar', makeToolbar('menu-toolbar', [])],
			['nested-toolbar', makeToolbar('nested-toolbar', [makeItem('nested-item')])]
		]);

		const items = collectQuickToolsItems(
			toolbar,
			uuid => toolbars.get(uuid),
			() => true
		);

		expect(items.map(item => item.uuid)).toEqual([
			'before',
			'group-first',
			'group-menu',
			'group-last',
			'direct-menu',
			'after'
		]);
	});

	it('applies group, child, and Menu visibility and skips missing toolbars', () => {
		const groupToolbar = makeToolbar('group-toolbar', [
			makeItem('visible-child'),
			makeItem('hidden-child'),
			makeItem('hidden-menu', ItemType.Menu, 'menu-toolbar'),
			makeItem('missing-menu', ItemType.Menu, 'missing-toolbar')
		]);
		const toolbar = makeToolbar('main', [
			makeItem('group', ItemType.Group, 'group-toolbar'),
			makeItem('hidden-group', ItemType.Group, 'hidden-group-toolbar'),
			makeItem('missing-group', ItemType.Group, 'missing-toolbar'),
			makeItem('hidden-direct-menu', ItemType.Menu, 'menu-toolbar')
		]);
		const toolbars = new Map([
			[groupToolbar.uuid, groupToolbar],
			['hidden-group-toolbar', makeToolbar('hidden-group-toolbar', [makeItem('hidden-group-child')])],
			['menu-toolbar', makeToolbar('menu-toolbar', [])]
		]);
		const hidden = new Set([
			'hidden-child',
			'hidden-menu',
			'hidden-group',
			'hidden-direct-menu'
		]);

		const items = collectQuickToolsItems(
			toolbar,
			uuid => toolbars.get(uuid),
			item => !hidden.has(item.uuid)
		);

		expect(items.map(item => item.uuid)).toEqual(['visible-child']);
	});

	it('does not recurse into a self-referencing group', () => {
		const toolbar = makeToolbar('main', [
			makeItem('self-group', ItemType.Group, 'main'),
			makeItem('item')
		]);

		const items = collectQuickToolsItems(
			toolbar,
			uuid => uuid === toolbar.uuid ? toolbar : undefined,
			() => true
		);

		expect(items.map(item => item.uuid)).toEqual(['item']);
	});
});

describe('Quick Tools Menu navigation', () => {
	function makeModal(parentToolbarIds: string[] = []) {
		const openQuickTools = vi.fn();
		const updateRecentList = vi.fn();
		const handleItemLink = vi.fn();
		const modal = Object.create(ItemSuggestModal.prototype) as ItemSuggestModal;
		Object.assign(modal as unknown as Record<string, unknown>, {
			ntb: {
				debug: vi.fn(),
				commands: { openQuickTools },
				settingsManager: {
					getToolbar: (uuid: string) => uuid === 'menu-toolbar'
						? { uuid, name: 'Writing tools', items: [] }
						: undefined,
					updateRecentList
				},
				items: { handleItemLink },
				utils: { calcItemVisToggles: () => [true, true, true, true] },
				vars: { hasVars: () => false }
			},
			toolbarId: 'main-toolbar',
			mode: 'QuickTools',
			quickToolsParentToolbarIds: parentToolbarIds,
			activeFile: null,
			inputEl: { value: '' },
			close: vi.fn()
		});
		return { modal, openQuickTools, updateRecentList, handleItemLink };
	}

	const menuItem = {
		...DEFAULT_ITEM_SETTINGS,
		uuid: 'menu-item',
		label: '',
		tooltip: '',
		icon: 'menu',
		link: 'menu-toolbar',
		linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Menu }
	} as ToolbarItemSettings;

	it('matches a Menu item by its toolbar name only in scoped Quick Tools', async () => {
		const { modal } = makeModal();
		await expect(modal.isSearchMatch(menuItem, 'writing')).resolves.toBe(true);

		Object.assign(modal as unknown as Record<string, unknown>, { toolbarId: undefined });
		await expect(modal.isSearchMatch(menuItem, 'writing')).resolves.toBe(false);
	});

	it('drills into the referenced toolbar without recording a recent item', () => {
		const { modal, openQuickTools, updateRecentList, handleItemLink } = makeModal(['root-toolbar']);

		modal.onChooseSuggestion(menuItem, {} as MouseEvent);

		expect(openQuickTools).toHaveBeenCalledWith('menu-toolbar', ['root-toolbar', 'main-toolbar']);
		expect(updateRecentList).not.toHaveBeenCalled();
		expect(handleItemLink).not.toHaveBeenCalled();
	});

	it('returns to the parent toolbar on back', () => {
		const { modal, openQuickTools } = makeModal(['root-toolbar', 'parent-toolbar']);

		modal.handleKeyboardSelection({ key: 'ArrowLeft' } as KeyboardEvent);

		expect(openQuickTools).toHaveBeenCalledWith('parent-toolbar', ['root-toolbar']);
	});
});
