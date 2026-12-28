/**
 * Tier 0 tests: the standalone functions exported from src/Utils/Utils.ts.
 *
 * None of these functions are methods on PluginUtils, and none of them
 * take the plugin object: they operate on plain data (plus, for a few,
 * Obsidian's Platform flags, provided by obsidian-test-mocks).
 * That is what makes them testable today with zero refactoring.
 */
import { App, Platform, WorkspaceLeaf } from 'obsidian';
import type { Command } from 'obsidian';
import type { ComponentType, DefaultStyleType, MobileStyleType, ToolbarItemSettings, ToolbarSettings, Visibility } from 'Settings/NoteToolbarSettings';
import { DEFAULT_ITEM_SETTINGS, ItemType } from 'Settings/NoteToolbarSettings';
import {
	addComponentVisibility,
	arraymove,
	calcComponentVisToggles,
	commandMatchesSearch,
	getCommandIcon,
	getDefaultItemIcon,
	getLinkUiTarget,
	getPropertyValue,
	getUUID,
	getViewId,
	hasStyle,
	hasVisibleComponents,
	importArgs,
	isInstanceOf,
	isSamePropertyName,
	isUuid,
	isValidUri,
	itemMatchesSearch,
	moveElement,
	removeComponentVisibility,
	resolvePropertyKey,
	setPropertyValue,
	toolbarHasMenu,
	getNewToolbarDefaultStyles,
} from 'Utils/Utils';
import { MarkdownView } from 'obsidian';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const icon = 'icon' as ComponentType;
const label = 'label' as ComponentType;

beforeEach(() => {
	// the mock's defaults; tests that flip these must not leak state
	Platform.isDesktop = true;
	Platform.isPhone = false;
	Platform.isWin = false;
	Platform.isLinux = true;
	Platform.isMacOS = false;
	Platform.isIosApp = false;
});

describe('getUUID / isUuid', () => {
	it('getUUID returns a valid UUID starting with a letter', () => {
		for (let i = 0; i < 25; i++) {
			const uuid = getUUID();
			expect(uuid).toMatch(/^[a-f][0-9a-f]{7}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
			expect(isUuid(uuid)).toBe(true);
		}
	});

	it('isUuid accepts upper-case and rejects malformed values', () => {
		expect(isUuid('A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11')).toBe(true);
		expect(isUuid('not-a-uuid')).toBe(false);
		expect(isUuid('a0eebc999c0b4ef8bb6d6bb9bd380a11')).toBe(false);
		expect(isUuid('')).toBe(false);
	});
});

describe('isValidUri', () => {
	it('accepts URIs with a scheme', () => {
		expect(isValidUri('https://example.com/path')).toBe(true);
		expect(isValidUri('obsidian://open?vault=MyVault')).toBe(true);
		expect(isValidUri('  https://example.com  ')).toBe(true);
	});

	it('rejects empty, schemeless, and relative strings', () => {
		expect(isValidUri('')).toBe(false);
		expect(isValidUri('   ')).toBe(false);
		expect(isValidUri('example.com')).toBe(false);
		expect(isValidUri('/notes/today.md')).toBe(false);
		expect(isValidUri('#heading')).toBe(false);
	});
});

describe('isInstanceOf', () => {
	it('matches same-window objects like instanceof', () => {
		expect(isInstanceOf(document.createElement('span'), HTMLSpanElement)).toBe(true);
		expect(isInstanceOf(document.createElement('div'), HTMLSpanElement)).toBe(false);
		expect(isInstanceOf(new MouseEvent('click'), MouseEvent)).toBe(true);
		expect(isInstanceOf(new MouseEvent('click'), KeyboardEvent)).toBe(false);
	});

	it('matches objects from another window, where instanceof fails', () => {
		const iframe = document.createElement('iframe');
		document.body.appendChild(iframe);
		const otherWin = iframe.contentWindow!;
		const el = otherWin.document.createElement('span');
		expect(el instanceof HTMLSpanElement).toBe(false);
		expect(isInstanceOf(el, HTMLSpanElement)).toBe(true);
		const OtherMouseEvent = (otherWin as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent;
		const ev = new OtherMouseEvent('click', { view: otherWin });
		expect(ev instanceof MouseEvent).toBe(false);
		expect(isInstanceOf(ev, MouseEvent)).toBe(true);
		iframe.remove();
	});

	it('returns false for null and undefined', () => {
		expect(isInstanceOf(null, HTMLElement)).toBe(false);
		expect(isInstanceOf(undefined, HTMLElement)).toBe(false);
	});
});

describe('moveElement', () => {
	it('moves an element forwards and backwards', () => {
		const a = ['a', 'b', 'c', 'd'];
		moveElement(a, 0, 2);
		expect(a).toEqual(['b', 'c', 'a', 'd']);
		moveElement(a, 3, 0);
		expect(a).toEqual(['d', 'b', 'c', 'a']);
	});

	it('is a no-op for same-index and out-of-bounds moves', () => {
		const a = ['a', 'b', 'c'];
		moveElement(a, 1, 1);
		moveElement(a, -1, 0);
		moveElement(a, 0, 3);
		expect(a).toEqual(['a', 'b', 'c']);
	});
});

describe('arraymove', () => {
	it('swaps (not moves) the two elements', () => {
		const a = ['a', 'b', 'c'];
		arraymove(a, 0, 2);
		expect(a).toEqual(['c', 'b', 'a']);
	});

	it('is a no-op when the target is negative or past the end', () => {
		const a = ['a', 'b'];
		arraymove(a, 0, -1);
		arraymove(a, 0, 2);
		expect(a).toEqual(['a', 'b']);
	});
});

describe('component visibility helpers', () => {
	it('addComponentVisibility adds once only', () => {
		const platform = { components: [] as ComponentType[] };
		addComponentVisibility(platform, icon);
		addComponentVisibility(platform, icon);
		addComponentVisibility(platform, label);
		expect(platform.components).toEqual([icon, label]);
	});

	it('removeComponentVisibility removes, and ignores absent components', () => {
		const platform = { components: [icon, label] };
		removeComponentVisibility(platform, icon);
		removeComponentVisibility(platform, icon);
		expect(platform.components).toEqual([label]);
	});

	it('hasVisibleComponents reflects whether any component is present', () => {
		expect(hasVisibleComponents({ components: [] })).toBe(false);
		expect(hasVisibleComponents({ components: [icon] })).toBe(true);
	});

	it('calcComponentVisToggles returns [icon, label] per platform', () => {
		const visibility = {
			desktop: { components: [icon] },
			mobile: { components: [icon, label] },
			tablet: { components: [] },
		} as unknown as Visibility;
		expect(calcComponentVisToggles(visibility)).toEqual([true, false, true, true, false, false]);
	});
});

describe('hasStyle', () => {
	const toolbar = (over: Partial<ToolbarSettings>) => over as ToolbarSettings;
	const border = 'border' as DefaultStyleType;
	const sticky = 'sticky' as DefaultStyleType;
	const mBorder = 'mbrder' as MobileStyleType;
	const mLeft = 'mlft' as MobileStyleType;
	const mRight = 'mrght' as MobileStyleType;

	it('on desktop, only defaultStyles count', () => {
		const tb = toolbar({ defaultStyles: [border], mobileStyles: [] });
		expect(hasStyle(tb, border, mBorder)).toBe(true);
		expect(hasStyle(tb, sticky, mBorder)).toBe(false);
	});

	it('on mobile, a mobile style wins, and its compliments suppress the default', () => {
		Platform.isDesktop = false;
		const tb = toolbar({ defaultStyles: [border], mobileStyles: [mLeft] });
		// has Left: asking about Left is true, asking about Right (its
		// compliment) is false rather than falling back to the default
		expect(hasStyle(tb, border, mLeft)).toBe(true);
		expect(hasStyle(tb, border, mRight)).toBe(false);
	});

	it('on mobile, with no compliment present, falls back to the default style', () => {
		Platform.isDesktop = false;
		const tb = toolbar({ defaultStyles: [border], mobileStyles: [] });
		expect(hasStyle(tb, border, mBorder)).toBe(true);
	});
});

describe('toolbarHasMenu', () => {
	const toolbarWith = (items: unknown[]) => ({ items }) as unknown as ToolbarSettings;

	it('is true only for an item of type Menu with a link', () => {
		expect(toolbarHasMenu(toolbarWith([{ linkAttr: { type: ItemType.Menu }, link: 'some-toolbar' }]))).toBe(true);
		expect(toolbarHasMenu(toolbarWith([{ linkAttr: { type: ItemType.Menu }, link: '' }]))).toBe(false);
		expect(toolbarHasMenu(toolbarWith([{ linkAttr: { type: ItemType.Uri }, link: 'https://example.com' }]))).toBe(false);
		expect(toolbarHasMenu(toolbarWith([]))).toBe(false);
	});
});

describe('getLinkUiTarget', () => {
	it('returns undefined without an event or modifiers', () => {
		expect(getLinkUiTarget(undefined)).toBeUndefined();
		expect(getLinkUiTarget(new MouseEvent('click'))).toBeUndefined();
	});

	it('middle-click opens a tab', () => {
		expect(getLinkUiTarget(new MouseEvent('auxclick', { button: 1 }))).toBe('tab');
	});

	it('Ctrl/Cmd-click combinations choose tab, split, and window', () => {
		// the mock is Linux, so Ctrl is the modifier
		expect(getLinkUiTarget(new MouseEvent('click', { ctrlKey: true }))).toBe('tab');
		expect(getLinkUiTarget(new MouseEvent('click', { ctrlKey: true, altKey: true }))).toBe('split');
		expect(getLinkUiTarget(new MouseEvent('click', { ctrlKey: true, altKey: true, shiftKey: true }))).toBe('window');
	});
});

describe('getViewId', () => {
	it('combines leaf id, file path, and (for markdown) view mode', () => {
		// obsidian-test-mocks: views are built through the mock factories,
		// starting from a configured in-memory app.
		type MockApp = typeof import('obsidian-test-mocks/obsidian').App;
		type MockLeaf = typeof import('obsidian-test-mocks/obsidian').WorkspaceLeaf;
		type MockView = typeof import('obsidian-test-mocks/obsidian').MarkdownView;
		const app = (App as unknown as MockApp).createConfigured__({
			files: { 'Notes/Today.md': '# Today' },
		});
		const leaf = (WorkspaceLeaf as unknown as MockLeaf).create2__(app, 'test-leaf');
		// The mocks store the leaf id internally (id__); production code
		// reads leaf.id (declared in src/Types/types.d.ts, as in real
		// Obsidian), so assign it, per the mocks' strict-proxy override
		// pattern: assign first, then reads work.
		(leaf as unknown as { id: string }).id = 'test-leaf';
		const view = (MarkdownView as unknown as MockView).create2__(leaf);
		view.file = app.vault.getFileByPath('Notes/Today.md');
		expect(getViewId(view as unknown as MarkdownView)).toBe('test-leaf Notes/Today.md source');
		expect(getViewId(null)).toBeUndefined();
		expect(getViewId(undefined)).toBeUndefined();
	});
});

describe('importArgs', () => {
	it('parses a JSON-like argument string', () => {
		expect(importArgs('count: 2, name: hello')).toEqual({ value: { count: 2, name: 'hello' } });
	});

	it('reports an error instead of throwing on bad input', () => {
		// importArgs logs the error it reports; silence it so the
		// test run stays clean, and assert the report happened.
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const result = importArgs('name: "unterminated');
			expect(result.value).toBeNull();
			expect(result.error).toBeTruthy();
			expect(errorSpy).toHaveBeenCalled();
		} finally {
			errorSpy.mockRestore();
		}
	});
});

describe('getNewToolbarDefaultStyles', () => {

	it('uses glass instead of border on macOS and iOS', () => {
		Platform.isMacOS = true;
		expect(getNewToolbarDefaultStyles()).toEqual(['glass', 'even', 'sticky']);
		Platform.isMacOS = false;
		Platform.isIosApp = true;
		expect(getNewToolbarDefaultStyles()).toEqual(['glass', 'even', 'sticky']);
	});

	it('keeps border on other platforms', () => {
		expect(getNewToolbarDefaultStyles()).toEqual(['border', 'even', 'sticky']);
	});

});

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

describe('itemMatchesSearch', () => {
	function makeItem(partial: Partial<ToolbarItemSettings>): ToolbarItemSettings {
		return { ...DEFAULT_ITEM_SETTINGS, ...partial, linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, ...partial.linkAttr } };
	}

	it('matches a menu item with no label or tooltip by its toolbar name', () => {
		const item = makeItem({ link: 'a-toolbar-uuid', linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Menu } });
		expect(itemMatchesSearch(item, 'Writing tools', 'writing')).toBe(true);
		expect(itemMatchesSearch(item, 'Writing tools', 'reading')).toBe(false);
	});

	it('matches a group item, which has no label, tooltip, or icon', () => {
		const item = makeItem({ link: 'a-toolbar-uuid', linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Group } });
		expect(itemMatchesSearch(item, 'Writing tools', 'tools')).toBe(true);
	});

	it('matches an icon-less file item by its file name', () => {
		const item = makeItem({ link: 'Notes/Meeting notes.md', linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.File } });
		expect(itemMatchesSearch(item, 'Meeting notes', 'meeting')).toBe(true);
	});

	it('still matches on label, tooltip, link, and description', () => {
		const item = makeItem({ label: 'Bold', tooltip: 'Make bold', link: 'editor:toggle-bold', description: 'Formatting' });
		expect(itemMatchesSearch(item, '', 'bold')).toBe(true);
		expect(itemMatchesSearch(item, '', 'toggle')).toBe(true);
		expect(itemMatchesSearch(item, '', 'formatting')).toBe(true);
		expect(itemMatchesSearch(item, '', 'italic')).toBe(false);
	});

	it('never matches an item with no usable name', () => {
		const item = makeItem({ link: 'a-toolbar-uuid', linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Menu } });
		expect(itemMatchesSearch(item, '', 'a-toolbar')).toBe(false);
		expect(itemMatchesSearch(item, '', '')).toBe(false);
	});
});

describe('commandMatchesSearch', () => {
	function makeCommand(partial: Partial<Command> & { aliases?: string[] }): Command {
		return { id: 'app:open-settings', name: 'Open settings', ...partial } as Command;
	}

	it('matches on the command name', () => {
		const command = makeCommand({});
		expect(commandMatchesSearch(command, 'settings')).toBe(true);
		expect(commandMatchesSearch(command, 'open set')).toBe(true);
	});

	it('matches on an alias when the name does not match', () => {
		const command = makeCommand({ aliases: ['preferences'] });
		expect(commandMatchesSearch(command, 'preferences')).toBe(true);
		expect(commandMatchesSearch(command, 'pref')).toBe(true);
	});

	it('behaves as name-only search when there are no aliases', () => {
		const command = makeCommand({});
		expect(commandMatchesSearch(command, 'preferences')).toBe(false);
	});

	it('does not match when neither name nor aliases match', () => {
		const command = makeCommand({ aliases: ['preferences', 'options'] });
		expect(commandMatchesSearch(command, 'vault')).toBe(false);
	});

	it('ignores case in the name and aliases', () => {
		const command = makeCommand({ name: 'Open Settings', aliases: ['Preferences'] });
		expect(commandMatchesSearch(command, 'settings')).toBe(true);
		expect(commandMatchesSearch(command, 'preferences')).toBe(true);
	});

	it('matches everything on an empty search string', () => {
		expect(commandMatchesSearch(makeCommand({}), '')).toBe(true);
		expect(commandMatchesSearch(makeCommand({ aliases: ['preferences'] }), '')).toBe(true);
	});
});

describe('property name resolution', () => {
	it('isSamePropertyName ignores capitalization only', () => {
		expect(isSamePropertyName('Coordinates', 'coordinates')).toBe(true);
		expect(isSamePropertyName('tags', 'Tags')).toBe(true);
		expect(isSamePropertyName('coordinates', 'coordinate')).toBe(false);
	});

	it('resolvePropertyKey prefers an exact match', () => {
		const frontmatter = { Coordinates: 'capitalized', coordinates: 'lowercase' };
		expect(resolvePropertyKey(frontmatter, 'coordinates')).toBe('coordinates');
		expect(resolvePropertyKey(frontmatter, 'Coordinates')).toBe('Coordinates');
	});

	it('resolvePropertyKey falls back to a case-insensitive match', () => {
		expect(resolvePropertyKey({ Coordinates: 'x' }, 'coordinates')).toBe('Coordinates');
		expect(resolvePropertyKey({ coordinates: 'x' }, 'COORDINATES')).toBe('coordinates');
		expect(resolvePropertyKey({ other: 'x' }, 'coordinates')).toBeUndefined();
		expect(resolvePropertyKey(undefined, 'coordinates')).toBeUndefined();
	});

	it('getPropertyValue reads regardless of capitalization', () => {
		expect(getPropertyValue({ Coordinates: 'x' }, 'coordinates')).toBe('x');
		expect(getPropertyValue({ Coordinates: 'a', coordinates: 'b' }, 'coordinates')).toBe('b');
		expect(getPropertyValue({ Coordinates: null }, 'coordinates')).toBeNull();
		expect(getPropertyValue(undefined, 'coordinates')).toBeUndefined();
	});

	it('setPropertyValue updates an existing key under its own capitalization', () => {
		const frontmatter: Record<string, unknown> = { Coordinates: 'old' };
		setPropertyValue(frontmatter, 'coordinates', 'new');
		expect(frontmatter).toEqual({ Coordinates: 'new' });
	});

	it('setPropertyValue creates the key as given when no variant exists', () => {
		const frontmatter: Record<string, unknown> = { other: 'x' };
		setPropertyValue(frontmatter, 'Created', '2026-12-26');
		expect(frontmatter).toEqual({ other: 'x', Created: '2026-12-26' });
	});

	it('setPropertyValue does not collapse other variants on set', () => {
		const frontmatter: Record<string, unknown> = { NoteToolbar: 'old', notetoolbar: 'older' };
		setPropertyValue(frontmatter, 'notetoolbar', 'new');
		expect(frontmatter).toEqual({ NoteToolbar: 'old', notetoolbar: 'new' });
	});

	it('setPropertyValue with null removes every case variant', () => {
		const frontmatter: Record<string, unknown> = { NoteToolbar: 'a', notetoolbar: 'b', other: 'x' };
		setPropertyValue(frontmatter, 'NOTETOOLBAR', null);
		expect(frontmatter).toEqual({ other: 'x' });
	});
});
