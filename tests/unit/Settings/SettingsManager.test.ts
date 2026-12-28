import { DEFAULT_ITEM_SETTINGS, ItemType, PositionType, ToolbarItemSettings, ToolbarSettings } from 'Settings/NoteToolbarSettings';
import SettingsManager from 'Settings/SettingsManager';
import { describe, expect, it, vi } from 'vitest';

function makeItem(overrides: Partial<ToolbarItemSettings>): ToolbarItemSettings {
	return {
		...DEFAULT_ITEM_SETTINGS,
		uuid: 'a0000000-0000-4000-8000-000000000001',
		icon: 'star',
		label: 'Item',
		tooltip: '',
		description: 'item description',
		hasCommand: true,
		inGallery: true,
		link: '',
		linkAttr: { type: ItemType.Command },
		visibility: { components: [] },
		...overrides,
	} as ToolbarItemSettings;
}

function makeToolbar(overrides: Partial<ToolbarSettings> = {}): ToolbarSettings {
	return {
		uuid: 'a0000000-0000-4000-8000-000000000010',
		name: 'My toolbar',
		category: 'Projects',
		commandPosition: PositionType.Floating,
		customClasses: 'my-class another',
		defaultItem: 'a0000000-0000-4000-8000-000000000002',
		defaultStyles: ['border'],
		description: 'toolbar description',
		hasCommand: true,
		icon: 'wrench',
		items: [
			makeItem({ uuid: 'a0000000-0000-4000-8000-000000000001', label: 'First' }),
			makeItem({ uuid: 'a0000000-0000-4000-8000-000000000002', label: 'Default' }),
		],
		mobileStyles: [],
		position: {},
		updated: '2026-01-01T00:00:00.000Z',
		...overrides,
	};
}

function makeManager(toolbars: ToolbarSettings[]) {
	const ntb = {
		commands: { updateToolbarCommand: vi.fn() },
		debug: vi.fn(),
		ribbon: { get: vi.fn(() => undefined), update: vi.fn() },
		settings: { icon: 'note-toolbar-pen-book', toolbars },
		saveData: vi.fn(async () => undefined),
		render: {
			removeActive: vi.fn(),
			renderForView: vi.fn(async () => undefined),
			updatePhoneNavbarVisibility: vi.fn(),
		},
	};
	return { manager: new SettingsManager(ntb as never), ntb, toolbars };
}

describe('duplicateToolbar', () => {
	it('copies category, icon, description, and custom classes, and resets identity fields', async () => {
		const toolbar = makeToolbar();
		const { manager, toolbars } = makeManager([toolbar]);

		const newUuid = await manager.duplicateToolbar(toolbar);
		const copy = toolbars.find(t => t.uuid === newUuid);

		expect(copy).toBeDefined();
		expect(copy?.uuid).not.toBe(toolbar.uuid);
		expect(copy?.name).not.toBe(toolbar.name);
		expect(copy?.name.startsWith('My toolbar ')).toBe(true);
		expect(copy?.category).toBe('Projects');
		expect(copy?.icon).toBe('wrench');
		expect(copy?.description).toBe('toolbar description');
		expect(copy?.customClasses).toBe('my-class another');
		expect(copy?.hasCommand).toBe(false);
		expect(copy?.updated).not.toBe(toolbar.updated);
	});

	it('remaps defaultItem to the duplicated item and keeps item descriptions', async () => {
		const toolbar = makeToolbar();
		const { manager, toolbars } = makeManager([toolbar]);

		const newUuid = await manager.duplicateToolbar(toolbar);
		const copy = toolbars.find(t => t.uuid === newUuid);

		expect(copy?.items).toHaveLength(2);
		expect(copy?.items.map(i => i.uuid)).not.toContain(toolbar.defaultItem);
		expect(copy?.defaultItem).toBe(copy?.items[1].uuid);
		expect(copy?.items[0].description).toBe('item description');
		expect(copy?.items[0].hasCommand).toBe(false);
		expect(copy?.items[0].inGallery).toBe(false);
	});

	it('leaves defaultItem null when there is none or it is not among the items', async () => {
		const noDefault = makeToolbar({ defaultItem: null });
		const { manager: managerA, toolbars: toolbarsA } = makeManager([noDefault]);
		const uuidA = await managerA.duplicateToolbar(noDefault);
		expect(toolbarsA.find(t => t.uuid === uuidA)?.defaultItem).toBeNull();

		const staleDefault = makeToolbar({ defaultItem: 'a0000000-0000-4000-8000-000000000099' });
		const { manager: managerB, toolbars: toolbarsB } = makeManager([staleDefault]);
		const uuidB = await managerB.duplicateToolbar(staleDefault);
		expect(toolbarsB.find(t => t.uuid === uuidB)?.defaultItem).toBeNull();
	});
});

describe('updateToolbarIdentity', () => {
	it('renames, re-sorts, updates the command, and bumps updated', async () => {
		const toolbar = makeToolbar({ name: 'Zebra' });
		const other = makeToolbar({ uuid: 'a0000000-0000-4000-8000-000000000011', name: 'Middle' });
		const { manager, ntb, toolbars } = makeManager([toolbar, other]);

		await manager.updateToolbarIdentity(toolbar, { name: 'Alpha' });

		expect(toolbars.map(t => t.name)).toEqual(['Alpha', 'Middle']);
		expect(ntb.commands.updateToolbarCommand).toHaveBeenCalledWith(toolbar, false);
		expect(toolbar.updated).not.toBe('2026-01-01T00:00:00.000Z');
	});

	it('clears description, icon, and category with empty values', async () => {
		const toolbar = makeToolbar();
		const { manager } = makeManager([toolbar]);

		await manager.updateToolbarIdentity(toolbar, { description: '', icon: '', category: '' });

		expect(toolbar.description).toBe('');
		expect(toolbar.icon).toBe('');
		expect(toolbar.category).toBeUndefined();
	});

	it('normalizes category casing against existing categories', async () => {
		const toolbar = makeToolbar({ category: undefined });
		const other = makeToolbar({ uuid: 'a0000000-0000-4000-8000-000000000011', category: 'Tools' });
		const { manager } = makeManager([toolbar, other]);

		await manager.updateToolbarIdentity(toolbar, { category: ' tools ' });

		expect(toolbar.category).toBe('Tools');
	});

	it('leaves unprovided fields untouched', async () => {
		const toolbar = makeToolbar();
		const { manager } = makeManager([toolbar]);

		await manager.updateToolbarIdentity(toolbar, { description: 'new' });

		expect(toolbar.name).toBe('My toolbar');
		expect(toolbar.icon).toBe('wrench');
		expect(toolbar.category).toBe('Projects');
	});

	it('updates the ribbon item when the icon changes', async () => {
		const toolbar = makeToolbar();
		const { manager, ntb } = makeManager([toolbar]);
		ntb.ribbon.get.mockReturnValue({ uuid: toolbar.uuid } as never);

		await manager.updateToolbarIdentity(toolbar, { icon: '' });

		expect(ntb.ribbon.update).toHaveBeenCalledWith(
			expect.objectContaining({ uuid: toolbar.uuid, icon: 'note-toolbar-pen-book' }));
	});
});

describe('newToolbar', () => {
	it('sets a normalized category', async () => {
		const other = makeToolbar({ category: 'Tools' });
		const { manager } = makeManager([other]);

		const toolbar = await manager.newToolbar('New', 'desc', 'star', ' tools ');

		expect(toolbar.category).toBe('Tools');
	});
});
