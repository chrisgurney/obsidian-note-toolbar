import { COMMAND_PREFIX_ITEM, COMMAND_PREFIX_TBAR, EMPTY_TOOLBAR_ID, LocalVar, NONE_TOOLBAR_ID, PositionType, t, ToggleUiStateType, ToolbarItemSettings, ToolbarSettings, VIEW_TYPE_GALLERY, VIEW_TYPE_HELP } from "Settings/NoteToolbarSettings";
import CommandSuggestModal from "Settings/UI/Modals/CommandSuggestModal";
import CopyTextModal from "Settings/UI/Modals/CopyTextModal";
import ItemSuggestModal from "Settings/UI/Modals/ItemSuggestModal";
import RulesModal from "Settings/UI/Modals/RulesModal";
import ToolbarSettingsModal from "Settings/UI/Modals/ToolbarSettingsModal";
import ToolbarSuggestModal from "Settings/UI/Modals/ToolbarSuggestModal";
import NoteToolbarSettingTab from "Settings/UI/NoteToolbarSettingTab";
import { learnMoreFr } from "Settings/UI/Utils/SettingsUIUtils";
import { getItemText, isSamePropertyName } from "Utils/Utils";
import NoteToolbarPlugin from "main";
import { Command, ItemView, Notice } from "obsidian";

export default class CommandManager {

    constructor(
        private ntb: NoteToolbarPlugin
    ) {}

    /**
     * Adds plugin's commands. Called from plugin's `onLayoutReady()`.
     */
    addCommands(): void {

        this.ntb.addCommand({ id: 'create-toolbar', name: t('command.name-create-toolbar'), callback: async () => this.createToolbar() });
        this.ntb.addCommand({ id: 'use-toolbar', name: t('command.name-use-toolbar'), checkCallback: this.checkViewAndRun('markdown', () => this.useToolbar() ) });

        this.ntb.addCommand({ id: 'copy-cmd-uri', name: t('command.name-copy-cmd-uri'), callback: () => this.copy(false) });
        this.ntb.addCommand({ id: 'copy-cmd-as-data-element', name: t('command.name-copy-cmd-as-data-element'), callback: () => this.copy(true) });
        this.ntb.addCommand({ id: 'focus', name: t('command.name-focus'), callback: async () => this.ntb.render.focus() });
        this.ntb.addCommand({ id: 'focus-text-toolbar', name: t('command.name-focus-text-toolbar'), callback: async () => this.ntb.render.focus(true) });
        this.ntb.addCommand({ id: 'open-gallery', name: t('command.name-open-gallery'), callback: async () => this.ntb.app.workspace.getLeaf(true).setViewState({ type: VIEW_TYPE_GALLERY, active: true }) });
        this.ntb.addCommand({ id: 'open-help', name: t('command.name-open-help'), callback: async () => this.ntb.app.workspace.getLeaf(true).setViewState({ type: VIEW_TYPE_HELP, active: true }) });

        this.ntb.addCommand({ id: 'open-item-suggester', name: t('command.name-item-suggester'), callback: () => this.openQuickTools() });
        this.ntb.addCommand({ id: 'open-item-suggester-current', name: t('command.name-item-suggester-current'), icon: this.ntb.settings.icon, checkCallback: this.checkHasToolbarAndRun(() => { 
            const currentToolbar = this.ntb.settingsManager.getCurrentToolbar();
            if (currentToolbar) void this.openQuickTools(currentToolbar.uuid);
        }) });
        this.ntb.addCommand({
            id: 'open-current-toolbar-menu',
            name: t('command.name-current-toolbar-menu'),
            icon: this.ntb.settings.icon,
            checkCallback: (checking) => {
                const [toolbar] = this.ntb.rules.getActiveToolbar();
                if (!checking && toolbar) {
                    void this.ntb.render.showToolbarAtPosition(toolbar, PositionType.Menu);
                }
                return toolbar !== undefined;
            }
        });

        this.ntb.addCommand({ id: 'open-rules', name: t('command.name-open-rules'), callback: () => this.openRules() })
        this.ntb.addCommand({ id: 'open-toolbar-suggester', name: (t('command.name-toolbar-suggester')), callback: () => this.openToolbarSuggester() });
        this.ntb.addCommand({ id: 'open-settings', name: t('command.name-settings'), callback: () => this.openSettings() });
        this.ntb.addCommand({ id: 'open-toolbar-settings', name: t('command.name-toolbar-settings'), checkCallback: this.checkHasToolbarAndRun(() => { void this.openToolbarSettings(); }) });

        this.ntb.addCommand({ id: 'toggle-base-toolbar', name: t('command.name-toggle-base-toolbar'), callback: () => this.toggleUi('baseToolbar', 'toggle') });

        this.ntb.addCommand({ id: 'toggle-properties', name: t('command.name-toggle-properties'), checkCallback: this.checkViewAndRun('markdown', () => { this.toggleUi('props', 'toggle'); }) });
        this.ntb.addCommand({ id: 'show-properties', name: t('command.name-show-properties'),  checkCallback: this.checkViewAndRun('markdown', () => { this.toggleUi('props', 'show'); }) });
        this.ntb.addCommand({ id: 'hide-properties', name: t('command.name-hide-properties'), checkCallback: this.checkViewAndRun('markdown', () => { this.toggleUi('props', 'hide'); }) });
        this.ntb.addCommand({ id: 'fold-properties', name: t('command.name-fold-properties'), checkCallback: this.checkViewAndRun('markdown', () => { this.toggleUi('props', 'fold'); }) });

        this.ntb.addCommand({ id: 'toggle-lock-callouts', name: t('command.name-toggle-lock-callouts'), callback: async () => this.toggleLockCallouts() });

    }

    /**
     * Adds the toolbar item's command.
     */
    async addItemCommand(item: ToolbarItemSettings, callback: (commandName: string) => void): Promise<void> {
        const itemText = getItemText(this.ntb, item, true);
        const commandName = t('command.name-use-item', { item: itemText, interpolation: { escapeValue: false } });
        if (itemText) {
            this.ntb.addCommand({ 
                id: COMMAND_PREFIX_ITEM + item.uuid, 
                name: commandName, 
                icon: item.icon ? item.icon : this.ntb.settings.icon, 
                callback: async () => {
                    const activeFile = this.ntb.app.workspace.getActiveFile();
                    await this.ntb.items.handleItemLink(item, undefined, activeFile);
                }
            });
            item.hasCommand = true;
            await this.ntb.settingsManager.save();
            callback(commandName);
        }
        else {
            item.hasCommand = false;
            await this.ntb.settingsManager.save();
            new Notice(t('setting.use-item-command.notice-command-error-noname'), 10000).containerEl.addClass('mod-warning');
        }
    }

    /**
     * Utility to get command for the given toolbar or toolbar item, if the command exists.
     */
    getCommandFor(toolbarOrItem: ToolbarItemSettings | ToolbarSettings): Command | undefined {
        const prefix = ('items' in toolbarOrItem) ? COMMAND_PREFIX_TBAR : COMMAND_PREFIX_ITEM;
        const commandId = `${this.ntb.manifest.id}:${prefix}${toolbarOrItem.uuid}`;
        return this.ntb.app.commands?.commands?.[commandId];
    }

    /**
     * Removes the toolbar item's command.
     */
    async removeItemCommand(item: ToolbarItemSettings): Promise<void> {
        const itemText = getItemText(this.ntb, item, true);
        const commandName = t('command.name-use-item', { item: itemText, interpolation: { escapeValue: false } });
        this.ntb.removeCommand(COMMAND_PREFIX_ITEM + item.uuid);
        item.hasCommand = false;
        await this.ntb.settingsManager.save();
        if (itemText) new Notice(t('setting.use-item-command.notice-command-removed', { command: commandName, interpolation: { escapeValue: false } }))
            else new Notice(t('setting.use-item-command.notice-command-removed_empty'));
    }

    /**
     * Adds commands to use each toolbar item.
     */
    setupItemCommands() {
        let hasIgnoredCommands: boolean = false;
        const ignoredCommandToolbars = new Set<string>();
        this.ntb.settings.toolbars.forEach(toolbar => {
            toolbar.items.forEach(item => {
                if (item.hasCommand) {
                    const itemText = getItemText(this.ntb, item, true);
                    if (itemText) {
                        this.ntb.addCommand({
                            id: COMMAND_PREFIX_ITEM + item.uuid,
                            name: t('command.name-use-item', { item: itemText, interpolation: { escapeValue: false } }),
                            icon: item.icon ? item.icon : this.ntb.settings.icon,
                            callback: async () => {
                                const activeFile = this.ntb.app.workspace.getActiveFile();
                                await this.ntb.items.handleItemLink(item, undefined, activeFile);
                            }
                        });
                    }
                    else {
                        hasIgnoredCommands = true;
                        ignoredCommandToolbars.add(toolbar.name);
                    }
                }
            });
        });
        if (hasIgnoredCommands) {
            new Notice(
                t('setting.use-item-command.notice-command-error-startup-noname', { toolbars: [...ignoredCommandToolbars].join(', ') }), 10000
            ).containerEl.addClass('mod-warning');
        }
    }

    /**
     * Update the command for the given toolbar item, to update its name and icon.
     */
    async updateItemCommand(item: ToolbarItemSettings, showNotice: boolean = true): Promise<void> {
        const command = this.getCommandFor(item);
        if (command) {
            const itemText = getItemText(this.ntb, item, true);
            if (itemText) {
                const oldCommandName = command.name;
                command.name = `${this.ntb.manifest.name}: ${t('command.name-use-item', { item: itemText, interpolation: { escapeValue: false } })}`;
                command.icon = item.icon ? item.icon : this.ntb.settings.icon;
                // only show notice if the command name changed, otherwise there's no need
                if (showNotice && (oldCommandName !== command.name)) {
                    new Notice(t('setting.use-item-command.notice-command-updated', { command: command.name }));
                }
            }
            else {
                await this.removeItemCommand(item);
            }
        }
    }

    /**
     * Update the command for the given toolbar, to update its name and icon.
     */
    updateToolbarCommand(toolbar: ToolbarSettings, showNotice: boolean = true) {
        const command = this.getCommandFor(toolbar);
        if (command && toolbar.name) {
            const oldCommandName = command.name;
            command.name = t('command.name-open-toolbar', { toolbar: toolbar.name, interpolation: { escapeValue: false } });
            command.icon = this.ntb.settings.icon;
            if (showNotice && (oldCommandName !== command.name)) {
                new Notice(t('command.notice-command-updated', { command: command.name }));
            }
        }
    }

    /**
     * Adds commands to open each toolbar in a Quick Tools window.
     */
    setupToolbarCommands() {
        this.ntb.settings.toolbars.forEach(toolbar => {
            if (toolbar.hasCommand && toolbar.name) {
                this.ntb.addCommand({ 
                    id: COMMAND_PREFIX_TBAR + toolbar.uuid,
                    name: t('command.name-open-toolbar', { toolbar: toolbar.name, interpolation: { escapeValue: false } }),
                    icon: this.ntb.settings.icon,
                    callback: async () => await this.ntb.render.showToolbarAtPosition(toolbar, toolbar.commandPosition)
                });
            }
        });
    }

    unload() {
        this.ntb.settings.toolbars.forEach(toolbar => {
            if (toolbar.hasCommand && toolbar.name) {
                this.ntb.removeCommand(COMMAND_PREFIX_TBAR + toolbar.uuid);
            }
        });
    }

    // *****************************************************************************
    // #region COMMANDS
    // *****************************************************************************

    /**
     * Provides the selected command as a NTB URI or callout data element.
     */
    copy(returnDataElement: boolean = false) {
        const modal = new CommandSuggestModal(this.ntb, (command) => {
            const commandText = returnDataElement
                ? `[]()<data data-ntb-command="${command.id}"/> <!-- ${command.name} -->`
                : `obsidian://note-toolbar?command=${command.id}`;
            const copyTextModal = new CopyTextModal( this.ntb, commandText,
                t('command.copy-command-title'),
                learnMoreFr(t('command.copy-command-description'), 'Note-Toolbar-Callouts'));
            copyTextModal.open();
        });
        modal.open();
    }

    /**
     * Create a new toolbar, with prompt to use it in the current note.
     */
    async createToolbar(): Promise<void> {
        const newToolbar = await this.ntb.settingsManager.newToolbar();
        this.ntb.settingsManager.openToolbarSettings(newToolbar, null, true, true);
    }

    /**
     * Convenience command to open hotkey settings, with the given query set.
     */
    openHotkeySettings(query?: string) {
        const settings = this.ntb.app.setting;
        settings.open();
        const tab = settings.openTabById('hotkeys');
        if (query && tab?.setQuery) tab.setQuery(query);
    }

    /**
     * Opens the item suggester modal for Quick Tools/Toolbars.
     * @param toolbarId optional ID of a toolbar to limit the ItemSuggestModal to show
     */
    openQuickTools(toolbarId?: string) {
        const modal = new ItemSuggestModal(this.ntb, toolbarId, undefined, 'QuickTools');
        modal.open();
    }

    /**
     * Opesn the toolbar rules modal.
     */
    openRules() {
        const rulesModal = new RulesModal(this.ntb);
        rulesModal.open();
    }

    /**
     * Convenience command to open settings (Note Toolbar's by default).
     */
    openSettings(tabId: string = 'note-toolbar') {
        const settings = this.ntb.app.setting;
        // select the tab first, so the sheet does not jump after presenting
        settings.openTabById(tabId);
        settings.open();
    }

    /**
     * Convenience command to open the active toolbar's settings.
     */
    openToolbarSettings() {
        // figure out what toolbar is on the screen
        const toolbarEl = this.ntb.el.getToolbarEl();
        if (toolbarEl?.id) this.openToolbarSettingsForId(toolbarEl.id);
        // TODO: show Notice if no toolbar to show settings for
        // TODO: duplicate? there's another verison of this function in SettingsManager 
    }

    /**
     * Opens settings for a particular toolbar by ID.
     */
    openToolbarSettingsForId(uuid: string, focusItemId?: string, parent?: NoteToolbarSettingTab) {
        const toolbarSettings = this.ntb.settingsManager.getToolbarById(uuid);
        if (toolbarSettings) {
            const modal = new ToolbarSettingsModal(this.ntb.app, this.ntb, parent, toolbarSettings);
            modal.setTitle(t('setting.title-edit-toolbar', { toolbar: toolbarSettings.name, interpolation: { escapeValue: false } }));
            modal.open();
            if (focusItemId) modal.display(focusItemId);
        }
    }

    /**
     * Opens the toolbar suggester modal.
     */
    openToolbarSuggester() {
        const modal = new ToolbarSuggestModal(this.ntb, false, false, (toolbar: ToolbarSettings) => {
            this.ntb.commands.openQuickTools(toolbar.uuid);
        }, 'QuickTools');
        modal.open();
    }

    /**
     * Opens the toolbar suggester and changes the `notetoolbar` property to the selected toolbar.
     * Does nothing if toolbar property is set to `tags`.
     */
    useToolbar() {
        if (isSamePropertyName(this.ntb.settings.toolbarProp, 'tags')) return;
        const modal = new ToolbarSuggestModal(this.ntb, true, false, (toolbar: ToolbarSettings) => {
            if (toolbar.uuid === EMPTY_TOOLBAR_ID) {
                void this.ntb.api.setProperty(this.ntb.settings.toolbarProp, null);
            }
            else if (toolbar.uuid === NONE_TOOLBAR_ID) {
                void this.ntb.api.setProperty(this.ntb.settings.toolbarProp, 'none');
                new Notice(
                    t('setting.toolbar-suggest-modal.notice-none-toolbar', { property: this.ntb.settings.toolbarProp })
                , 5000).containerEl.addClass('mod-success');
            }
            else {
                void this.ntb.api.setProperty(this.ntb.settings.toolbarProp, toolbar.name);
            }
        });
        modal.open();
    }

    /**
     * Toggles the Lock Note Toolbars callout setting.
     */
    async toggleLockCallouts(): Promise<void> {
        this.ntb.settings.lockCallouts = !this.ntb.settings.lockCallouts;
        await this.ntb.settingsManager.save();
        new Notice(
            this.ntb.settings.lockCallouts
                ? t('command.callouts-locked-notice')
                : t('command.callouts-unlocked-notice')
        ).containerEl.addClass('mod-success');
    }

    /**
     * Shows, completely hides, folds, or toggles the visibility of Obsidian UI, including: this Base's toolbar, this note's Properties.
     * @param component component to toggle visibility of
     * @param visibility set to 'show', 'hide', 'fold', or 'toggle'
     * @param isAutoFold set to `true` if triggering automatically
     */
    toggleUi(component: 'baseToolbar' | 'props', visibility: ToggleUiStateType, isAutoFold: boolean = false) {

        const activeFile = this.ntb.app.workspace.getActiveFile();
        const currentView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
        const isSourceView = currentView?.editMode?.sourceMode;
        if (!activeFile || !currentView || isSourceView) return;

        if (component === 'baseToolbar') {
            const shouldHide = visibility === 'toggle' 
                ? !activeDocument.body.classList.contains('ntb-hide-bases-header')
                : visibility === 'hide';
            activeDocument.body.toggleClass('ntb-hide-bases-header', shouldHide);
        }
        else if (component === 'props') {
            const propsEl = this.ntb.el.getPropsEl();
            if (!propsEl) return;

            const computedDisplay = getComputedStyle(propsEl).getPropertyValue('display');
            if (visibility === 'toggle') {
                visibility = computedDisplay === 'none' ? 'show' : 'hide';
            }
            ['--metadata-display-reading', '--metadata-display-editing'].forEach((prop) => {
                propsEl.style.setProperty(
                    prop, ['show', 'fold'].includes(visibility) ? 'block' : 'none');
            });

            if (component === 'props') {
                this.toggleUiFoldProps(propsEl, visibility, isAutoFold);
                // update the saved state
                this.ntb.app.saveLocalStorage(LocalVar.TogglePropsState, visibility);
            }
        }

    }

    /**
     * Toggles folding of the Properties section.
     * @param elToToggle 
     * @param visibility 
     * @param isAutoFold 
     */
    toggleUiFoldProps(elToToggle: HTMLElement, visibility: ToggleUiStateType, isAutoFold: boolean) {

        // click the element to trigger the code to fold the section, if needed
        switch (visibility) {
            case 'fold': {
                if (!elToToggle.classList.contains('is-collapsed')) {
                    (elToToggle.querySelector('.metadata-properties-heading') as HTMLElement).click();
                }
                break;
            }
            case 'show': {
                // expand the Properties heading if it's collapsed, because it will stay closed if the file is saved in that state
                if (elToToggle.classList.contains('is-collapsed')) {
                    (elToToggle.querySelector('.metadata-properties-heading') as HTMLElement).click();
                }
                else if (!isAutoFold) {
                    // if there's no properties, execute the Add property command
                    const activeFile = this.ntb.app.workspace.getActiveFile();
                    if (!activeFile) break;
                    const metadata = this.ntb.app.metadataCache.getFileCache(activeFile);
                    const hasProperties = !!metadata?.frontmatter && Object.keys(metadata.frontmatter).length > 0;
                    if (!hasProperties) this.ntb.app.commands.executeCommandById('markdown:add-metadata-property');
                }
                break;
            }
        }

    }

    // #endregion

    // *****************************************************************************
    // #region UTILITIES
    // *****************************************************************************

    checkHasToolbarAndRun(callback: () => void): (checking: boolean) => boolean {
        return (checking: boolean) => {
            const hasToolbar = this.ntb.render.hasToolbar();
            if (!checking && hasToolbar) callback();
            return hasToolbar;
        };
    }

    checkViewAndRun(viewType: string, callback: () => void): (checking: boolean) => boolean {
        return (checking: boolean) => {
            const isCorrectView = this.ntb.utils.hasView(viewType)
            if (!checking && isCorrectView) callback();
            return isCorrectView;
        };
    }

    // #endregion
}