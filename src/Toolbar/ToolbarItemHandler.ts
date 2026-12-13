import NoteToolbarPlugin from "main";
import { Command, FileExplorerPlugin, ItemView, MarkdownView, Notice, PaneType, TFile, TFolder, WebViewerPlugin } from "obsidian";
import { ErrorBehavior, ItemFocusType, ItemType, LINK_OPTIONS, ScriptConfig, ScriptContext, t, ToolbarItemSettings } from "Settings/NoteToolbarSettings";
import { getItemFallbackName, getLinkUiTarget, insertTextAtCursor, isInstanceOf, isValidUri, putFocusInMenu } from "Utils/Utils";

/**
 * Handles interactions with toolbar items.
 */
export default class ToolbarItemHandler {

    constructor(
        private ntb: NoteToolbarPlugin
    ) {}

	/**
	 * On click of an item in the toolbar, we replace any variables that might
	 * be in the URL, and then open it.
	 * @param event MouseEvent
	 */
	onItemClick = async (event: MouseEvent) => {

		// this.ntb.debug('clickHandler:', event);

		// allow standard and middle clicks through
		if (event.type === 'click' || (event.type === 'auxclick' && event.button === 1)) {

			const clickedEl = event.currentTarget as HTMLLinkElement;
			const linkHref = clickedEl.getAttribute("href");
	
			if (linkHref != null) {
				
				const itemUuid = clickedEl.id;

				const linkType = clickedEl.getAttribute("data-toolbar-link-attr-type") as ItemType;
				if (linkType && Object.values(ItemType).includes(linkType)) {
                    event.preventDefault();
                }
	
				// this.ntb.debug('clickHandler: ', 'clickedEl: ', clickedEl);
	
				const linkCommandId = clickedEl.getAttribute("data-toolbar-link-attr-commandid");
				
				// remove the focus effect if clicked with a mouse
				if ((event as PointerEvent)?.pointerType === "mouse") {
					clickedEl.blur();
					this.ntb.render.removeFocusStyle();
				}

				await this.ntb.items.handleLink(itemUuid, linkHref, linkType, linkCommandId, event);
	
			}

		}

	}

    /**
     * Handles the link in the item provided.
     * @param item: ToolbarItemSettings for the item that was selected
     * @param event MouseEvent or KeyboardEvent from where link is activated
     * @param file optional TFile if handling links outside of the active file
     */
    async handleItemLink(item: ToolbarItemSettings, event?: MouseEvent | KeyboardEvent, file?: TFile | null) {
        await this.handleLink(item.uuid, item.link, item.linkAttr.type, item.linkAttr.commandId, event, file);
    }

    /**
     * Handles the provided script item, based on the provided configuration.
     */
    async handleItemScript(toolbarItem: ToolbarItemSettings | undefined) {
        if (toolbarItem && toolbarItem?.scriptConfig) {
            const scriptContext: ScriptContext = { errorBehavior: ErrorBehavior.Report, item: toolbarItem };
            await this.handleLinkScript(toolbarItem.linkAttr.type, toolbarItem.scriptConfig, scriptContext, toolbarItem.linkAttr.focus);
        }
    }

    /**
     * Handles the link provided.
     * @param uuid ID of the item
     * @param linkHref what the link is for
     * @param type: ItemType
     * @param commandId: string or null
     * @param event MouseEvent or KeyboardEvent from where link is activated
     * @param file optional TFile if handling links outside of the active file
     */
    async handleLink(uuid: string, linkHref: string, type: ItemType, commandId: string | null, event?: MouseEvent | KeyboardEvent, file?: TFile | null) {

        this.ntb.app.workspace.trigger("note-toolbar:item-activated", 'test');

        const activeFile = this.ntb.app.workspace.getActiveFile();
        const hasFloatingToolbar = this.ntb.render.hasFloatingToolbar();
        const item = this.ntb.settingsManager.getToolbarItemById(uuid);

        // determine where event originated from so we know where to position menus
        let eventPos;
        if (isInstanceOf(event, MouseEvent)) {
            eventPos = (event?.currentTarget as HTMLElement)?.getBoundingClientRect();
        }
        else if (isInstanceOf(event, KeyboardEvent)) {
            eventPos = activeDocument.activeElement?.getBoundingClientRect();
        }
        if (eventPos) {
            this.ntb.render.lastClickedPos = { left: eventPos.x, right: eventPos.x, top: eventPos.bottom, bottom: eventPos.bottom };
        }

        // update active item attributes in the toolbar, so the API can fetch the right active item
        this.ntb.render.updateActiveItem(uuid);

        if (this.ntb.vars.hasVars(linkHref)) {
            const errorContext = { errorBehavior: ErrorBehavior.Report };
            // TODO: expand to also replace vars in labels + tooltips
            linkHref = await this.ntb.vars.replaceVars(linkHref, activeFile, errorContext);
            this.ntb.debug('- uri vars replaced: ', linkHref);
        }

        switch (type) {
            case ItemType.Command:
                if (file && file !== activeFile) {
                    await this.handleLinkInSidebar(item, file);
                } else {
                    this.handleLinkCommand(commandId, item?.linkAttr.focus, item?.linkAttr.target as PaneType);
                }
                break;
            case ItemType.File: {
                // it's an internal link (note); try to open it
                const activeFilePath = activeFile ? activeFile.path : '';
                this.ntb.debug("- openLinkText: ", linkHref, " from: ", activeFilePath);
                const fileOrFolder = this.ntb.app.vault.getAbstractFileByPath(linkHref);
                if (fileOrFolder instanceof TFolder) {
                    (this.ntb.app.internalPlugins.getEnabledPluginById('file-explorer') as FileExplorerPlugin).revealInFolder(fileOrFolder);
                }
                else if (fileOrFolder instanceof TFile && item?.linkAttr.target === 'modal') {
                    await this.ntb.api.modal(fileOrFolder, {
                        originAsContext: item?.linkAttr?.fileContext === 'origin'
                    });
                }
                else {
                    await this.ntb.app.workspace.openLinkText(linkHref, activeFilePath, getLinkUiTarget(event) ?? item?.linkAttr.target as PaneType);
                }
                break;
            }
            case ItemType.Menu: {
                const toolbar = this.ntb.settingsManager.getToolbar(linkHref);
                if (toolbar) {
                    await this.ntb.render.renderAsMenu(toolbar, activeFile).then(menu => {
                        const position = !event ? this.ntb.utils.getPosition('cursor') : this.ntb.render.lastClickedPos; 
                        if (position) {
                            this.ntb.render.showMenuAtPosition(menu,
                                { x: position.left, y: position.bottom, overlap: true, left: false }
                            );
                            if (event instanceof KeyboardEvent) putFocusInMenu();
                        }
                        else {
                            this.ntb.adapters.utils.handleError(
                                new Error('No last clicked position available.'), { errorBehavior: ErrorBehavior.Console, item: item, toolbar: toolbar }
                            );
                        }
                    });
                }
                else if (!toolbar) {
                    new Notice(
                        t('notice.error-item-menu-not-found', { toolbar: linkHref })
                    ).containerEl.addClass('mod-warning');
                }
                break;
            }
            case ItemType.Dataview:
            case ItemType.JavaScript:
            case ItemType.JsEngine:
            case ItemType.Templater:
                this.ntb.adapters.updateAdapters();
                if (this.ntb.settings.scriptingEnabled) {
                    if (file && file !== activeFile) {
                        await this.handleLinkInSidebar(item, file);
                    } else {
                        await this.handleItemScript(item);
                    }
                }
                else {
                    new Notice(t('notice.error-scripting-not-enabled')).containerEl.addClass('mod-warning');
                }
                break;
            case ItemType.Uri:
                await this.handleLinkUri(linkHref, event, item);
                break;
        }
        
        // dismiss any floating toolbars
        if (event && hasFloatingToolbar && type !== ItemType.Menu) {
            this.ntb.render.removeFloatingToolbar();
        }

    }

    /**
     * Executes the provided command.
     * @param commandId encoded command string, or null if nothing to do.
     * @param target where to execute the command.
     */
    handleLinkCommand(commandId: string | null, focus?: ItemFocusType, target?: PaneType  ) {
        // this.ntb.debug('handleLinkCommand:', commandId);
        if (commandId) {
            if (!(commandId in this.ntb.app.commands.commands)) {
                new Notice(t('notice.error-command-not-found', { command: commandId })).containerEl.addClass('mod-warning');
                return;
            }
            try {
                if (target) this.ntb.app.workspace.getLeaf(target);
                if (focus === 'editor') this.ntb.app.workspace.activeEditor?.editor?.focus();
                this.ntb.app.commands.executeCommandById(commandId);
            } 
            catch (error) {
                this.ntb.error(error);
                new Notice(error instanceof Error ? error.message : String(error)).containerEl.addClass('mod-warning');
            }
        }
    }

    /**
     * Executes the provided script using the provided configuration.
     * @param type type of script.
     * @param scriptConfig ScriptConfig to execute.
     * @param focus where to set focus after executing the script; defaults to 'editor'.
     */
    async handleLinkScript(type: ItemType, scriptConfig: ScriptConfig, context: ScriptContext, focus?: ItemFocusType) {
        type ScriptType = Extract<keyof typeof LINK_OPTIONS, ItemType.Dataview | ItemType.JavaScript | ItemType.JsEngine | ItemType.Templater>;
        const adapter = this.ntb.adapters.getAdapterForItemType(type);
        if (!adapter) {
            new Notice(
                t('notice.error-scripting-plugin-not-enabled', { plugin: LINK_OPTIONS[type as ScriptType] })
            ).containerEl.addClass('mod-warning');
            return;
        }
        let result;
        try {
            switch (type) {
                case ItemType.Dataview:
                    result = await this.ntb.adapters.dv?.use(scriptConfig, context);
                    break;
                case ItemType.JavaScript:
                    result = await this.ntb.adapters.js?.use(scriptConfig, context);
                    break;
                case ItemType.JsEngine:
                    result = await this.ntb.adapters.jsEngine?.use(scriptConfig, context);
                    break;
                case ItemType.Templater:
                    result = await this.ntb.adapters.tp?.use(scriptConfig, context);
                    break;
            }
        }
        catch (error) {
            this.ntb.adapters.utils.handleError(error, { ...context, adapterFunction: `${type} ${scriptConfig.pluginFunction}` });
        }
        if (result) insertTextAtCursor(this.ntb.app, result);

        if (!focus || focus === 'editor') {
            this.ntb.app.workspace.activeEditor?.editor?.focus();
        }
    }

    async handleLinkUri(linkHref: string, event?: MouseEvent | KeyboardEvent, item?: ToolbarItemSettings) {
        this.ntb.debug('Opening URI:', linkHref); // helpful message in case URI uses var and/or issues an error
        if (isValidUri(linkHref)) {
            const target = getLinkUiTarget(event) ?? item?.linkAttr.target as PaneType | 'modal';

            const isWebViewerEnabled = this.ntb.app.internalPlugins.plugins['webviewer']?.enabled ?? false;
            const isWebViewerOpeningUrls = 
                (this.ntb.app.internalPlugins.plugins['webviewer'] as WebViewerPlugin)?.instance?.options?.openExternalURLs ?? false;
            let usingWebViewer = false;

            // use Web Viewer for certain targets even if the 'Open external links' setting is disabled
            if (isWebViewerEnabled 
                && linkHref.toLowerCase().startsWith('http') 
                && (['modal', 'split', 'tab', 'window'].includes(target) || isWebViewerOpeningUrls)
            ) {
                usingWebViewer = true;
            }

            if (usingWebViewer) {
                if (target === 'modal') {
                    await this.ntb.api.modal(linkHref, { webpage: true });
                }
                else {
                    const leaf = this.ntb.app.workspace.getLeaf(target);
                    await leaf.setViewState({type: 'webviewer', state: { url: linkHref, navigate: true }, active: true});
                }
            }
            else {
                window.open(linkHref, '_blank');
            }
        }
        else {
            // as fallback, treat it as internal note
            const activeFilePath = this.ntb.app.workspace.getActiveFile()?.path ?? "";
            const resolvedFile = this.ntb.app.metadataCache.getFirstLinkpathDest(linkHref, activeFilePath);
            if (resolvedFile instanceof TFile && item?.linkAttr.target === 'modal') { 
                await this.ntb.api.modal(resolvedFile); 
            }
            else { 
                await this.ntb.app.workspace.openLinkText(linkHref, activeFilePath, getLinkUiTarget(event) ?? item?.linkAttr.target as PaneType); 
            }
        }
    }

    /**
     * Opens the provided file in a sidebar and executes handles the item. Supports Commands.
     * @param toolbarItem ToolbarItemSettings to handle 
     * @param file TFile to open in a sidebar
     * @link https://github.com/platers/obsidian-linter/blob/cc23589d778fb56b95fe53b499e9f35683a2b129/src/main.ts#L699
     */
    private async handleLinkInSidebar(toolbarItem: ToolbarItemSettings | undefined, file: TFile) {

        const sidebarTab = this.ntb.app.workspace.getRightLeaf(false);
        const activeLeaf = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
        const activeEditor = activeLeaf ? activeLeaf.editor : null;
        if (sidebarTab) {
            await sidebarTab.openFile(file);
            switch (toolbarItem?.linkAttr.type) {
                case ItemType.Command: {
                    const commandId = toolbarItem?.linkAttr.commandId;
                    if (!(commandId in this.ntb.app.commands.commands)) {
                        new Notice(
                            t('notice.error-command-not-found', { command: commandId })
                        ).containerEl.addClass('mod-warning');
                        return;
                    }
                    try {
                        await this.ntb.app.commands.executeCommandById(commandId);
                    } 
                    catch (error) {
                        this.ntb.error(error);
                        new Notice(error instanceof Error ? error.message : String(error)).containerEl.addClass('mod-warning');
                    }
                    break;
                }
                case ItemType.Dataview:
                case ItemType.JavaScript:
                case ItemType.JsEngine:
                case ItemType.Templater:
                    await this.handleItemScript(toolbarItem);
                    break;
            }
            sidebarTab.detach();
            if (activeEditor) {
                activeEditor.focus();
            }
        }

    }

    /**
     * Highlights the provided folder in the file explorer.
     * @param folder folder to highlight, or null if nothing to do.
     */
    handleLinkFolder(folder: string | null) {
        // this.debug('handleLinkFolder:', folder);
        const tFileOrFolder = folder ? this.ntb.app.vault.getAbstractFileByPath(folder) : undefined;
        if (tFileOrFolder instanceof TFolder) {
            (this.ntb.app.internalPlugins.getEnabledPluginById('file-explorer') as FileExplorerPlugin).revealInFolder(tFileOrFolder);
        }
        else {
            new Notice(
                t('notice.error-folder-not-found', { folder: folder })
            ).containerEl.addClass('mod-warning');
        }
    }

	/**
	 * Gets the text to display on the toolbar item, taking into account title, tooltip, vars, and expressions.
	 * @param toolbarItem ToolbarItemSettings to get the text for.
	 * @param file TFile of the note that the toolbar is being rendered within, or null.
	 * @param truncate if true, truncate the text; defaults to false.
     * @param resolveVars set to false to skip variable resolution; defaults to true.
	 * @returns string to display on the toolbar
	 */
	async getItemText(toolbarItem: ToolbarItemSettings, file: TFile | null, truncate: boolean = false, resolveVars = true): Promise<string> {
        let itemText: string;
        if (resolveVars) {
            const errorContext = { errorBehavior: ErrorBehavior.Console, item: toolbarItem };
            itemText = toolbarItem.label ? 
                (this.ntb.vars.hasVars(toolbarItem.label) ? await this.ntb.vars.replaceVars(toolbarItem.label, file, { ...errorContext, component: 'label' }) : toolbarItem.label) : 
                (this.ntb.vars.hasVars(toolbarItem.tooltip) ? await this.ntb.vars.replaceVars(toolbarItem.tooltip, file, { ...errorContext, component: 'tooltip' }) : toolbarItem.tooltip);
        }
        else {
            itemText = toolbarItem.label || toolbarItem.tooltip || '';
        }
		if (!itemText) itemText = getItemFallbackName(this.ntb, toolbarItem);
		if (truncate) itemText = itemText.slice(0, 24);
		return itemText;
	}

	/**
	 * Checks if the command item exists and is available in the current context.
	 * @param item toolbar item to check
	 * @param toolbarView view to check the command availability in
	 * @returns true if item is a command and is available, false otherwise.
	 */
	isCommandItemAvailable(item: ToolbarItemSettings, toolbarView: ItemView | null): boolean {
		let isCommandAvailable: boolean = true;
		if (item.linkAttr.type === ItemType.Command && item.linkAttr.commandId) {
			const command: Command = this.ntb.app.commands.commands[item.linkAttr.commandId];
			// command doesn't exist
			if (!command) {
				isCommandAvailable = false;				
			}
			// command is not available in the current context
			else if (item.linkAttr.commandCheck) {
				if ((toolbarView instanceof MarkdownView) && typeof command?.editorCheckCallback === 'function') {
					isCommandAvailable = command.editorCheckCallback(true, toolbarView.editor, toolbarView) ?? false;
				}
				if (isCommandAvailable && typeof command?.checkCallback === 'function') {
                    // ignore checks if the focus is currently in the Editor's metadata/properties
                    const inMetadataContainer = activeDocument.activeElement?.closest('.metadata-container');
                    if (!inMetadataContainer) isCommandAvailable = command.checkCallback(true) ?? false;
				}
			}
			// this.ntb.debug('command available:', item.linkAttr.commandId, '→', isCommandAvailable, toolbarView);
		}
		return isCommandAvailable;
	}

}