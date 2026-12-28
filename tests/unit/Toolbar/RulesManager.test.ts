/**
 * Property-name matching is case-insensitive: rule keys are stored in
 * Obsidian's lowercase canonical form, while frontmatter keys keep the
 * capitalization from the note.
 */
import { Rule, RuleCondition, RuleConjunction, RuleField, RuleOperator } from 'Settings/NoteToolbarSettings';
import RulesManager from 'Toolbar/RulesManager';
import { getPropertyValue } from 'Utils/Utils';
import { describe, expect, it, vi } from 'vitest';

const file = { path: 'note.md', name: 'note.md', basename: 'note' };

function makeManager(frontmatter: Record<string, unknown>, rules: Rule[] = [], toolbarProp = 'notetoolbar') {
	const toolbars = [{ uuid: 'toolbar-1', name: 'My toolbar' }];
	const ntb = {
		app: {
			workspace: { getActiveFile: () => file },
			metadataCache: { getFileCache: () => ({ frontmatter }) },
		},
		settings: { toolbarProp, toolbars, rules, defaultToolbar: '' },
		settingsManager: {
			getToolbar: (name: string) => toolbars.find((toolbar) => toolbar.name === name),
			getToolbarById: (id: string) => toolbars.find((toolbar) => toolbar.uuid === id),
		},
		// mirrors the real API, which resolves through the same helper
		api: { getProperty: (property: string) => getPropertyValue(frontmatter, property) },
		debug: vi.fn(),
	};
	return new RulesManager(ntb as never);
}

function propertyRule(operator: RuleOperator, value?: string): Rule[] {
	const condition: RuleCondition = { id: 'c1', field: RuleField.Property, key: 'coordinates', operator, value };
	return [{ id: 'r1', toolbar: 'toolbar-1', conjunction: RuleConjunction.And, conditions: [condition] }];
}

describe('property rule conditions', () => {
	it('is-not-empty matches a capitalized property', () => {
		const manager = makeManager({ Coordinates: '1,2' }, propertyRule(RuleOperator.IsNotEmpty));
		const [toolbar] = manager.getMappedToolbar({ Coordinates: '1,2' }, file as never);
		expect(toolbar?.name).toBe('My toolbar');
	});

	it('does-not-exist does not match a capitalized property', () => {
		const manager = makeManager({ Coordinates: '1,2' }, propertyRule(RuleOperator.DoesNotExist));
		const [toolbar] = manager.getMappedToolbar({ Coordinates: '1,2' }, file as never);
		expect(toolbar).toBeUndefined();
	});

	it('contains matches a capitalized property', () => {
		const manager = makeManager({ Coordinates: 'north' }, propertyRule(RuleOperator.Contains, 'NOR'));
		const [toolbar] = manager.getMappedToolbar({ Coordinates: 'north' }, file as never);
		expect(toolbar?.name).toBe('My toolbar');
	});

	it('tag conditions read a capitalized Tags property', () => {
		const condition: RuleCondition = { id: 'c1', field: RuleField.Tag, operator: RuleOperator.Contains, value: 'project' };
		const rules: Rule[] = [{ id: 'r1', toolbar: 'toolbar-1', conjunction: RuleConjunction.And, conditions: [condition] }];
		const manager = makeManager({ Tags: ['project'] }, rules);
		const [toolbar] = manager.getMappedToolbar({ Tags: ['project'] }, file as never);
		expect(toolbar?.name).toBe('My toolbar');
	});
});

describe('toolbar property', () => {
	it('matches a capitalized NoteToolbar property', () => {
		const manager = makeManager({ NoteToolbar: 'My toolbar' });
		const [toolbar, matchType] = manager.getMappedToolbar({ NoteToolbar: 'My toolbar' }, file as never);
		expect(toolbar?.name).toBe('My toolbar');
		expect(matchType).toBe('prop');
	});

	it('capitalized NoteToolbar none suppresses the toolbar', () => {
		const manager = makeManager({ NoteToolbar: 'none' }, propertyRule(RuleOperator.Exists));
		const [toolbar] = manager.getMappedToolbar({ NoteToolbar: 'none', Coordinates: '1,2' }, file as never);
		expect(toolbar).toBeUndefined();
	});

	it('toolbar property configured as Tags reads the tags list', () => {
		const manager = makeManager({ tags: ['My toolbar'] }, [], 'Tags');
		const [toolbar] = manager.getMappedToolbar({ tags: ['My toolbar'] }, file as never);
		expect(toolbar?.name).toBe('My toolbar');
	});
});
