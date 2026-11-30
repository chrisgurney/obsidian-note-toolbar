import { ItemType } from "Settings/NoteToolbarSettings";

/**
 * Create-row definitions for the Add item modal: one row per creatable item
 * type, shown when the query matches any of its keywords. The row labels
 * live in ItemSuggestModal (literal t() calls, so the language-key check
 * can see them); keywords are matched case-insensitively by
 * matchesCreateRowKeywords().
 */
export interface CreateRowDefinition {
	type: ItemType;
	keywords: string[];
}

export const CREATE_ROW_DEFINITIONS: CreateRowDefinition[] = [
	{ type: ItemType.Command, keywords: ['command'] },
	{ type: ItemType.File, keywords: ['file'] },
	{ type: ItemType.Group, keywords: ['group'] },
	{ type: ItemType.Menu, keywords: ['menu'] },
	{ type: ItemType.JavaScript, keywords: ['javascript', 'js', 'script'] },
	{ type: ItemType.Dataview, keywords: ['dataview', 'query', 'script'] },
	{ type: ItemType.JsEngine, keywords: ['js engine', 'jsengine', 'engine', 'script'] },
	{ type: ItemType.Templater, keywords: ['templater', 'template', 'script'] },
	{ type: ItemType.Uri, keywords: ['uri', 'url', 'link'] },
];

/**
 * Returns true when the query matches any of the keywords: the keyword
 * contains the query (so typing a prefix still matches), or the query
 * contains the keyword as a whole word (so "create a file item" matches
 * "file", but "javascript" does not match the bare "script" keyword on
 * the other script rows). Single-character queries never match, so a
 * stray letter does not surface create rows.
 * @param query search string, case-insensitive
 * @param keywords keywords to match against
 */
export function matchesCreateRowKeywords(query: string, keywords: string[]): boolean {
	const q = query.trim().toLowerCase();
	if (q.length < 2) return false;
	const words = q.split(/[^a-z0-9]+/).filter(Boolean);
	return keywords.some(keyword =>
		keyword.includes(q) || words.includes(keyword) || (keyword.includes(' ') && q.includes(keyword))
	);
}
