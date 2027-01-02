import NoteToolbarPlugin from "main";
import { Platform, SuggestModal, TFile } from "obsidian";
import { COMMAND_PREFIX_ITEM, DEFAULT_ITEM_SETTINGS, ErrorBehavior, GALLERY_DIVIDER_ID, ITEM_GALLERY_DIVIDER, ItemType, LINK_OPTIONS, LocalVar, t, ToolbarItemSettings, ToolbarSettings } from "Settings/NoteToolbarSettings";
import { commandMatchesSearch, getCommandIcon, getDefaultItemIcon, getItemFallbackName, itemMatchesSearch } from "Utils/Utils";
import ItemModal from "./ItemModal";
import ToolbarSuggestModal from "./ToolbarSuggestModal";

const COMMANDS_DIVIDER_ID = 'COMMANDS_DIVIDER';
const FILES_DIVIDER_ID = 'FILES_DIVIDER';
const TOOLBARS_DIVIDER_ID = 'TOOLBARS_DIVIDER';

/** Divider row uuids. */
const DIVIDER_IDS = new Set([GALLERY_DIVIDER_ID, COMMANDS_DIVIDER_ID, FILES_DIVIDER_ID, TOOLBARS_DIVIDER_ID]);

/** Maximum rows shown in any one of the new target sections. */
const MAX_TARGET_ROWS = 10;

/**
 * Create-row definitions for the Add item modal: one row per creatable item
 * type, shown when the query matches any of its keywords. Keywords are
 * matched case-insensitively by matchesCreateRowKeywords().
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

/**
 * The folder containing a file, for the suggestion sub-text; undefined for
 * vault-root files, which need no disambiguation.
 * @param path vault file path, e.g. "Notes/Meeting notes.md"
 */
export function getFileFolder(path: string): string | undefined {
	const slash = path.lastIndexOf('/');
	return slash > 0 ? path.slice(0, slash) : undefined;
}

/**
 * Returns true for the plugin's per-item commands ("Use item: ..."), which
 * the modal skips: the item itself already shows as an existing item.
 * Command ids in the registry are namespaced by plugin id
 * ("note-toolbar:use-toolbar-item-<uuid>"), so the prefix is matched after
 * the namespace.
 * @param commandId namespaced command id
 */
export function isPerItemCommandId(commandId: string): boolean {
	return commandId.slice(commandId.indexOf(':') + 1).startsWith(COMMAND_PREFIX_ITEM);
}

/**
 * `Default` = Just uses modal to select an item, with no additional changes to UI.
 * `New` = Show the new item option; for use from the toolbar context menu.
 * `QuickTools` = Executes the item versus just selecting it.
 */
export type ItemSuggestMode = 'Default' | 'New' | 'QuickTools';

/**
 * Collects the items shown for a toolbar in scoped Quick Tools.
 */
export function collectQuickToolsItems(
    toolbar: ToolbarSettings,
    getToolbar: (uuid: string) => ToolbarSettings | undefined,
    isVisible: (item: ToolbarItemSettings) => boolean
): ToolbarItemSettings[] {
    const items: ToolbarItemSettings[] = [];
    const seenItemIds = new Set<string>();
    const addItem = (item: ToolbarItemSettings) => {
        if (seenItemIds.has(item.uuid) || !isVisible(item)) return;
        if (item.linkAttr.type === ItemType.Menu && !getToolbar(item.link)) return;
        seenItemIds.add(item.uuid);
        items.push(item);
    };

    for (const item of toolbar.items) {
        if (item.linkAttr.type !== ItemType.Group) {
            addItem(item);
            continue;
        }
        if (!isVisible(item)) continue;
        const groupToolbar = getToolbar(item.link);
        if (!groupToolbar) continue;
        for (const groupItem of groupToolbar.items) {
            if (groupItem.linkAttr.type !== ItemType.Group) addItem(groupItem);
        }
    }
    return items;
}

export default class ItemSuggestModal extends SuggestModal<ToolbarItemSettings> {

    private activeFile: TFile | null;
    private hasResults: boolean = false;

    /** Uuid of the first action row below the sections, for its top spacing. */
    private actionRowsStartUuid: string | undefined;

    /** Uuid of the last leading action row, for the pair's bottom spacing. */
    private actionRowsEndUuid: string | undefined;

    private readonly NEW_ITEM: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'NEW_ITEM',
        label: t('setting.item-suggest-modal.option-new'),
        icon: 'plus'
    };

    private readonly BREAK_ITEM: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'NEW_ITEM',
        icon: 'lucide-corner-down-left',
        label: t('setting.item.option-break'),
        tooltip: t('setting.items.button-add-break-tooltip'),
        linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Break }
    };

    private readonly SEPARATOR_ITEM: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'NEW_ITEM',
        icon: 'note-toolbar-separator',
        label: t('setting.item.option-separator'),
        tooltip: t('setting.items.button-add-separator-tooltip'),
        linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Separator }
    };

    private readonly SPREADER_ITEM: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'NEW_ITEM',
        icon: 'move-horizontal',
        label: t('setting.item.option-spreader'),
        tooltip: t('setting.items.button-add-spreader-tooltip'),
        linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Spreader }
    };

    private readonly BROWSE_GALLERY_ITEM: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'OPEN_GALLERY',
        label: t('setting.item-suggest-modal.link-gallery'),
        icon: 'layout-grid'
    };

    private readonly COMMANDS_DIVIDER: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: COMMANDS_DIVIDER_ID
    };

    private readonly FILES_DIVIDER: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: FILES_DIVIDER_ID
    };

    private readonly TOOLBARS_DIVIDER: ToolbarItemSettings = {
        ...DEFAULT_ITEM_SETTINGS,
        uuid: TOOLBARS_DIVIDER_ID
    };

    /** Resolved divider labels. */
    private readonly DIVIDER_LABELS: Record<string, string> = {
        [GALLERY_DIVIDER_ID]: t('gallery.label-suggestions'),
        [COMMANDS_DIVIDER_ID]: t('setting.item-suggest-modal.label-commands'),
        [FILES_DIVIDER_ID]: t('setting.item-suggest-modal.label-files'),
        [TOOLBARS_DIVIDER_ID]: t('setting.item-suggest-modal.label-toolbars'),
    };

    /**
     * One "create a new X item" row per creatable type. Each row is a NEW_ITEM
     * pseudo-item carrying its type, so selecting one flows through the
     * existing empty-item path (with the script gates in openItemSuggestModal).
     */
    private readonly CREATE_ROWS: ToolbarItemSettings[] = CREATE_ROW_DEFINITIONS.map(definition => ({
        ...DEFAULT_ITEM_SETTINGS,
        uuid: 'NEW_ITEM',
        label: this.getCreateRowLabel(definition.type),
        icon: 'plus',
        linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: definition.type },
        description: this.getCreateRowDescription(definition.type)
    }));

    /**
     * Full translated label for a create row, one per type.
     */
    private getCreateRowLabel(type: ItemType): string {
        switch (type) {
            case ItemType.Command:
                return t('setting.item-suggest-modal.label-create-command');
            case ItemType.File:
                return t('setting.item-suggest-modal.label-create-file');
            case ItemType.Group:
                return t('setting.item-suggest-modal.label-create-group');
            case ItemType.Menu:
                return t('setting.item-suggest-modal.label-create-menu');
            case ItemType.JavaScript:
                return t('setting.item-suggest-modal.label-create-javascript');
            case ItemType.Dataview:
                return t('setting.item-suggest-modal.label-create-dataview');
            case ItemType.JsEngine:
                return t('setting.item-suggest-modal.label-create-js-engine');
            case ItemType.Templater:
                return t('setting.item-suggest-modal.label-create-templater');
            case ItemType.Uri:
                return t('setting.item-suggest-modal.label-create-uri');
            default:
                return '';
        }
    }

    /**
     * Honest labelling for script create rows: what the row needs before it
     * can be used. Shown under the row; cleared on duplication, so it never
     * lands on the created item.
     */
    private getCreateRowDescription(type: ItemType): string | undefined {
        switch (type) {
            case ItemType.JavaScript:
                // only note the requirement when scripting is off; when it is
                // on, the row needs nothing and shows no sub-text
                return this.ntb.settings.scriptingEnabled
                    ? undefined
                    : t('setting.item-suggest-modal.label-requires-scripting');
            case ItemType.Dataview:
            case ItemType.JsEngine:
            case ItemType.Templater:
                // only note what's actually missing: the plugin first, then scripting
                if (!this.ntb.adapters.hasPlugin(type)) {
                    return t('gallery.label-requires-plugin', { plugin: LINK_OPTIONS[type] });
                }
                return this.ntb.settings.scriptingEnabled
                    ? undefined
                    : t('setting.item-suggest-modal.label-requires-scripting');
            default:
                return undefined;
        }
    }

    /**
     * Creates a new modal.
     * @param ntb NoteToolbarPlugin
     * @param toolbarId string ID of the toolbar to optionally scope this ItemSuggestModal to
     * @oaram callback function to call when an item is selected
     * @param mode ItemSuggestMode to use
     * @param excludeToolbarId string ID of the toolbar to leave out of the toolbar rows (the toolbar being edited)
     * @param quickToolsParentToolbarIds toolbar IDs to return to from Quick Tools
     */
	constructor(
        private ntb: NoteToolbarPlugin,
        private toolbarId?: string,
        private callback?: (item: ToolbarItemSettings) => void,
        private mode: ItemSuggestMode = 'Default',
        private excludeToolbarId?: string,
        private quickToolsParentToolbarIds: string[] = []
    ) {

        super(ntb.app);
        this.modalEl.addClass("note-toolbar-setting-item-suggester-dialog");

        this.activeFile = ntb.app.workspace.getActiveFile();

        const toolbar = this.ntb.settingsManager.getToolbarById(toolbarId ?? null);

        const placeholder = toolbar
            ? t('setting.item-suggest-modal.placeholder-toolbar', { toolbar: toolbar.name, interpolation: { escapeValue: false } })
            : this.mode === 'QuickTools'
                ? t('setting.item-suggest-modal.placeholder-use')
                : t('setting.item-suggest-modal.placeholder');
        this.setPlaceholder(placeholder);

        const instructions = [];
        if (toolbarId) {
            instructions.push(
                {command: t('setting.item-suggest-modal.key-back'), purpose: t('setting.item-suggest-modal.instruction-back')},
            );
        }
        instructions.push(
            {command: t('setting.item-suggest-modal.key-navigate'), purpose: t('setting.item-suggest-modal.instruction-navigate')},
            {command: t('setting.item-suggest-modal.key-use'), purpose: (this.mode === 'QuickTools') ? t('setting.item-suggest-modal.instruction-use') : t('setting.item-suggest-modal.instruction-select')},
        );
        if (this.mode === 'QuickTools') {
            instructions.push(
                {command: (Platform.isWin || Platform.isLinux) ? t('setting.item-suggest-modal.key-edit-windows') : t('setting.item-suggest-modal.key-edit-macos'), purpose: t('setting.item-suggest-modal.instruction-edit')}
            );
        }
        instructions.push(
            {command: t('setting.item-suggest-modal.key-dismiss'), purpose: t('setting.item-suggest-modal.instruction-dismiss')}
        );
        this.setInstructions(instructions);

        if (this.mode === 'QuickTools') {
            // handle meta key selections
            this.scope.register(null, 'Enter', (event) => this.handleKeyboardSelection(event));
            // handle back navigation
            if (toolbarId) {
                this.scope.register(null, 'ArrowLeft', (event) => this.handleKeyboardSelection(event));
                this.scope.register(null, 'Backspace', (event) => this.handleKeyboardSelection(event));
            }
        }
    
        this.patchChooserToSkipDivider();

    }

    /**
     * Removes non-alphanumeric characters including emojis
     */ 
    cleanString(str: string): string {
        return str.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    }

    /**
     * Gets suggestions to display.
     * @param inputStr string to search
     * @returns array of ToolbarItemSettings
     */
    async getSuggestions(inputStr: string): Promise<ToolbarItemSettings[]> {

        const itemSuggestions: ToolbarItemSettings[] = [];
        const lowerCaseInputStr = inputStr.trim().toLowerCase();
        const isInputEmpty = lowerCaseInputStr.length === 0;
        let sortedSuggestions: ToolbarItemSettings[] = [];
        let itemsToSearch: ToolbarItemSettings[];

        // scope search to toolbar if applicable
        if (this.toolbarId) {
            const toolbar = this.ntb.settingsManager.getToolbarById(this.toolbarId);
            itemsToSearch = toolbar
                ? this.mode === 'QuickTools'
                    ? collectQuickToolsItems(
                        toolbar,
                        uuid => this.ntb.settingsManager.getToolbar(uuid),
                        item => this.isItemVisible(item)
                    )
                    : toolbar.items
                : [];
        }
        else {
            itemsToSearch = this.ntb.settings.toolbars.flatMap(toolbar => toolbar.items);
        }

        // get matching items
        for (const item of itemsToSearch) {
            if (await this.isSearchMatch(item, lowerCaseInputStr)) itemSuggestions.push(item);
        }

        if (this.mode !== 'QuickTools') {
            for (const item of [this.SPREADER_ITEM, this.SEPARATOR_ITEM, this.BREAK_ITEM]) {
                if (await this.isSearchMatch(item, lowerCaseInputStr)) itemSuggestions.push(item);
            }
        }

        // if we're scoped to a single toolbar, leave the results as-is, otherwise sort and remove dupes
        if (!this.toolbarId) {
            sortedSuggestions = sortedSuggestions.concat(this.sortSuggestions(itemSuggestions, lowerCaseInputStr));
        }

        this.hasResults = sortedSuggestions.length > 0;

        // pick the thing, not the type: create rows, then matching commands,
        // files, and toolbars, each under its own divider (New/Default only);
        // a section with no matches shows no header at all
        let anyCreateRowShown = false;
        if (this.mode !== 'QuickTools' && !isInputEmpty) {
            const createRows = this.getMatchingCreateRows(lowerCaseInputStr);
            if (createRows.length > 0) {
                sortedSuggestions.push(...createRows);
                this.hasResults = true;
                anyCreateRowShown = true;
            }

            const commandRows = this.getMatchingCommands(lowerCaseInputStr);
            if (commandRows.length > 0) {
                sortedSuggestions.push(this.COMMANDS_DIVIDER);
                sortedSuggestions.push(...commandRows);
                this.hasResults = true;
            }

            const fileRows = this.getMatchingFiles(lowerCaseInputStr);
            if (fileRows.length > 0) {
                sortedSuggestions.push(this.FILES_DIVIDER);
                sortedSuggestions.push(...fileRows);
                this.hasResults = true;
            }

            const toolbarRows = this.getMatchingToolbars(lowerCaseInputStr);
            if (toolbarRows.length > 0) {
                sortedSuggestions.push(this.TOOLBARS_DIVIDER);
                sortedSuggestions.push(...toolbarRows);
                this.hasResults = true;
            }
        }

        // placeholder for creating a new item (New mode only): at the top
        // if nothing's been entered; otherwise it joins the Gallery row at
        // the bottom, below the suggestion sections, unless a create row
        // is showing, in which case it is dropped
        let appendNewItem = false;
        if (this.mode === 'New') {
            if (isInputEmpty) {
                sortedSuggestions.unshift(this.NEW_ITEM);
            }
            else if (this.hasResults && !anyCreateRowShown) {
                appendNewItem = true;
            }
        }

        // add matching gallery items
        if (this.mode !== 'QuickTools' && !isInputEmpty) {
            let gallerySuggestions: ToolbarItemSettings[] = [];
            for (const galleryItem of this.ntb.gallery.getItems()) {
                if (await this.isSearchMatch(galleryItem, lowerCaseInputStr)) gallerySuggestions.push(galleryItem);
            }
            gallerySuggestions = this.sortSuggestions(gallerySuggestions, lowerCaseInputStr);
            if (gallerySuggestions.length > 0) {
                sortedSuggestions.push(ITEM_GALLERY_DIVIDER);
                sortedSuggestions.push(...gallerySuggestions);
                this.hasResults = true;
            }
        }

        if (!this.hasResults) {
            sortedSuggestions = [this.NEW_ITEM];
        }

        // the action rows sit together at the bottom, below the sections
        if (appendNewItem) {
            sortedSuggestions.push(this.NEW_ITEM);
        }

        // always have the Gallery item at the end of any results (including empty)
        if (this.mode !== 'QuickTools') {
            sortedSuggestions.push(this.BROWSE_GALLERY_ITEM);
            // add gallery items as suggestions if nothing's been entered yet
            if (isInputEmpty) {
                const gallerySuggestions: ToolbarItemSettings[] = [];
                gallerySuggestions.push(...this.ntb.gallery.getItems());
                sortedSuggestions.push(ITEM_GALLERY_DIVIDER);
                sortedSuggestions.push(...gallerySuggestions);
            }
        }

        // the action pair is separated from the results on whichever side
        // they sit: space above when the pair is at the bottom, space below
        // when it leads (empty query)
        const firstActionIndex = sortedSuggestions.findIndex(item => item === this.NEW_ITEM || item === this.BROWSE_GALLERY_ITEM);
        this.actionRowsStartUuid = firstActionIndex > 0 ? sortedSuggestions[firstActionIndex]?.uuid : undefined;
        this.actionRowsEndUuid = undefined;
        if (firstActionIndex === 0) {
            let lastActionIndex = 0;
            while (sortedSuggestions[lastActionIndex + 1] === this.NEW_ITEM || sortedSuggestions[lastActionIndex + 1] === this.BROWSE_GALLERY_ITEM) lastActionIndex++;
            this.actionRowsEndUuid = sortedSuggestions[lastActionIndex]?.uuid;
        }

        return this.toolbarId ? itemSuggestions : sortedSuggestions;

    }

    /**
     * Returns true if the item is visible here.
     */
    private isItemVisible(item: ToolbarItemSettings): boolean {
        const [showOnDesktop, showOnMobile, , showInMode] = this.ntb.utils.calcItemVisToggles(item.visibility);
        return showInMode && ((Platform.isMobile && showOnMobile) || (Platform.isDesktop && showOnDesktop));
    }

    /**
     * Returns true if item matches provided search string.
     * @param item ToolbarItemSettings to check
     * @param searchString provided search string
     * @returns true if match; false otherwise
     */
    async isSearchMatch(item: ToolbarItemSettings, searchString: string): Promise<boolean> {

        // match on the fallback name too
        const fallbackName = getItemFallbackName(this.ntb, item);
        const itemName = item.label || item.tooltip || fallbackName;
        if (itemMatchesSearch(item, fallbackName, searchString)) {
            if (this.mode === 'QuickTools') {
                if (item.linkAttr.type === ItemType.Group) return false;
                if (item.linkAttr.type === ItemType.Menu &&
                    (!this.toolbarId || !this.ntb.settingsManager.getToolbar(item.link))) return false;
                if (this.isItemVisible(item)) {
                    // ...and does not have a var link and label/tooltip that resolves to nothing
                    if (
                        !(this.ntb.vars.hasVars(item.link) && 
                            await this.ntb.vars.replaceVars(item.link, this.activeFile, { errorBehavior: ErrorBehavior.Ignore }) === '') &&
                        !(this.ntb.vars.hasVars(itemName) && 
                            await this.ntb.vars.replaceVars(itemName, this.activeFile, { errorBehavior: ErrorBehavior.Ignore }) === '')
                    ) {
                        return true;
                    }
                }
            }
            else {
                return true;
            }
        }

        return false;

    }

    /**
     * The plugin that provides a command, for the suggestion sub-text; undefined
     * for built-in commands. A plugin with no translated name falls back to its
     * id, rather than showing the untranslated key.
     * @param item command row, with linkAttr.commandId set
     */
    private getCommandPluginName(item: ToolbarItemSettings): string | undefined {
        const name = this.ntb.settingsUtils.getPluginNames(item);
        if (!name) return undefined;
        if (name.startsWith('plugin.')) {
            const pluginId = item.linkAttr.commandId.split(':')[0];
            return pluginId || undefined;
        }
        return name;
    }

    /**
     * Returns the "create a new X item" rows whose keywords match the query.
     * @param searchString provided search string, lowercased
     * @returns matching create rows, in definition order
     */
    getMatchingCreateRows(searchString: string): ToolbarItemSettings[] {
        return this.CREATE_ROWS.filter(row => {
            const definition = CREATE_ROW_DEFINITIONS.find(def => def.type === row.linkAttr.type);
            return definition ? matchesCreateRowKeywords(searchString, definition.keywords) : false;
        });
    }

    /**
     * Returns matching Obsidian commands as Command item rows, skipping
     * per-item commands, and commands that already have an item in some
     * toolbar (the existing item shows instead).
     * @param searchString provided search string, lowercased
     * @returns matching command rows, starts-with first, capped
     */
    getMatchingCommands(searchString: string): ToolbarItemSettings[] {
        const existingCommandIds = new Set<string>();
        for (const toolbar of this.ntb.settings.toolbars) {
            for (const item of toolbar.items) {
                if (item.linkAttr.type === ItemType.Command && item.linkAttr.commandId) {
                    existingCommandIds.add(item.linkAttr.commandId);
                }
            }
        }

        // prefer the Gallery item when the same command is in the Gallery verbatim
        const galleryCommandIds = new Set<string>();
        for (const galleryItem of this.ntb.gallery.getItems()) {
            if (galleryItem.linkAttr.type === ItemType.Command && galleryItem.linkAttr.commandId) {
                galleryCommandIds.add(galleryItem.linkAttr.commandId);
            }
        }

        const rows: ToolbarItemSettings[] = [];
        for (const command of Object.values(this.ntb.app.commands.commands)) {
            if (!commandMatchesSearch(command, searchString)) continue;
            if (isPerItemCommandId(command.id)) continue;
            if (existingCommandIds.has(command.id)) continue;
            if (galleryCommandIds.has(command.id)) continue;
            const row: ToolbarItemSettings = {
                ...DEFAULT_ITEM_SETTINGS,
                uuid: `NEW_COMMAND:${command.id}`,
                label: command.name,
                tooltip: '',
                // default item icon, so the added item shows on the toolbar
                icon: getCommandIcon(),
                linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.Command, commandId: command.id },
                link: command.name
            };
            // the plugin behind the command, so same-named commands from
            // different plugins can be told apart
            row.description = this.getCommandPluginName(row);
            rows.push(row);
        }
        // sortSuggestions drops the redundant item-suggester command, and sorts starts-with first
        return this.sortSuggestions(rows, searchString).slice(0, MAX_TARGET_ROWS);
    }

    /**
     * Returns matching vault files as File item rows, skipping files that
     * already have an item in some toolbar (the existing item shows instead).
     * @param searchString provided search string, lowercased
     * @returns matching file rows, starts-with first, capped
     */
    getMatchingFiles(searchString: string): ToolbarItemSettings[] {
        const existingPaths = new Set<string>();
        for (const toolbar of this.ntb.settings.toolbars) {
            for (const item of toolbar.items) {
                if (item.linkAttr.type === ItemType.File && item.link) {
                    existingPaths.add(item.link);
                }
            }
        }

        const rows: ToolbarItemSettings[] = [];
        for (const file of this.ntb.app.vault.getFiles()) {
            if (!file.path.toLowerCase().includes(searchString)) continue;
            if (existingPaths.has(file.path)) continue;
            rows.push({
                ...DEFAULT_ITEM_SETTINGS,
                uuid: `NEW_FILE:${file.path}`,
                label: file.name,
                tooltip: '',
                // default item icon, so the added item shows on the toolbar
                icon: getDefaultItemIcon(ItemType.File),
                linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type: ItemType.File },
                link: file.path,
                // the folder the file lives in, so same-named files in
                // different folders can be told apart
                description: getFileFolder(file.path)
            });
        }
        return this.sortSuggestions(rows, searchString).slice(0, MAX_TARGET_ROWS);
    }

    /**
     * Returns matching toolbars as two rows each, one to add as a group and
     * one to add as a menu, skipping the toolbar being edited and any
     * toolbar/type pair that already has an item in some toolbar.
     * @param searchString provided search string, lowercased
     * @returns matching toolbar rows, starts-with first, capped
     */
    getMatchingToolbars(searchString: string): ToolbarItemSettings[] {
        const existingPairs = new Set<string>();
        for (const toolbar of this.ntb.settings.toolbars) {
            for (const item of toolbar.items) {
                if ((item.linkAttr.type === ItemType.Group || item.linkAttr.type === ItemType.Menu) && item.link) {
                    existingPairs.add(`${item.link}|${item.linkAttr.type}`);
                }
            }
        }

        const rows: ToolbarItemSettings[] = [];
        for (const toolbar of this.ntb.settings.toolbars) {
            if (toolbar.uuid === this.excludeToolbarId) continue;
            if (!toolbar.name.toLowerCase().includes(searchString)) continue;
            for (const type of [ItemType.Group, ItemType.Menu] as const) {
                if (existingPairs.has(`${toolbar.uuid}|${type}`)) continue;
                rows.push({
                    ...DEFAULT_ITEM_SETTINGS,
                    uuid: `NEW_TOOLBAR:${toolbar.uuid}:${type}`,
                    label: `${toolbar.name} (${LINK_OPTIONS[type]})`,
                    tooltip: '',
                    // the referenced toolbar's icon; a menu without one
                    // defaults to the menu icon for its button
                    icon: toolbar.icon ? toolbar.icon : (type === ItemType.Menu ? getDefaultItemIcon(ItemType.Menu) : ''),
                    linkAttr: { ...DEFAULT_ITEM_SETTINGS.linkAttr, type },
                    link: toolbar.uuid
                });
            }
        }
        return this.sortSuggestions(rows, searchString).slice(0, MAX_TARGET_ROWS);
    }

    /**
     * Patch chooser to skip the section divider items during keyboard navigation.
     */
    private patchChooserToSkipDivider() {
        const originalSetSelectedItem = this.chooser.setSelectedItem.bind(this.chooser);
        this.chooser.setSelectedItem = (index: number, event: KeyboardEvent | boolean) => {
            const items = this.chooser.values;
            if (items?.length) {
                // capture direction before wrapping
                let direction = index >= this.chooser.selectedItem ? 1 : -1;
                // wrap the index first, before divider checks
                index = (index + items.length) % items.length;
                if (items[index]?.uuid && DIVIDER_IDS.has(items[index].uuid)) {
                    // if we've wrapped to a divider at the boundary, flip direction
                    if (index === 0) direction = 1;
                    else if (index === items.length - 1) direction = -1;
                    while (items[index]?.uuid && DIVIDER_IDS.has(items[index].uuid)) {
                        index = (index + direction + items.length) % items.length;
                    }
                }
            }
            originalSetSelectedItem(index, event);
        };
    }

    /**
     * Sorts the provided suggestions based on the provided search string.
     * @param itemsToSort ToolbarItemSettings to sort
     * @param searchString provided search string
     * @returns sorted results
     */
    sortSuggestions(itemsToSort: ToolbarItemSettings[], searchString: string): ToolbarItemSettings[] {

        const sortedSuggestions = [];
        
        // remove duplicates (+ redundant item-suggester items); group and menu items share a link, so type is part of the key
        const seen = new Set<string>();
        for (const item of itemsToSort) {
            if (item.linkAttr.commandId === 'note-toolbar:open-item-suggester') continue;
            const isGroupOrMenu = item.linkAttr.type === ItemType.Group || item.linkAttr.type === ItemType.Menu;
            const key = `${(item.label || item.tooltip).toLowerCase()}|${item.linkAttr.type === ItemType.Command ? item.linkAttr.commandId : item.link}${isGroupOrMenu ? `|${item.linkAttr.type}` : ''}`;
            if (seen.has(key)) continue;
            seen.add(key);
            sortedSuggestions.push(item);
        }

        // sort the results
        const recentItems = this.ntb.settingsManager.loadRecentList(LocalVar.RecentItems);
        sortedSuggestions.sort((a, b) => {
            const aItemNameRaw = this.cleanString(a.label || a.tooltip || '');
            const bItemNameRaw = this.cleanString(b.label || b.tooltip || '');
            // rank items with no label or tooltip by their fallback name
            const aItemName = this.cleanString((!this.ntb.vars.hasVars(a.label) ? a.label : '') || 
                (!this.ntb.vars.hasVars(a.tooltip) ? a.tooltip : '') || getItemFallbackName(this.ntb, a));
            const bItemName = this.cleanString((!this.ntb.vars.hasVars(b.label) ? b.label : '') || 
                (!this.ntb.vars.hasVars(b.tooltip) ? b.tooltip : '') || getItemFallbackName(this.ntb, b));

            const aStartsWith = aItemName.startsWith(searchString);
            const bStartsWith = bItemName.startsWith(searchString);

            // for Quick Tools, prioritize recent items if they start with the search string
            if (this.mode === 'QuickTools') {
                if (aStartsWith && bStartsWith) {
                    const isARecent = recentItems.includes(aItemNameRaw);
                    const isBRecent = recentItems.includes(bItemNameRaw);
                    if (isARecent && !isBRecent) return -1;
                    if (!isARecent && isBRecent) return 1;
                }
            }

            // prioritize items that start with the search string
            if (aStartsWith && !bStartsWith) return -1;
            if (!aStartsWith && bStartsWith) return 1;

            // check if primary contains the search string, and then prioritize primary matches
            const aPrimaryMatch = aItemName.includes(searchString);
            const bPrimaryMatch = bItemName.includes(searchString);
            if (aPrimaryMatch && !bPrimaryMatch) return -1;
            if (!aPrimaryMatch && bPrimaryMatch) return 1;

            return aItemNameRaw.localeCompare(bItemNameRaw);
        });

        return sortedSuggestions;

    }

    /**
     * Renders a suggestion in the modal's list.
     * @param item ToolbarItemSettings to render
     * @param el HTMLElement to render it in
     */
    renderSuggestion(item: ToolbarItemSettings, el: HTMLElement): void {
        const dividerLabel = item?.uuid ? this.DIVIDER_LABELS[item.uuid] : undefined;
        if (dividerLabel) {
            el.setText(dividerLabel);
            el.addClass('note-toolbar-gallery-item-divider');
            el.removeClass('suggestion-item');
            el.removeClass('is-selected');
        }
        else {
            if (item?.inGallery) {
                el.addClass('note-toolbar-gallery-item-suggestion');
            }
            if ([this.NEW_ITEM, this.BROWSE_GALLERY_ITEM, this.BREAK_ITEM, this.SEPARATOR_ITEM, this.SPREADER_ITEM, ...this.CREATE_ROWS].includes(item)) {
                el.addClass('cm-em');
            }
            if (!this.hasResults && item === this.NEW_ITEM) {
                const emptyEl = this.resultContainerEl.createDiv();
                emptyEl.addClass('suggestion-empty');
                emptyEl.setText(t('setting.item-suggest-modal.label-empty-no-items'));
                emptyEl.insertAdjacentElement('afterend', el);
            }
            // the action rows are not items of a type, so they get no type icon;
            // action rows (the persistent pair and the type-specific create
            // rows) sit outdented from the suggestion rows, as modal chrome
            const isActionRow = item === this.NEW_ITEM || item === this.BROWSE_GALLERY_ITEM;
            if (isActionRow || this.CREATE_ROWS.includes(item)) {
                el.addClass('note-toolbar-item-suggestion-action');
                if (item.uuid === this.actionRowsStartUuid) el.addClass('note-toolbar-item-suggestion-action-start');
                if (item.uuid === this.actionRowsEndUuid) el.addClass('note-toolbar-item-suggestion-action-end');
            }
            this.ntb.settingsUtils.renderItemSuggestion(item, el, this.inputEl.value, !isActionRow, (this.mode === 'QuickTools'));

            // toolbar rows preview the referenced toolbar's items, as the
            // toolbar suggester does
            if (item.uuid.startsWith('NEW_TOOLBAR:')) {
                const toolbar = this.ntb.settingsManager.getToolbar(item.link);
                if (toolbar) {
                    const previewContainerEl = el.createDiv();
                    previewContainerEl.addClass('setting-item-description');
                    const previewEl = previewContainerEl.createDiv();
                    previewEl.addClass('note-toolbar-setting-toolbar-list-preview-item');
                    // pass the settings manager so group items show as named chips
                    previewEl.append(this.ntb.settingsUtils.createToolbarPreviewFr(toolbar, this.ntb.settingsManager));
                    const tbarEl = previewEl.querySelector('.note-toolbar-setting-tbar-preview');
                    // only apply fade if the preview is overflowing
                    if (tbarEl) window.setTimeout(() => {
                        tbarEl.classList.toggle('note-toolbar-item-suggestion-preview-fade', tbarEl.scrollWidth > tbarEl.clientWidth);
                    }, 0);
                }
            }
        }
    }

    /**
     * Handle case where keyboard with meta key is used to make selection. 
     * @param event KeyboardEvent
     */
    handleKeyboardSelection(event: KeyboardEvent) {
        switch (event.key) {
            case 'ArrowLeft':
            case 'Backspace':
                if (this.toolbarId && this.inputEl.value === '') {
                    this.close();
                    const parentToolbarId = this.quickToolsParentToolbarIds[this.quickToolsParentToolbarIds.length - 1];
                    if (parentToolbarId) {
                        this.ntb.commands.openQuickTools(
                            parentToolbarId,
                            this.quickToolsParentToolbarIds.slice(0, -1)
                        );
                    }
                    else {
                        const modal = new ToolbarSuggestModal(this.ntb, false, false, (toolbar: ToolbarSettings) => {
                            this.ntb.commands.openQuickTools(toolbar.uuid);
                        }, 'QuickTools');
                        modal.open();
                    }
                }
                break;
            default: {
                const selectedItem = this.modalEl.querySelector('.note-toolbar-item-suggestion.is-selected');
                const item = selectedItem?.id ? this.ntb.settingsManager.getToolbarItemById(selectedItem?.id) : undefined;
                if (item) this.onChooseSuggestion(item, event);
                break;
            }
        }
    }

    /**
     * Closes the modal and executes the given item.
     * @param selectedItem Item to use.
     */
    onChooseSuggestion(selectedItem: ToolbarItemSettings, event: MouseEvent | KeyboardEvent) {
        this.ntb.debug("onChooseSuggestion: ", selectedItem, this.activeFile, event);
        if (this.mode === 'QuickTools' && selectedItem.linkAttr.type !== ItemType.Menu) {
            const itemName = this.cleanString(selectedItem.label || selectedItem.tooltip || selectedItem.link || '');
            void this.ntb.settingsManager.updateRecentList(LocalVar.RecentItems, itemName);
        }
        if (!DIVIDER_IDS.has(selectedItem.uuid)) {
            this.close();
            if (this.mode === 'QuickTools') {
                // open the item editor if the proper key modifiers are pressed
                const isModifierPressed = (Platform.isWin || Platform.isLinux) ? event?.ctrlKey : event?.metaKey;
                if (isModifierPressed && event?.shiftKey && !event?.altKey) {
                    const toolbar = this.ntb.settingsManager.getToolbarByItemId(selectedItem.uuid);
                    if (toolbar) {
                        const itemModal = new ItemModal(this.ntb, toolbar, selectedItem);
                        itemModal.open();
                        return;
                    }
                }
                if (selectedItem.linkAttr.type === ItemType.Menu && this.toolbarId &&
                    this.ntb.settingsManager.getToolbar(selectedItem.link)) {
                    this.ntb.commands.openQuickTools(selectedItem.link, [
                        ...this.quickToolsParentToolbarIds,
                        this.toolbarId
                    ]);
                    return;
                }
                // fall back to handling the item
                void this.ntb.items.handleItemLink(selectedItem, event);
            }
            else {
                // clear out the icon if it's the new item (which uses an icon for decoration in the suggester)
                if (selectedItem.uuid === this.NEW_ITEM.uuid) selectedItem.icon = '';
                if (this.callback !== undefined) this.callback(selectedItem);
            }
        }
    }

}