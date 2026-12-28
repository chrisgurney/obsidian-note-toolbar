import NoteToolbarApi from 'Api/NoteToolbarApi';
import { describe, expect, it, vi } from 'vitest';

function makeApi(frontmatter: Record<string, unknown>) {
	const file = { path: 'note.md' };
	const renderToolbar = vi.fn(async () => undefined);
	const ntb = {
		app: {
			workspace: { getActiveFile: () => file },
			metadataCache: { getFileCache: () => ({ frontmatter }) },
			fileManager: {
				processFrontMatter: async (_file: unknown, update: (fm: Record<string, unknown>) => void) => update(frontmatter),
			},
		},
		settings: { toolbarProp: 'notetoolbar' },
		listeners: { metadata: { renderToolbar } },
	};
	return { api: new NoteToolbarApi(ntb as never), frontmatter, renderToolbar };
}

describe('getProperty / setProperty capitalization', () => {
	it('getProperty reads a capitalized property', () => {
		const { api } = makeApi({ Coordinates: '1,2' });
		expect(api.getProperty('coordinates')).toBe('1,2');
	});

	it('setProperty updates the existing key instead of adding a duplicate', async () => {
		const { api, frontmatter } = makeApi({ Coordinates: 'old' });
		await api.setProperty('coordinates', 'new');
		expect(frontmatter).toEqual({ Coordinates: 'new' });
	});

	it('setProperty null removes every case variant', async () => {
		const { api, frontmatter } = makeApi({ NoteToolbar: 'a', notetoolbar: 'b', other: 'x' });
		await api.setProperty('notetoolbar', null);
		expect(frontmatter).toEqual({ other: 'x' });
	});

	it('setting the toolbar property in any capitalization re-renders immediately', async () => {
		const { api, renderToolbar } = makeApi({});
		await api.setProperty('NoteToolbar', 'My toolbar');
		expect(renderToolbar).toHaveBeenCalledTimes(1);
	});
});
