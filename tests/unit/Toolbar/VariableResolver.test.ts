import VariableResolver from 'Toolbar/VariableResolver';
import { describe, expect, it } from 'vitest';

function makeResolver(frontmatter: Record<string, unknown>) {
	const ntb = {
		settings: { scriptingEnabled: false },
		app: { metadataCache: { getFileCache: () => ({ frontmatter }) } },
	};
	return new VariableResolver(ntb as never);
}

describe('prop_ variables', () => {
	it('resolve regardless of property capitalization', async () => {
		const resolver = makeResolver({ Coordinates: '1,2' });
		const file = { path: 'note.md', basename: 'note' };
		await expect(resolver.replaceVars('{{prop_coordinates}}', file as never, {} as never)).resolves.toBe('1,2');
		await expect(resolver.replaceVars('{{prop_COORDINATES}}', file as never, {} as never)).resolves.toBe('1,2');
	});

	it('stay blank when the property does not exist', async () => {
		const resolver = makeResolver({ other: 'x' });
		const file = { path: 'note.md', basename: 'note' };
		await expect(resolver.replaceVars('{{prop_coordinates}}', file as never, {} as never)).resolves.toBe('');
	});
});
