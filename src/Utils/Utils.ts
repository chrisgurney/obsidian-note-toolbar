import { EditorView, Rect } from "@codemirror/view";
import NoteToolbarPlugin from "main";
import { App, Command, Editor, FileView, ItemView, MarkdownView, MarkdownViewModeType, PaneType, Platform } from "obsidian";
import { COMMAND_DOES_NOT_EXIST, ComponentType, DefaultStyleType, ItemType, MOBILE_STYLE_COMPLIMENTS, MobileStyleType, ToolbarItemSettings, ToolbarSettings, ViewModeType, Visibility } from "Settings/NoteToolbarSettings";
import { ScriptArgsParser } from "./ScriptArgsParser";

export default class PluginUtils {

	constructor(
		private ntb: NoteToolbarPlugin
	) {}

	/** True while Obsidian's native interface is active. */
	hasNativeChrome(): boolean {
		return activeDocument.body.classList.contains('has-native-chrome');
	}

	/**
	 * Item visibility: Returns the values of the toggles to show in the UI based on the platform value provided;
	 * toggle values are the opposite of the Platform values.
	 * @param Visibility
	 * @returns booleans indicating whether to showOnDesktop, showOnMobile, showOnTablet, showInMode
	 */
	calcItemVisToggles(visibility: Visibility): [boolean, boolean, boolean, boolean] {
		const desktopHasComponents = hasVisibleComponents(visibility.desktop);
		const mobileHasComponents = hasVisibleComponents(visibility.mobile);
		const tabletHasComponents = hasVisibleComponents(visibility.tablet);

		let isVisibleInMode = true;
		const currentView = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
		if (currentView) {
			const currentMode = currentView.getMode();
			if (visibility.viewMode && visibility.viewMode != ViewModeType.All && visibility.viewMode !== currentMode as ViewModeType) {
				isVisibleInMode = false;
			}
		}

		return [desktopHasComponents, mobileHasComponents, tabletHasComponents, isVisibleInMode];
	}

	/**
	 * Returns the index of the item in the toolbar that *would be* where the mouse was clicked.
	 * @param event 
	 * @returns 
	 */
	calcToolbarItemIndex(event: MouseEvent): number | undefined {
		const toolbarListEl = this.ntb.el.getToolbarListEl();
		if (!toolbarListEl) return;

		const children = Array.from(toolbarListEl.children) as HTMLElement[];
		const rects = children.map(el => el.getBoundingClientRect());
		const { clientX: x, clientY: y } = event;

		const itemRow = rects.filter(r => y >= r.top && y <= r.bottom);
		const findEl = (r: DOMRect | undefined): HTMLElement | undefined =>
			r ? children[rects.indexOf(r)] : undefined; // helper

		const mouseEl = findEl(itemRow.find(r => x >= r.left && x <= r.right));
		const leftEl = findEl(itemRow.filter(r => r.right <= x).pop());
		const rightEl = findEl(itemRow.find(r => r.left > x));

		// plugin.debug('Item under cursor:', mouseEl || null);
		// plugin.debug('Left:', leftEl || null);
		// plugin.debug('Right:', rightEl || null);

		const getIndex = (el?: HTMLElement): number | undefined =>
			el?.dataset.index ? Number(el.dataset.index) : undefined;

		return getIndex(mouseEl) ?? getIndex(leftEl) ?? getIndex(rightEl);
	}

	/**
	 * Determines whether any toolbar should be visible for the given view type.
	 * @param itemView ItemView to check.
	 * @returns `true` if the toolbar should be visible, otherwise `false`.
	 */
	hasToolbarForItemView(itemView: ItemView): boolean {
		return this.hasToolbarForViewType(itemView.getViewType());
	}

	/**
	 * Determines whether any toolbar should be visible for the given view type.
	 * @param viewType Type of the current view.
	 * @returns `true` if the toolbar should be visible, otherwise `false`.
	 */
	hasToolbarForViewType(viewType: string): boolean {
		if (this.ntb.settings.showToolbarInOther.includes(viewType)) return true;

		const viewSettings: Record<string, boolean | undefined> = {
			'audio': this.ntb.settings.showToolbarIn.audio,
			'bases': this.ntb.settings.showToolbarIn.bases,
			'beautitab-react-view': this.ntb.settings.emptyViewToolbar !== undefined,
			'canvas': this.ntb.settings.showToolbarIn.canvas,
			'empty': this.ntb.settings.emptyViewToolbar !== undefined,
			'home-tab-view': this.ntb.settings.emptyViewToolbar !== undefined,
			'image': this.ntb.settings.showToolbarIn.image,
			'kanban': this.ntb.settings.showToolbarIn.kanban,
			'markdown': true,
			'pdf': this.ntb.settings.showToolbarIn.pdf,
			'video': this.ntb.settings.showToolbarIn.video,
			'webviewer': this.ntb.settings.webviewerToolbar !== undefined
		};

		if (!(viewType in viewSettings)) return false;

		return viewSettings[viewType] !== false;
	}

	/**
	 * Returns the active view for markdown, empty tab, and other file types.
	 * @returns FileView, MarkdownView, ItemView, or `null`.
	 */
	getActiveView(): FileView | MarkdownView | ItemView | null {
		let activeView: FileView | MarkdownView | ItemView | null = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
		if (!activeView) activeView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		if (!activeView) activeView = this.ntb.app.workspace.getActiveViewOfType(FileView);
		return activeView;
	}

	/**
	 * Returns the name of a command based on its ID, if known.
	 * @param commandId command ID to look up
	 * @returns name of command; undefined otherwise
	 */
	getCommandNameById(commandId: string): string | undefined {
		const availableCommands: Command[] = Object.values(this.ntb.app.commands.commands);
		const matchedCommand = availableCommands.find(command => command.id === commandId);
		return matchedCommand ? matchedCommand.name : undefined;
	}

	/**
	 * Get command ID by name.
	 * @param commandName name of the command to look for.
	 * @returns command ID or undefined.
	 */
	getCommandIdByName(commandName: string): string {
		const availableCommands: Command[] = Object.values(this.ntb.app.commands.commands);
		const matchedCommand = availableCommands.find(command => command.name === commandName);
		return matchedCommand ? matchedCommand.id : COMMAND_DOES_NOT_EXIST;
	}

	/**
	 * Get the current cursor position, or editor selection (with a fallback to Preview mode).
	 * 
	 * @returns cursor position, or `undefined` if we're not showing an editor, or it does not have focus.
	 */
	getCursorPosition(): Rect | undefined {

		let result: Rect | undefined;

		// editor (preview mode) selection
		const activeView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		if (activeView instanceof MarkdownView && activeView.getMode() === 'preview') {
			const documentSelection = activeDocument.getSelection();
			if (documentSelection && documentSelection.rangeCount > 0 && !documentSelection.isCollapsed) {
				const range = documentSelection.getRangeAt(0);
				const rect = range.getBoundingClientRect();
				result = {
					top: rect.top,
					bottom: rect.bottom,
					left: rect.left,
					right: rect.right
				};
			}
		}
		// editor (editing mode) cursor, or selection
		else {
			// check if selection is in an embed
			const selectionNode = activeDocument.getSelection()?.focusNode;
			const element = (selectionNode as HTMLElement)?.closest ? 
				(selectionNode as HTMLElement) : 
				(selectionNode as Node)?.parentElement;
			const embedElement = element?.closest('.markdown-embed');

			if (embedElement) {
				// for embeds, use document selection like in preview mode
				const documentSelection = activeDocument.getSelection();
				if (documentSelection && documentSelection.rangeCount > 0 && !documentSelection.isCollapsed) {
					const range = documentSelection.getRangeAt(0);
					const rect = range.getBoundingClientRect();
					result = {
						top: rect.top,
						bottom: rect.bottom,
						left: rect.left,
						right: rect.right
					};
				}
			}
			else {
				const editor: Editor | undefined = this.ntb.app.workspace.activeEditor?.editor;
				
				// TODO: support other file types here?
				if (!editor) return;
				
				const editorView = editor.cm as EditorView;
				const cursorOffset = editor.posToOffset(editor.getCursor());
				const cursorCoords = editorView.coordsAtPos(cursorOffset);
		
				if (cursorCoords) {
					result = {
						top: cursorCoords.top,
						bottom: cursorCoords.bottom,
						left: cursorCoords.left,
						right: cursorCoords.right
					}
				}
		
				// if there's an editor selection, return the bounding box of the selection
				const selection = editor.getSelection();
				if (selection) {
					const selectionRange = editor.listSelections()[0];
					const fromOffset = editor.posToOffset(selectionRange.anchor);
					const toOffset = editor.posToOffset(selectionRange.head);
					
					const startCoords = editorView.coordsAtPos(fromOffset);
					const endCoords = editorView.coordsAtPos(toOffset);
					
					if (startCoords && endCoords) {
						result = {
							top: Math.min(startCoords.top, endCoords.top),
							bottom: Math.max(startCoords.bottom, endCoords.bottom),
							left: Math.min(startCoords.left, endCoords.left),
							right: Math.max(startCoords.right, endCoords.right)
						}
					}
				}
			}

		}

		return result;
	}

	getEventPosition(event: MouseEvent): Rect | undefined {
		if (!event) return;
		return {
			top: event.clientY,
			bottom: event.clientY,
			left: event.clientX,
			right: event.clientX
		};
	}

	/**
	 * Returns a list of plugin IDs for any commands not recognized in the given toolbar.
	 * @param toolbar ToolbarSettings to check for command usage
	 * @returns an array of plugin IDs that are invalid, or an empty array otherwise
	 */
	getInvalidCommandsForToolbar(toolbar: ToolbarSettings): string[] {
		return toolbar.items
			.filter(item =>
				item.linkAttr.type === ItemType.Command && !(item.linkAttr.commandId in this.ntb.app.commands.commands)
			)
			.map(item => item.linkAttr.commandId.split(':')[0].trim());
	}

	/**
	 * Gets the view mode of the most recent leaf.
	 * @returns MarkdownViewModeType or undefined, if not available.
	 */
	getRecentViewMode(): MarkdownViewModeType | undefined {
		let latestMode: MarkdownViewModeType | undefined = undefined;
		const leaf = this.ntb.app.workspace.getMostRecentLeaf();
		const activeView = leaf ? leaf.view as MarkdownView : null;
		if (activeView && activeView instanceof MarkdownView) {
			latestMode = activeView.getMode();
		}
		return latestMode;
	}

	/**
	 * Get the position for displaying UI elements.
	 * @param position The type of position to retrieve. Defaults to `pointer`.
     * `cursor`: editor cursor or selection position (falls back to pointer position, e.g., if editor is not in focus);
	 * `pointer`: mouse/pointer position;
	 * `toolbar`: last clicked toolbar element position (falls back to pointer or cursor position)
	 * @returns A Rect object with the position coordinates, or undefined if unable to determine
	 */
	getPosition(position: 'cursor' | 'pointer' | 'toolbar' = 'pointer'): Rect | undefined {
		// 'pointer' position
		const pointerPos: Rect = { 
			left: this.ntb.listeners.doc.pointerX, right: this.ntb.listeners.doc.pointerX,
			top: this.ntb.listeners.doc.pointerY, bottom: this.ntb.listeners.doc.pointerY 
		};
		if (position === 'pointer') return pointerPos;

		// 'cursor' position, with fallback to 'pointer'
		const cursorPos = this.getCursorPosition();
		if (position === 'cursor') {
			const cursorIsZero = cursorPos && cursorPos.left === 0 && cursorPos.top === 0;
			if (cursorIsZero) this.ntb.debug('getPosition: cursor not found, falling back to pointer position');
			return cursorPos ?? pointerPos;
		};
		
		// 'toolbar' position (i.e., last clicked element), with fallback to 'pointer' or `cursor` (if pointer is zero)
		const pointerIsZero = pointerPos.left === 0 && pointerPos.top === 0;
		// this.ntb.debug('lastClickPos:', this.ntb.render.lastClickedPos, 'pointerPos:', pointerPos, 'cursorPos:', cursorPos);
		return this.ntb.render.lastClickedPos ?? (!pointerIsZero ? pointerPos : cursorPos);
	}

    /**
     * Gets the selected text, or the word at the cursor position. Only works in markdown editing or reading modes.
	 * 
	 * @see INoteToolbarApi.getSelection
	 * @param previewOnly set to `true` to only return select text in Preview mode or in embeds (useful for text toolbars).
	 * @param wordAtCursor set to `true` to return word under the cursor, if there is no selection 
	 */
	getSelection(previewOnly: boolean = false, wordAtCursor: boolean = true): string {

		const editor = this.ntb.app.workspace.activeEditor?.editor;
		const view = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		
		if (view instanceof MarkdownView) {
			const mode = view.getMode();
			const isPreviewMode = mode === 'preview';
			
			// check if selection is in an embed (for editing mode)
			let isInEmbed = false;
			if (!isPreviewMode) {
				const selectionNode = activeDocument.getSelection()?.focusNode;
				const element = (selectionNode as HTMLElement)?.closest ? 
					(selectionNode as HTMLElement) : 
					(selectionNode as Node)?.parentElement;
				isInEmbed = !!element?.closest('.markdown-embed');
			}
			
			// if previewOnly flag is set, only return selection for preview mode or embeds
			if (previewOnly && !isPreviewMode && !isInEmbed) {
				return '';
			}
			
			// in preview mode or in an embed, use document selection
			if (isPreviewMode || isInEmbed) {
				const documentSelection = activeDocument.getSelection();
				const selectedText = documentSelection?.toString().trim();
				if (selectedText) return selectedText;
			}
			
			// in editing mode (not in embed), use editor selection
			if (!isPreviewMode && !isInEmbed && editor) {
				const selection = editor.getSelection();
				if (selection) return selection;

				// or return word at cursor, if there is one
				const cursor = editor.getCursor();
				const wordRange = editor.wordAt(cursor);
				if (wordRange && wordAtCursor) return editor.getRange(wordRange.from, wordRange.to);
			}
		}

		return '';
	}

	/**
	 * Returns true if the current view matches the given view type.
	 * @param viewType type of view (e.g., `markdown`, `bases`).
	 * @returns true if the current view type matches the given one.
	 */
    hasView(viewType: string): boolean {
        const currentView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
        return currentView?.getViewType() === viewType;
    }

	/**
	 * Returns true if the given toolbar has any visible items for the current platform and view mode.
	 * @param toolbar ToolbarSettings to check.
	 * @returns true if there are visible items; false otherwise.
	 */
	hasVisibleItems(toolbar: ToolbarSettings): boolean {
		const platform = Platform.isDesktop ? 'desktop' : (Platform.isTablet ? 'tablet' : 'mobile');
		const currentView = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
		let currentMode: string | undefined = undefined;
		if (currentView) currentMode = currentView.getMode();
		return toolbar.items.some(item => {
			const platformComponents = item.visibility[platform]?.components || [];
			const hasVisibleComponents = platformComponents.length > 0;
			const modeVisible = !currentMode || !item.visibility.viewMode || (item.visibility.viewMode === ViewModeType.All || item.visibility.viewMode === currentMode as ViewModeType);
			return hasVisibleComponents && modeVisible;
		});
	}

}

/**
 * Adds the given component to the given visibility prop.
 * @param platform platform visibility to add to
 * @param component component to add
 */
export function addComponentVisibility(platform: { components: ComponentType[] }, component: ComponentType) {
	if (platform) {
		if (!platform.components.includes(component)) {
			platform.components.push(component);
		}
	}
}

/**
 * Utility to swap item in an array, used with list controls I borrowed from Templater.
 * @author SilentVoid13 (Templater Plugin) 
 * @link https://github.com/SilentVoid13/Templater/blob/master/src/settings/Settings.ts#L481
*/
export function arraymove<T>(arr: (T | string)[], fromIndex: number, toIndex: number): void {
	if (toIndex < 0 || toIndex === arr.length) {
		return;
	}
	const element = arr[fromIndex];
	arr[fromIndex] = arr[toIndex];
	arr[toIndex] = element;
}

/**
 * Component visibility: Returns booleans indicating whether to show each component in a link, for all platforms. 
 * @param visibility 
 */
export function calcComponentVisToggles(visibility: Visibility) {
	const desktopComponents = hasComponents(visibility.desktop);
	const mobileComponents = hasComponents(visibility.mobile);
	const tabletComponents = hasComponents(visibility.tablet);
	return desktopComponents.concat(mobileComponents, tabletComponents);
}

/**
 * Returns an error's args into callout text.
 * @param args 
 * @param callout 
 * @returns 
 */
export function formatSidebarError(args: unknown[], callout?: string): string {

	const formatError = (args: unknown[]): string => args.map(arg => {
		if (arg instanceof Error) { return arg.stack ?? arg.message; }
		if (typeof arg === 'string') { return arg; }
		try {
			return JSON.stringify(arg, null, 2);
		} catch {
			return String(arg);
		}
	}).join(' ');

	const content = formatError(args);

	return callout
		? `> [!${callout}] ${callout}\n> ${content.replace(/\n/g, '\n> ')}`
		: content;
};

/**
 * Returns the text for a toolbar item.
 * @param ntb Plugin instance.
 * @param toolbarItem Item to return text for.
 * @param ignoreVars If true, function tries to return any text that does not include vars/expressions. Default is `false`.
 * @returns The resolved text for the toolbar item, or an empty string.
 */
export function getItemText(ntb: NoteToolbarPlugin, toolbarItem: ToolbarItemSettings, ignoreVars: boolean = false): string {
	if (ignoreVars) {
		return getItemDisplayText(ntb, toolbarItem);
	}
    return toolbarItem.label || toolbarItem.tooltip || '';
}

/**
 * Derives a fallback name for an item from what it does: the name of the
 * command it runs, or of what it opens; falling back to its icon's name.
 * Used when an item has neither a label nor a tooltip.
 * @param ntb NoteToolbarPlugin instance.
 * @param item ToolbarItemSettings to derive a name for.
 * @returns derived name, or an empty string if nothing usable is available.
 */
export function getItemFallbackName(ntb: NoteToolbarPlugin, item: ToolbarItemSettings): string {

	if (item.linkAttr.type === ItemType.Command && item.linkAttr.commandId) {
		return ntb.app.commands.commands[item.linkAttr.commandId]?.name ?? '';
	}

	switch (item.linkAttr.type) {
		case ItemType.Group:
		case ItemType.Menu: {
			return ntb.settingsManager.getToolbar(item.link)?.name ?? '';
		}
		case ItemType.File:
		case ItemType.Folder: {
			const baseName = item.link.split('#')[0].split('/').filter(part => part !== '').last() ?? '';
			return item.linkAttr.type === ItemType.File ? baseName.replace(/\.md$/, '') : baseName;
		}
		case ItemType.Uri: {
			try {
				const url = new URL(item.link);
				return (url.protocol === 'http:' || url.protocol === 'https:') ? url.hostname : '';
			}
			catch {
				return '';
			}
		}
		default: {
			break;
		}
	}

	// last resort: the icon's name, as words (e.g. "arrow-up" reads as "Arrow up")
	return item.icon ? item.icon.replace(/-/g, ' ').replace(/^./, char => char.toLocaleUpperCase()) : '';

}

/**
 * Icon representing command items.
 * @returns icon id
 */
export function getCommandIcon(): string {
	return (Platform.isMacOS || Platform.isIosApp) ? 'command' : 'terminal';
}

/**
 * Default styles for a newly created toolbar.
 * @returns style ids for the current platform
 */
export function getNewToolbarDefaultStyles(): string[] {
	// glass replaces border on Apple platforms
	const isApplePlatform = Platform.isMacOS || Platform.isIosApp;
	return [isApplePlatform ? DefaultStyleType.Glass : DefaultStyleType.Border, DefaultStyleType.Even, DefaultStyleType.Sticky];
}

/**
 * Default icon for a newly created item of the given type.
 * @param itemType ItemType to get the default icon for
 * @returns icon id, or empty string for no default
 */
export function getDefaultItemIcon(itemType: ItemType): string {
	switch (itemType) {
		case ItemType.Command:
			return getCommandIcon();
		case ItemType.File:
			return 'file';
		case ItemType.Uri:
			return 'globe';
		case ItemType.Dataview:
		case ItemType.JavaScript:
		case ItemType.JsEngine:
			return 'scroll';
		case ItemType.Templater:
			return 'templater-icon';
		case ItemType.Menu:
			return 'menu';
		default:
			return '';
	}
}

/**
 * Returns true if an item matches a search string.
 * @param item ToolbarItemSettings to check.
 * @param fallbackName the item's fallback name, from getItemFallbackName.
 * @param searchString provided search string, lowercased.
 * @returns true if match; false otherwise.
 */
export function itemMatchesSearch(item: ToolbarItemSettings, fallbackName: string, searchString: string): boolean {
	const itemName = item.label || item.tooltip || fallbackName || (item.icon ? item.link : '');
	if (!itemName) return false;
	const itemStrings = `${item.label} ${item.tooltip} ${item.link} ${item.description ?? ''} ${fallbackName}`.toLowerCase();
	return itemStrings.includes(searchString);
}

/**
 * Returns true if a command's name or aliases match a search string.
 * @param searchString provided search string, lowercased.
 */
export function commandMatchesSearch(command: Command, searchString: string): boolean {
	// aliases are not in the obsidian types yet, and absent before 1.16.2
	const aliases = (command as Command & { aliases?: string[] }).aliases ?? [];
	return command.name.toLowerCase().includes(searchString)
		|| aliases.some(alias => alias.toLowerCase().includes(searchString));
}

/**
 * Returns the best display text for a toolbar item without resolving
 * variables: the label if it has none, else the tooltip if it has none,
 * else what the item does, else its link or command ID. Used where a title
 * is needed synchronously and raw variables must not show.
 * @param ntb Plugin instance.
 * @param item ToolbarItemSettings to derive text for.
 * @returns display text, or an empty string if nothing usable is available.
 */
export function getItemDisplayText(ntb: NoteToolbarPlugin, item: ToolbarItemSettings): string {
	const label = item.label ?? '';
	if (label && !ntb.vars.hasVars(label)) return label;
	const tooltip = item.tooltip ?? '';
	if (tooltip && !ntb.vars.hasVars(tooltip)) return tooltip;
	return getItemFallbackName(ntb, item)
		|| (item.linkAttr.type === ItemType.Command && item.linkAttr.commandId
			? item.linkAttr.commandId
			: item.link);
}

/**
 * Gets a new UUID.
 * @returns string UUID
 */
export function getUUID(): string {
	// ensure the first character is a letter to avoid issues with CSS selectors
	let uuid: string;
	do {
		uuid = window.crypto.randomUUID();
	} while (!/^[a-f]/.test(uuid));
	return uuid;
}

/**
 * Gets the position of the given element. Should probably use only if not available otherwise.
 * @param element to get position of
 * @returns x, y position
 */
export function getElementPosition(element: HTMLElement): { x: number, y: number } {
    const rect = element.getBoundingClientRect();
    return {
        x: rect.left + activeWindow.scrollX,
        y: rect.top + activeWindow.scrollY
    };
}

/**
 * Determines where to open a link given any modifiers used on link activation.
 * @param event MouseEvent or KeyboardEvent
 * @returns PaneType or undefined
 */
export function getLinkUiTarget(event: MouseEvent | KeyboardEvent | undefined): PaneType | undefined {
	let linkDest: PaneType | undefined = undefined;
	if (event) {
		// check if middle button was clicked
		if (event instanceof MouseEvent && event.type === 'auxclick' && event.button === 1) {
			linkDest = 'tab';
		}
		else {
			// check if modifier keys were pressed on click, to fix #91
			// rules per: https://help.obsidian.md/User+interface/Tabs#Open+a+link
			const modifierPressed = (Platform.isWin || Platform.isLinux) ? event?.ctrlKey : event?.metaKey;
			if (modifierPressed) {
				linkDest = event?.altKey ? (event?.shiftKey ? 'window' : 'split') : 'tab';
			}
		}
	}
	return linkDest;
}

/**
 * Gets a unique ID for the current view.
 * @param view to get the identifer for
 * @returns ID string, consisting of the leaf's ID and the view's file path
 */
export function getViewId(view: ItemView | null | undefined): string | undefined {
	let viewId = undefined;
	if (view instanceof FileView || view instanceof MarkdownView) {
		viewId = `${view.leaf.id} ${view.file?.path}`;
		if (view instanceof MarkdownView) viewId += ` ${view.getMode()}`;
	}
	return viewId;
}

/**
 * Local function to effectively convert component strings to booleans.
 * @param platform platform visibiliity to get
 * @returns booleans indicating whether there's an icon and a label, for each desktop, mobile, and tablet
 */
function hasComponents(platform: { components: string[] }): [boolean, boolean] {
    let hasIcon = false;
    let hasLabel = false;

    if (platform) {
        hasIcon = platform.components.includes(ComponentType.Icon);
        hasLabel = platform.components.includes(ComponentType.Label);
    }

    return [hasIcon, hasLabel];
}

/**
 * Local function to check if given visibility has any components or not, for use in determining whether or not 
 * we should show it on a given platform.
 * @param platform platform visibility to check
 * @returns true if it has components; false otherwise
 */
export function hasVisibleComponents(platform: { components: ComponentType[] }): boolean {
    return !!platform && platform.components.length > 0;
}

/**
 * Checks if the given toolbar has the given style.
 * @param toolbar toolbar to check if it has the given style.
 * @param defaultStyle default style string to check
 * @param mobileStyle mobile style string to check for, if the current platform is mobile (supercedes defaultStyle)
 * @returns true if the toolbar has the given style; false otherwise 
 */
export function hasStyle(toolbar: ToolbarSettings, defaultStyle: DefaultStyleType, mobileStyle: MobileStyleType): boolean {
	const isDefaultStyle = toolbar.defaultStyles.includes(defaultStyle);
	if (Platform.isDesktop) return isDefaultStyle;

	const isMobileStyle = toolbar.mobileStyles.includes(mobileStyle);
	if (isMobileStyle) return true;

	// get other styles that could override out the one provided (e.g., left -> right)
	const mobileCompliments = MOBILE_STYLE_COMPLIMENTS.find(list => list.includes(mobileStyle));
	// check for mobile styles in that list
	const hasMobileCompliment = mobileCompliments?.some(el => toolbar.mobileStyles.includes(el));

	// either there's a mobile style, otherwise use the default
	return hasMobileCompliment ? isMobileStyle : isDefaultStyle;
}

/**
 * Imports the given arguments string as if it were JSON, but allows for missing parens and quotes.
 * @param args JSON-like formatted string
 * @returns parsed arguments, or null if parsing fails
 */
export function importArgs(args: string): {
    value: Record<string, unknown> | null;
    error?: string;
} {
    try {
        return {
            value: new ScriptArgsParser(args).parse()
        };
    } catch (error) {
        console.error('importArgs:', error);
        return {
            value: null,
            error: error instanceof Error ? error.message : String(error)
        };
    }
}

/**
 * Inserts a string at the current cursor position.
 * @param app App
 * @param textToInsert thing to insert
 */
export function insertTextAtCursor(app: App, textToInsert: string) {
	const activeLeaf = app.workspace.getActiveViewOfType(MarkdownView);
	const editor = activeLeaf ? activeLeaf.editor : null;
	if (editor) {
		const cursor = editor?.getCursor();
		const text = String(textToInsert);
		editor.replaceRange(text, cursor);
		editor.setCursor(cursor.line, cursor.ch + text.length);
	}
}

/**
 * instanceof that also matches objects from other windows.
 */
export function isInstanceOf<T>(obj: unknown, ctor: abstract new (...args: never[]) => T): obj is T {
	const win = (obj as Node | null)?.ownerDocument?.defaultView ?? (obj as UIEvent | null)?.view ?? activeWindow;
	const realmCtor = (win as unknown as Record<string, unknown>)[ctor.name] as (abstract new (...args: never[]) => T) | undefined;
	return obj instanceof (realmCtor ?? ctor);
}

export function isUuid(value: string): boolean {
	const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	return uuidRegex.test(value);
}

/**
 * Check if a string is a valid URI.
 */
export function isValidUri(u: string): boolean {
	if (!u || u.trim() === "") return false;
    const trimmed = u.trim();

    // fix: ensure URI contains a valid scheme (e.g., "https://", "obsidian://", "app://");
	// this might prevent relative strings/fragments from passing as URIs on Android (#608)
    if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
        return false;
    }

    return URL.canParse(trimmed);
}

/**
 * Utility to move item in an array.
 */
export function moveElement<T>(array: T[], fromIndex: number, toIndex: number): void {
	if (fromIndex !== toIndex && fromIndex >= 0 && fromIndex < array.length && toIndex >= 0 && toIndex < array.length) {
		const element = array.splice(fromIndex, 1)[0];
		array.splice(toIndex, 0, element);
	}
}

/**
 * Issues a down-arrow event in order to put focus in menus (works in non-native menus only).
 */
export function putFocusInMenu() {
	window.setTimeout(() => {
		const downArrowEvent = new KeyboardEvent('keydown', {
			key: 'ArrowDown',
			code: 'ArrowDown',
			bubbles: true,
			cancelable: true
		});
		activeDocument.dispatchEvent(downArrowEvent);
	}, 50);
}

/**
 * Removes the given component from the given visibility prop.
 * @param platform platform visibility to remove from
 * @param component component to remove
 */
export function removeComponentVisibility(platform: { components: ComponentType[] }, component: ComponentType) {
	if (platform) {
        const index = platform.components.indexOf(component);
        if (index !== -1) {
            platform.components.splice(index, 1);
        }
    }
}

/**
 * Checks if the given toolbar has a menu (which refers to another toolbar).
 * @param toolbar ToolbarSettings to check for menu usage
 * @returns true if a menu is used in the toolbar; false otherwise
 */
export function toolbarHasMenu(toolbar: ToolbarSettings): boolean {
	return toolbar.items.some(item => 
		(item.linkAttr.type === ItemType.Menu) && (item.link)
	);
}

export interface ToolbarCategoryGroup {
	category: string | null;
	toolbars: ToolbarSettings[];
}

/** Groups toolbars by category, uncategorized first. */
export function groupToolbarsByCategory(toolbars: ToolbarSettings[]): ToolbarCategoryGroup[] {
	const uncategorized: ToolbarSettings[] = [];
	const groupsByKey = new Map<string, ToolbarCategoryGroup>();
	for (const toolbar of toolbars) {
		const category = toolbar.category?.trim();
		if (!category) {
			uncategorized.push(toolbar);
			continue;
		}
		const key = category.toLowerCase();
		let group = groupsByKey.get(key);
		if (!group) {
			group = { category, toolbars: [] };
			groupsByKey.set(key, group);
		}
		group.toolbars.push(toolbar);
	}
	const byName = (a: ToolbarSettings, b: ToolbarSettings) => a.name.localeCompare(b.name);
	uncategorized.sort(byName);
	const groups = Array.from(groupsByKey.values())
		.sort((a, b) => (a.category ?? '').localeCompare(b.category ?? ''));
	for (const group of groups) group.toolbars.sort(byName);
	return uncategorized.length > 0
		? [{ category: null, toolbars: uncategorized }, ...groups]
		: groups;
}

/** Returns the distinct toolbar categories, sorted. */
export function getToolbarCategories(toolbars: ToolbarSettings[]): string[] {
	return groupToolbarsByCategory(toolbars)
		.map((group) => group.category)
		.filter((category): category is string => category !== null);
}

/** True if two property names differ only by capitalization. */
export function isSamePropertyName(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/** Resolves a property name to the frontmatter key it matches, exact match first. */
export function resolvePropertyKey(frontmatter: Record<string, unknown> | undefined, property: string): string | undefined {
	if (!frontmatter) return undefined;
	if (property in frontmatter) return property;
	return Object.keys(frontmatter).find((key) => isSamePropertyName(key, property));
}

/** Gets a frontmatter value by property name, regardless of capitalization. */
export function getPropertyValue(frontmatter: Record<string, unknown> | undefined, property: string): unknown {
	const key = resolvePropertyKey(frontmatter, property);
	return key === undefined ? undefined : frontmatter?.[key];
}

/** Sets or removes (null) a frontmatter property, reusing an existing key's capitalization. */
export function setPropertyValue(frontmatter: Record<string, unknown>, property: string, value: unknown): void {
	if (value === null) {
		for (const key of Object.keys(frontmatter)) {
			if (isSamePropertyName(key, property)) delete frontmatter[key];
		}
		return;
	}
	frontmatter[resolvePropertyKey(frontmatter, property) ?? property] = value;
}

/** Normalizes a category value against existing categories. */
export function normalizeToolbarCategory(value: string, existingCategories: string[]): string | undefined {
	const category = value.trim();
	if (!category) return undefined;
	return existingCategories.find((existing) => existing.toLowerCase() === category.toLowerCase()) ?? category;
}

/**
 * Repeatedly calls a getter until it returns a value, waiting between attempts.
 * Tries the getter immediately, so there is no delay when the value already exists.
 * @param getValue a function returning the value to wait for, or null/undefined while it is not ready.
 * @param delays milliseconds to wait between attempts.
 * @returns the first truthy value, or null if the getter never returns one.
 */
export async function waitFor<T>(getValue: () => T | null | undefined, delays: number[] = [50, 100, 200, 400]): Promise<T | null> {
	for (const delay of delays) {
		const value = getValue();
		if (value) return value;
		await sleep(delay);
	}
	return getValue() ?? null;
}
