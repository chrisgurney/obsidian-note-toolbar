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

function makeManager(toolbars: ToolbarSettings[]): { manager: SettingsManager, toolbars: ToolbarSettings[] } {
	const ntb = {
		debug: vi.fn(),
		settings: { toolbars },
		saveData: vi.fn(async () => undefined),
		render: {
			removeActive: vi.fn(),
			renderForView: vi.fn(async () => undefined),
			updatePhoneNavbarVisibility: vi.fn(),
		},
	};
	return { manager: new SettingsManager(ntb as never), toolbars };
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
