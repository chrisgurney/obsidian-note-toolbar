import { Rect } from "@codemirror/view";
import NoteToolbarPlugin from "main";
import { FrontMatterCache, getIcon, ItemView, MarkdownView, Menu, MenuItem, MenuPositionDef, Notice, Platform, setIcon, setTooltip, TFile, TFolder } from "obsidian";
import { DefaultStyleType, ErrorBehavior, ItemType, LocalVar, MobileStyleType, OBSIDIAN_UI_ELEMENTS, PositionType, ScriptContext, t, ToggleUiStateType, ToolbarItemSettings, ToolbarSettings, ToolbarStyle, VIEW_TYPE_GALLERY, VIEW_TYPE_HELP, VIEW_TYPE_WHATS_NEW } from "Settings/NoteToolbarSettings";
import { calcComponentVisToggles, getItemDisplayText, getItemFallbackName, getViewId, hasStyle, isInstanceOf, isValidUri, putFocusInMenu, waitFor } from "Utils/Utils";

// note: make sure CSS is updated if these are changed
export enum TbarData {
	EmbedIsNoteToolbar = 'data-is-ntb',
    EmbedMeta = 'data-ntb-meta',
	FabMeta = 'data-fab-metadata',
	Launchpad = 'data-is-launchpad',
	LiItemType = 'data-ntb-type',
	Name = 'data-name',
	OverrideTbar = 'data-override-tbar',
	Position = 'data-tbar-position',
	Updated = 'data-updated',
	ViewMode = 'data-view-mode'
}

/**
 * Provides toolbar rendering, update, and cleanup functions.
 */
export default class ToolbarRenderer {

	// floating toolbar element, of which there can be only one
    floatingToolbarEl: HTMLDivElement | null = null;

	phoneTbarPosition: PositionType | null = null;
	private phoneTbarHeightCache: Map<string, { height: number, timestamp: string }> = new Map();

	// for tracking the last clicked element position (which can include callouts)
	lastClickedPos: Rect | undefined;

	activeViewIds: string[] = []; // track opened views, to reduce unneccesary toolbar re-renders
    isRendering: Record<string, boolean> = {}; // track if a toolbar is being rendered in a view, to prevent >1 event from triggering two renders
	// last update key per leaf, to skip static items when nothing changed
	private lastUpdateKeys: Record<string, string> = {};

    constructor(
        private ntb: NoteToolbarPlugin
    ) {}

	/**
	 * Check to see if a floating toolbar is present.
	 * @returns true if a floating toolbar is present and visible; false otherwise.
	 */
	hasFloatingToolbar(): boolean {
		return this.floatingToolbarEl?.isConnected ?? false;
	}

	/**
	 * Check to see if a floating toolbar is present, and is a text toolbar.
	 * @returns true if a text toolbar is present and visible; false otherwise.
	 */
	hasFloatingTextToolbar(): boolean {
		return this.hasFloatingToolbar() && this.floatingToolbarEl?.getAttribute('data-tbar-position') === PositionType.Text;
	}
	
	/**
	 * Check to see if a standard toolbar (non-text toolbar) is present.
	 * @returns true if there's a toolbar; false otherwise.
	 */
	hasToolbar(): boolean {
		return this.ntb.el.getToolbarEl() !== null;
    }

	/**
	 * Check to see if a floating toolbar is in focus.
	 * @returns true if a floating toolbar is in focus; false otherwise.
	 */
	isFloatingToolbarFocussed(): boolean {
		return this.floatingToolbarEl?.contains(activeDocument.activeElement) ?? false;
	}

	/**
	 * Removes the focus class from all items in the toolbar.
	 */
	removeFocusStyle() {
		// remove focus effect from all toolbar items
		const toolbarListEl = this.ntb.el.getToolbarListEl();
		if (toolbarListEl) {
			Array.from(toolbarListEl.children).forEach(element => {
				element.removeClass(ToolbarStyle.ItemFocused);
			});
		}
	}

    /**
     * Adds the styles to the bottom toolbar.
     * @param toolbar toolbar to check for style settings.
     * @param toolbarEl toolbar element.
     */
    renderBottomToolbarStyles(toolbar: ToolbarSettings, toolbarEl: HTMLElement) {
        const bottomStyles: string[] = [];
        if (hasStyle(toolbar, DefaultStyleType.Wide, MobileStyleType.Wide)) {
            bottomStyles.push(`width: 100%`);
        }
        else {
			if (hasStyle(toolbar, DefaultStyleType.Right, MobileStyleType.Right)) bottomStyles.push(`right: 0`)
				else if (hasStyle(toolbar, DefaultStyleType.Left, MobileStyleType.Left)) bottomStyles.push(`left: 0`)
				else bottomStyles.push(this.renderBottomLeftStyle(toolbarEl));
        }
        toolbarEl.setAttribute('style', bottomStyles.join(';'));
    }

    /**
     * Calculates the left position for bottom toolbars.
     * @param toolbarEl toolbar element.
     * @returns CSS style string.
     */
    renderBottomLeftStyle(toolbarEl: HTMLElement): string {
        const viewPaddingOffset = 0;
        // let activeLeaf: MarkdownView | ItemView | null = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
        // if (!activeLeaf) activeLeaf = this.ntb.app.workspace.getActiveViewOfType(ItemView);
        // if (activeLeaf) {
        // 	const contentElStyle = getComputedStyle(activeLeaf?.contentEl);
        // 	viewPaddingOffset = parseFloat(contentElStyle.paddingLeft) || 0;
        // }
        return `left: max(0%, calc(50% - calc(${toolbarEl.offsetWidth}px / 2) + ${viewPaddingOffset}px))`;
    }

    /**
     * Renders the toolbar for the provided toolbar settings.
     * @param toolbar ToolbarSettings
     * @param file TFile for the note that the toolbar is being rendered for
     * @param view MarkdownView or ItemView to render toolbar in; if not provided uses active view
     */
    async render(toolbar: ToolbarSettings, file: TFile | null, view?: ItemView): Promise<void> {

        this.ntb.debug(`render: ${toolbar.name}`);

		// try setting the toolbar's height early, to reduce flickering
		if (Platform.isPhone) {
			const cachedTbarHeight = this.phoneTbarHeightCache.get(toolbar.uuid);
			if (cachedTbarHeight && cachedTbarHeight.timestamp === toolbar.updated) {
				activeDocument.body.style.setProperty('--ntb-toolbar-height', `${cachedTbarHeight.height}px`);
			}
		}

        // get position for this platform; default to 'props' if it's not set for some reason (should not be the case)
        let position: PositionType;
		if (Platform.isMobile) { position = toolbar.position.mobile?.allViews?.position ?? PositionType.Props }
			else { position = toolbar.position.desktop?.allViews?.position ?? PositionType.Props; }

		// the native top bar replaces the view actions the tab bar position renders into
		if (Platform.isPhone && position === PositionType.TabBar && this.ntb.utils.hasNativeChrome()) {
			position = PositionType.Top;
		}

		if (Platform.isPhone) this.phoneTbarPosition = position;

        // if no view is provided, get the active view
        if (!view) view = this.ntb.app.workspace.getActiveViewOfType(MarkdownView) ?? undefined;
        if (!view) view = this.ntb.app.workspace.getActiveViewOfType(ItemView) ?? undefined;
        if (!view) {
			this.ntb.debug("> renderToolbar: can not find active view → exiting");
            return;
        }

		// for styling the meta container, when the toolbar is in the properties position
		if (view instanceof MarkdownView) {
			view.containerEl.setAttribute(TbarData.Position, position);
		}

        if (!(view instanceof MarkdownView)) {
            const isToolbarVisible = this.ntb.utils.hasToolbarForItemView(view);
            if (!isToolbarVisible) {
                this.ntb.debug("> renderToolbar: nothing to render in this view → exiting");
                return;
            }
            if (position === PositionType.Props) position = PositionType.Top;
        }

		if (!this.ntb.utils.hasVisibleItems(toolbar)) {
			this.ntb.debug("> renderToolbar: toolbar has no visible items → rendering as hidden");
			position = PositionType.Hidden;
		}

        const useLaunchpad = Boolean(
            !(view instanceof MarkdownView) && view.getViewType() === 'empty' 
            && this.ntb.settings.showLaunchpad && this.ntb.settings.emptyViewToolbar
        );
		if (useLaunchpad) {
			// make sure toolbar is in a valid position for launchpad
			if (![PositionType.Props, PositionType.FabLeft, PositionType.FabRight].includes(position)) {
				position = PositionType.Props;
			}
		}

		// create toolbar container
        let noteToolbarElement: HTMLElement | undefined;
        const embedBlock = (position === PositionType.TabBar) ? createEl('button') : createDiv();
        embedBlock.addClass('cg-note-toolbar-container');
        if (toolbar.uuid) embedBlock.id = toolbar.uuid;
        const markdownViewMode = (view instanceof MarkdownView) ? view.getMode() : '';
        embedBlock.setAttrs({
            [TbarData.Name]: toolbar.name,
            [TbarData.Position]: position,
            [TbarData.Updated]: toolbar.updated,
            [TbarData.ViewMode]: markdownViewMode
        });
		embedBlock.toggleAttribute(TbarData.Launchpad, useLaunchpad);

        // render the toolbar based on its position
        switch (position) {
            case PositionType.FabLeft:
            case PositionType.FabRight: {
                noteToolbarElement = await this.renderAsFab(toolbar, position);
                embedBlock.append(noteToolbarElement);
                this.ntb.registerDomEvent(embedBlock, 'click', (e) => this.ntb.toolbars.onClickFab(e, noteToolbarElement!));
                // render toolbar in context menu if a default item is set
                if (toolbar.defaultItem) {
                    this.ntb.registerDomEvent(noteToolbarElement, 'contextmenu', async (event) => {
                        await this.renderAsMenu(toolbar, file).then(menu => {
                            navigator.vibrate(50);
                            menu.showAtPosition(event);
                            if (isInstanceOf(event, KeyboardEvent)) putFocusInMenu();
                        });
                    });
                }
                else {
                    this.ntb.registerDomEvent(noteToolbarElement, 'contextmenu', (e) => this.ntb.toolbars.onContextMenu(e));
                }
                break;
			}
            case PositionType.TabBar: {
                setIcon(embedBlock, toolbar.icon || this.ntb.settings.icon);
                setTooltip(embedBlock, toolbar.name);
                embedBlock.addClasses(['clickable-icon', 'view-action']);
                this.ntb.registerDomEvent(embedBlock, 'click', (e) => this.ntb.toolbars.onClickFab(e, noteToolbarElement!));
                this.ntb.registerDomEvent(embedBlock, 'contextmenu', (e) => this.ntb.toolbars.onContextMenu(e));
                break;
            }
            case PositionType.Bottom:
            case PositionType.Props:
            case PositionType.Top: {
                noteToolbarElement = await this.renderAsCallout(toolbar, position, file, view);
                // extra div workaround to emulate callout-in-content structure, to use same sticky css
                const div = createDiv();
                div.append(noteToolbarElement);
                embedBlock.addClasses(['cm-embed-block', 'cm-callout', 'cg-note-toolbar-bar-container']);
				embedBlock.setAttribute(TbarData.EmbedMeta, [...toolbar.defaultStyles, ...toolbar.mobileStyles].join('-'));
                embedBlock.append(div);
                this.ntb.registerDomEvent(embedBlock, 'contextmenu', (e) => this.ntb.toolbars.onContextMenu(e));
                this.ntb.registerDomEvent(embedBlock, 'keydown', (e) => this.ntb.toolbars.onKeyDown(e));	
                break;
            }
            case PositionType.Hidden:
            default:
                // we're not rendering it
                break;
        }

		// render as a launchpad toolbar if applicable
        view.contentEl.toggleClass('note-toolbar-launchpad-container', useLaunchpad);
        if (useLaunchpad && noteToolbarElement) {
            noteToolbarElement.addClass('note-toolbar-launchpad');
            view.contentEl.insertAdjacentElement('afterbegin', embedBlock);
            return;
        }

		this.updatePhoneNavigation(position);

        // add the toolbar to the editor or modal UI
        const modalEl = activeDocument.querySelector('.modal-container .note-toolbar-ui') as HTMLElement;
        const viewEl = view?.containerEl as HTMLElement | null;
        switch(position) {
            case PositionType.Bottom:
                // position relative to modal container if in a modal
                if (modalEl) modalEl.insertAdjacentElement('afterbegin', embedBlock)
					else if (viewEl) viewEl.insertAdjacentElement('afterbegin', embedBlock)
                    else this.ntb.debug(`> renderToolbar: Unable to find active leaf to insert toolbar`);
                break;
            case PositionType.FabLeft:
            case PositionType.FabRight:
                // position relative to modal container if in a modal
                if (modalEl) modalEl.appendChild(embedBlock);
                else if (Platform.isPhone) {
					const navbarEl = activeDocument.querySelector('.mobile-navbar') as HTMLElement;
					navbarEl?.insertAdjacentElement('afterend', embedBlock);
				}
				else {
					viewEl?.appendChild(embedBlock);
				}
                break;
            case PositionType.TabBar: {
                const viewActionsEl = viewEl?.querySelector('.view-actions') as HTMLElement;
                viewActionsEl.insertAdjacentElement('afterbegin', embedBlock);
                break;
            }
            case PositionType.Top: {
                const viewHeader = viewEl?.querySelector('.view-header') as HTMLElement;
                // FIXME: add to modal header, but this is causing duplicate toolbars
                // if (modalEl) viewHeader = modalEl.querySelector('.modal-header') as HTMLElement;
                if (viewHeader) {
					// sidebar transitions can detach and reattach the old toolbar; drop duplicates
					if (Platform.isPhone) {
						this.ntb.el.getAllToolbarEl(view)
							.forEach(el => { if (el.id === toolbar.uuid && el !== embedBlock) el.remove(); });
					}
					viewHeader.insertAdjacentElement(Platform.isPhone ? 'beforebegin' : 'afterend', embedBlock);
				}
				else this.ntb.debug("> renderToolbar: Unable to find .view-header to insert toolbar");
				// update height for header repositioning on phones
				if (Platform.isPhone) {
					const setToolbarHeight = () => {
						const height = embedBlock.offsetHeight;
						if (height === 0) return;
						activeDocument.body.style.setProperty('--ntb-toolbar-height', `${height}px`);
						this.phoneTbarHeightCache.set(toolbar.uuid, { height, timestamp: toolbar.updated });
					};
					embedBlock.addEventListener('transitionend', setToolbarHeight);
					// fallback: if no transition fires (e.g. on restart), read height after layout settles
					window.setTimeout(setToolbarHeight, 200);
				}
                break;
            }
            default:
                // default case includes Hidden and Props positions; Hidden is rendered for command reference
                if (view instanceof MarkdownView) {
                    // inject it between the properties and content divs
                    let propsEl = this.ntb.el.getPropsEl(view);
                    if (!propsEl) {
						// fix: (#464) insert delays in case properties hasn't been rendered in Preview mode yet
						for (const delay of [50, 100, 200]) {
							await sleep(delay);
							propsEl = this.ntb.el.getPropsEl(view);
							if (propsEl) break;
						}
						if (!propsEl) this.ntb.debug("> renderToolbar: Unable to find .metadata-container to insert toolbar");
                    }
                    propsEl?.insertAdjacentElement("afterend", embedBlock);
                }
                break;
        }

		// set a Bottom toolbar's horizontal position once it is in the DOM
		if (position === PositionType.Bottom && embedBlock.isConnected) {
			this.renderBottomToolbarStyles(toolbar, embedBlock);
		}

		// fix: (#415) unable to connect Canvas cards when the toolbar is in Top (fixed) position
		if (view.getViewType() === 'canvas') view.onResize();

        this.ntb.debug(`> 🎨 Rendered toolbar: "${toolbar.name}" in view:`, getViewId(view));

    }
    
    /**
     * Renders the given toolbar as a callout (to add to the container) and returns it.
     * @param toolbar ToolbarSettings to render
	 * @param position PositionType of the toolbar, to set as a data attribute to assist with styling
     * @param file TFile of the note to render the toolbar for
     * @param view ItemView to render toolbar in, just used for context
     * @returns HTMLElement cg-note-toolbar-callout
     */
    async renderAsCallout(toolbar: ToolbarSettings, position: PositionType, file: TFile | null, view?: ItemView): Promise<HTMLElement> {
        
        /* create the unordered list of menu items */
        const noteToolbarUl = createEl("ul");
        noteToolbarUl.setAttribute("role", "menu");

		// don't open the sidebars if the toolbar is not wrapping items
		if (Platform.isMobile && toolbar.mobileStyles.includes(MobileStyleType.NoWrap)) {
			noteToolbarUl.setAttribute('data-ignore-swipe', 'true');
		}

        const noteToolbarLiArray = await this.renderLItems(toolbar, file, view);
        noteToolbarUl.append(...noteToolbarLiArray);

        const noteToolbarCallout = createDiv();

        // don't render content if it's empty, but keep the metadata so the toolbar commands & menu still work
        // TODO: also check if all child items are display: none - use Platform.isMobile and check the mb booleans, dk otherwise?
        if (toolbar.items.length > 0) {

            const noteToolbarCalloutContent = createDiv();
            noteToolbarCalloutContent.className = "callout-content";
            noteToolbarCalloutContent.append(noteToolbarUl);

            noteToolbarCallout.addClasses(["callout", "cg-note-toolbar-callout"]);
            if (toolbar.customClasses) noteToolbarCallout.addClasses([...toolbar.customClasses.split(' ')]);
            noteToolbarCallout.setAttribute("data-callout", "note-toolbar");
            noteToolbarCallout.setAttribute("data-callout-metadata", [...toolbar.defaultStyles, ...toolbar.mobileStyles].join('-'));
			noteToolbarCallout.setAttribute("data-tbar-position", position);
            noteToolbarCallout.append(noteToolbarCalloutContent);
            
            // support for Page preview plugin
            this.ntb.registerDomEvent(noteToolbarCallout, 'mouseover', async (evt: MouseEvent) => {
                const target = (evt.target as HTMLElement)?.closest('.external-link');
                const type = target?.getAttribute('data-toolbar-link-attr-type');
                if (target && type && [ItemType.File, ItemType.Uri].includes(type as ItemType)) {
                    let itemLink = target.getAttribute('href') || '';
					const errorContext: ScriptContext = { errorBehavior: ErrorBehavior.Ignore, component: 'URI', toolbar };
                    itemLink = await this.ntb.vars.replaceVars(itemLink, this.ntb.app.workspace.getActiveFile(), errorContext);
                    // make sure it's not actually a folder or URI, as we can't preview them
                    const isFolder = this.ntb.app.vault.getAbstractFileByPath(itemLink) instanceof TFolder;
                    const isUri = (((type as ItemType) === ItemType.Uri) && isValidUri(itemLink));
                    if (!isFolder && !isUri) {
                        // source doesn't seem to be required as Page preview plugin settings aren't being respected
                        this.ntb.app.workspace.trigger('hover-link', {
                            event: evt,
                            source: '',
                            hoverParent: noteToolbarCallout,
                            targetEl: target,
                            linktext: itemLink,
                        });
                    }
                }
            });

        }

        return noteToolbarCallout;

    }

	/**
	 * Returns the callout LIs for the items in the given toolbar.
	 * @param toolbar ToolbarSettings to render
	 * @param file TFile to render the toolbar for
	 * @param view ItemView items are being rendered for, for context
	 * @param recursions tracks how deep we are to stop recursion
	 * @returns Array of HTMLLIElements
	 */
	async renderLItems(toolbar: ToolbarSettings, file: TFile | null, view?: ItemView, recursions: number = 0): Promise<HTMLLIElement[]> {

		if (recursions >= 2) {
			return []; // stop recursion
		}

		const noteToolbarLiArray: HTMLLIElement[] = [];

		const { resolvedLabels, resolvedTooltips } = await this.ntb.vars.resolveText(toolbar, file);

		for (let i = 0; i < toolbar.items.length; i++) {

			const item = toolbar.items[i];

			// TODO: use calcItemVisToggles for the relevant platform here instead?
			// filter out empty items on display
			const isDecorator = [ItemType.Break, ItemType.Group, ItemType.Separator, ItemType.Spreader].includes(item.linkAttr.type);
			if ((item.label === "" && item.icon === "") && !isDecorator) {
				continue;
			}

			let toolbarItem: HTMLElement | undefined = undefined;
			const [showOnDesktop, showOnMobile, , showInMode] = this.ntb.utils.calcItemVisToggles(item.visibility);
			
			if (item.linkAttr.type === ItemType.Group) {
				// recurse into group toolbar items
				const groupToolbar = this.ntb.settingsManager.getToolbar(item.link);
				if (groupToolbar) {
					if (showInMode && (Platform.isMobile && showOnMobile) || (Platform.isDesktop && showOnDesktop)) {
						const groupLItems = await this.renderLItems(groupToolbar, file, view, recursions + 1);
						noteToolbarLiArray.push(...groupLItems);
					}
				}
			}
			else {
				toolbarItem = this.renderItem(item, view, resolvedLabels, resolvedTooltips);
			}

			// we have a valid item element setup...
			if (toolbarItem) {
				// create its list item container 
				const noteToolbarLi = createEl('li');
				noteToolbarLi.dataset.index = i.toString();
				noteToolbarLi.setAttribute('data-ntb-type', item.linkAttr.type);
				// hide if it's resolved to empty value
				const isEmpty = !item.icon && (resolvedLabels[item.uuid] === '') && !isDecorator; 
				if (isEmpty) noteToolbarLi.addClass('hide');
				// set its visibility
				if (!showInMode) noteToolbarLi.addClass('hide-in-mode');
				if (!showOnMobile) noteToolbarLi.addClass('hide-on-mobile');
				if (!showOnDesktop) noteToolbarLi.addClass('hide-on-desktop');

				const varErrorContext: ScriptContext = { 
					component: 'URI', errorBehavior: ErrorBehavior.Display, item, toolbar
				};
				const isLinkEmpty = this.ntb.vars.hasVars(item.link) && (await this.ntb.vars.replaceVars(item.link, file, varErrorContext) === '');
				if (isLinkEmpty) noteToolbarLi.addClass('hide');

				// disable if it's a command that's not available
				if (item.linkAttr.type === ItemType.Command) {
					const isCommandAvailable = view ? this.ntb.items.isCommandItemAvailable(item, view) : true;
					if (!isCommandAvailable) {
						noteToolbarLi.ariaDisabled = 'true';
						toolbarItem.ariaDisabled = 'true';
						setTooltip(
							toolbarItem, 
							item.tooltip ? `${item.tooltip} (${t('toolbar.item-unavailable-tooltip')})` : t('toolbar.item-unavailable-tooltip')
						);
					}
					else {
						noteToolbarLi.ariaDisabled = 'false';
						toolbarItem.ariaDisabled = 'false';
						setTooltip(toolbarItem, item.tooltip ?? '');
					}
				}

				// setTooltip() names the item after its tooltip on non-phone platforms;
				// otherwise give the item a name of its own, on the item element itself
				const itemLabel = resolvedLabels ? (resolvedLabels[item.uuid] ?? item.label) : item.label;
				const itemTooltip = resolvedTooltips ? (resolvedTooltips[item.uuid] ?? item.tooltip) : item.tooltip;
				if (!(itemTooltip && !Platform.isPhone)) {
					const accessibleName = itemLabel || itemTooltip || getItemFallbackName(this.ntb, item);
					if (accessibleName) toolbarItem.ariaLabel = accessibleName;
				}

				// update li active-file property, to allow tab-like styling
				await this.updateActiveFileTab(noteToolbarLi, item, file);

				// add it to the list container
				noteToolbarLi.append(toolbarItem);
				noteToolbarLiArray.push(noteToolbarLi);
			}

		}

		return noteToolbarLiArray;

	}

	/**
	 * Renders a single toolbar item and returns it as an HTMLElement.
	 * @param item ToolbarItemSettings to render
	 * @param view ItemView, to confirm if we're in an empty view or not
	 * @param resolvedLabels map of resolved labels for the toolbar items, keyed by item UUID
	 * @param resolvedTooltips map of resolved tooltips for the toolbar items, keyed by item UUID
	 * @returns HTMLElement for the toolbar item, or undefined if the item should not be rendered
	 */
	renderItem(
		item: ToolbarItemSettings,
		view?: ItemView,
		resolvedLabels?: Record<string, string>,
		resolvedTooltips?: Record<string, string>
	): HTMLElement | undefined {

		// TODO: use calcItemVisToggles for the relevant platform here instead?
		// filter out empty items on display
		if ((item.label === "" && item.icon === "") 
			&& ![ItemType.Break, ItemType.Group, ItemType.Separator, ItemType.Spreader].includes(item.linkAttr.type)) {
			return undefined;
		}

		let toolbarItem: HTMLElement | undefined = undefined;
		// const [showOnDesktop, showOnMobile, , showInMode] = this.ntb.utils.calcItemVisToggles(item.visibility);
		
		switch (item.linkAttr.type) {
			case ItemType.Break:
			case ItemType.Separator:
			case ItemType.Spreader: {
				if (view?.getViewType() === 'empty' && this.ntb.settings.showLaunchpad) return undefined;
				toolbarItem = createEl('data');
				toolbarItem.setAttribute(
					item.linkAttr.type === ItemType.Break ? 'data-break' : item.linkAttr.type === ItemType.Separator ? 'data-sep' : 'data-spread', '');
				toolbarItem.setAttribute('role', 'separator');
				break;
			}
			case ItemType.Group: {
				// ignore here, as groups are handled in renderLItems() to avoid recursion issues
				break;
			}
			default: {
				// changed to span as temporary(?) fix (#19) for links on Android
				toolbarItem = createSpan();
				toolbarItem.className = "external-link";
				toolbarItem.setAttrs({
					'href': item.link,
					'role': 'link',
					'rel': 'noopener'
				});
				toolbarItem.tabIndex = 0;
				Object.entries(item.linkAttr).forEach(([key, value]) => {
					toolbarItem?.setAttribute(`data-toolbar-link-attr-${key}`, value as string);
				});

				if (!Platform.isPhone) {
					const itemCommand = this.ntb.commands.getCommandFor(item);
					const hotkeyText = itemCommand ? this.ntb.hotkeys.getHotkeyText(itemCommand) : undefined;
					const tooltipText = resolvedTooltips ? (resolvedTooltips[item.uuid] ? resolvedTooltips[item.uuid] + (hotkeyText ? ` (${hotkeyText})` : '') : hotkeyText || '') : '';
					if (tooltipText) setTooltip(toolbarItem, tooltipText, { placement: "top" });
				}

				this.ntb.registerDomEvent(toolbarItem, 'click', (e) => this.ntb.items.onItemClick(e));
				this.ntb.registerDomEvent(toolbarItem, 'auxclick', (e) => this.ntb.items.onItemClick(e));
	
				const [dkHasIcon, dkHasLabel, mbHasIcon, mbHasLabel, , ] = calcComponentVisToggles(item.visibility);
				if (item.label) {
					const labelText = resolvedLabels ? resolvedLabels[item.uuid] : item.label;
					if (item.icon) {
						const itemIcon = toolbarItem.createSpan();
						this.setComponentDisplayClass(itemIcon, dkHasIcon, mbHasIcon);
						setIcon(itemIcon, item.icon);
	
						const itemLabelEl = toolbarItem.createSpan();
						this.setComponentDisplayClass(itemLabelEl, dkHasLabel, mbHasLabel);
						itemLabelEl.innerText = labelText;
						itemLabelEl.addClass('cg-note-toolbar-item-label');
					}
					else {
						this.setComponentDisplayClass(toolbarItem, dkHasLabel, mbHasLabel);
						toolbarItem.innerText = labelText;
						toolbarItem.addClass('cg-note-toolbar-item-label');
					}
				}
				else {
					this.setComponentDisplayClass(toolbarItem, dkHasIcon, mbHasIcon);
					setIcon(toolbarItem, item.icon);
				}
				break;
			}
		}

		if (toolbarItem) {
			// set the element's ID
			toolbarItem.id = item.uuid;
			toolbarItem.addClass('cg-note-toolbar-item');
		}

		return toolbarItem;

	}

	/**
	 * Creates a floating button to attach event to, to render the menu.
	 * @param position button position (i.e., 'fabl' or 'fabr') 
	 * @returns HTMLElement cg-note-toolbar-fab
	 */
	async renderAsFab(toolbar: ToolbarSettings, position: string): Promise<HTMLElement> {

		const noteToolbarFabContainer = createDiv();
		noteToolbarFabContainer.addClass('cg-note-toolbar-fab-container');
		noteToolbarFabContainer.setAttrs({
			role: 'group',
			'data-tbar-position': position
		});

		const noteToolbarFabButton = createEl('button');
		noteToolbarFabButton.addClass('cg-note-toolbar-fab');
		noteToolbarFabButton.setAttribute(TbarData.FabMeta, [...toolbar.defaultStyles, ...toolbar.mobileStyles].join('-'));

		const defaultItem = toolbar.defaultItem ? this.ntb.settingsManager.getToolbarItemById(toolbar.defaultItem) : undefined;
		// show default item if set
		if (defaultItem) {
			const activeFile = this.ntb.app.workspace.getActiveFile();
			let defaultItemText = defaultItem.label || defaultItem.tooltip;
			const errorContext: ScriptContext = { errorBehavior: ErrorBehavior.Report, item: defaultItem, toolbar };
			if (this.ntb.vars.hasVars(defaultItemText)) defaultItemText = await this.ntb.vars.replaceVars(defaultItemText, activeFile, errorContext);
			noteToolbarFabButton.setAttribute('aria-label', defaultItemText);
			setIcon(noteToolbarFabButton, defaultItem.icon ? defaultItem.icon : this.ntb.settings.icon);
		}
		else {
			noteToolbarFabButton.setAttribute('aria-label', toolbar.name);
			setIcon(noteToolbarFabButton, toolbar.icon || this.ntb.settings.icon);
		}
		
		noteToolbarFabContainer.append(noteToolbarFabButton);

		return noteToolbarFabContainer;

	}

	/**
	 * Renders the given toolbar as a menu and returns it.
	 * @param toolbar ToolbarSettings to show menu for.
	 * @param activeFile TFile to show menu for.
	 * @returns Menu with toolbar's items
	 */
	async renderAsMenu(
		toolbar: ToolbarSettings, 
		activeFile: TFile | null
	): Promise<Menu> {

		const menu = new Menu();

		if (Platform.isPhone) {
			menu.addItem((item: MenuItem) => {
				item
					.setTitle(toolbar.name)
					.setIsLabel(true)
			});
		}

		await this.renderMenuItems(menu, toolbar, activeFile);

		// add class so we can style the menu
		menu.dom.addClass('note-toolbar-menu');

		// add ID in case it's needed for styling
		menu.dom.id = toolbar.uuid;

		// apply custom classes to the sub-menu by getting the note's toolbar 
		const activeToolbar = this.ntb.settingsManager.getCurrentToolbar();
		if (activeToolbar) {
			menu.dom.setAttribute(TbarData.EmbedMeta, [...activeToolbar.defaultStyles, ...activeToolbar.mobileStyles].join('-'));
			if (activeToolbar.customClasses) menu.dom.addClasses([...activeToolbar.customClasses.split(' ')]);
		}

		return menu;

	}

	/**
	 * Adds items from the given toolbar to the given menu.
	 * @param menu Menu to add items to.
	 * @param toolbar ToolbarSettings to add menu items for.
	 * @param file TFile to show menu for.
	 * @param recursions tracks how deep we are to stop recursion.
	 * @param resolveVars set to false to skip variable resolution.
	 * @param resolvedMenuText optional map of resolved menu text, keyed by item UUID; generated if not provided.
	 * @returns 
	 */
	async renderMenuItems(
		menu: Menu, 
		toolbar: ToolbarSettings, 
		file: TFile | null, 
		recursions: number = 0, 
		resolveVars = true,
		resolvedMenuText?: Map<string, { title: string; resolvedLink: string }>
	): Promise<void> {

		// fix: vars in display text + links need to be resolved async first, so native menus render properly (#606)
		if (!resolvedMenuText) {
			resolvedMenuText = await this.resolveMenuVars(toolbar, file, resolveVars);
		}

		this.renderMenuItemsSync(menu, toolbar, file, recursions, resolveVars, resolvedMenuText);

	}

	/**
	 * Synchronous version of {@link renderMenuItems}. Does not resolve vars.
	 */
	renderMenuItemsSync(
		menu: Menu, 
		toolbar: ToolbarSettings, 
		file: TFile | null, 
		recursions: number = 0, 
		// TODO: this param is not used, but is kept for compatibility with the async version; consider removing it
		resolveVars = true,
		resolvedMenuText: Map<string, { title: string; resolvedLink: string }>
	): void {

		if (recursions >= 2) {
			return; // stop recursion
		}

		// check if the toolbar has icons, so we know whether to show placeholders or not
		// FIXME: this does not take platform visibility into account
		const hasIcons = toolbar.items.some(item => item.icon?.length);

		const toolbarView = this.ntb.app.workspace.getActiveViewOfType(ItemView);

		for (const toolbarItem of toolbar.items) { 
			// skip empty items
			if (![ItemType.Break, ItemType.Group, ItemType.Separator, ItemType.Spreader].includes(toolbarItem.linkAttr.type) &&
				!toolbarItem.icon && !toolbarItem.label && !toolbarItem.tooltip) continue;
		
			const [showOnDesktop, showOnMobile, , showInMode] = this.ntb.utils.calcItemVisToggles(toolbarItem.visibility);

			if (showInMode && ((Platform.isMobile && showOnMobile) || (Platform.isDesktop && showOnDesktop))) {
				// replace variables in labels (or tooltip, if no label set)
				const resolvedItemText = resolvedMenuText.get(toolbarItem.uuid);
				const title = resolvedItemText?.title ?? (toolbarItem.label || toolbarItem.tooltip || '');
				switch(toolbarItem.linkAttr.type) {
					// show breaks and spreaders as separators in menus
					case ItemType.Break:
					case ItemType.Separator:
					case ItemType.Spreader:
						menu.addSeparator();
						break;
					case ItemType.Group: {
						const groupToolbar = this.ntb.settingsManager.getToolbar(toolbarItem.link);
						if (groupToolbar) {
							this.renderMenuItemsSync(
								menu, groupToolbar, file, recursions + 1, resolveVars, resolvedMenuText
							);
						}
						break;
					}
					case ItemType.Menu:
						// the sub-menu UI doesn't appear to work on mobile, so default to treat as link
						if (!Platform.isMobile) {
							// display menus in sub-menus, but only if we're not more than a level deep
							if (recursions >= 1) break;
							menu.addItem((item: MenuItem) => {
								item
									.setIcon(toolbarItem.icon && getIcon(toolbarItem.icon)
										? toolbarItem.icon 
										: (hasIcons ? 'note-toolbar-empty' : null))
									.setTitle(title);
								const subMenu = item.setSubmenu();
								// add class so we can style the menu
								subMenu.dom.addClass('note-toolbar-menu');
								// apply custom classes to the sub-menu by getting the note's toolbar 
								const activeToolbar = this.ntb.settingsManager.getCurrentToolbar();
								if (activeToolbar) {
									subMenu.dom.setAttribute(TbarData.EmbedMeta, [...activeToolbar.defaultStyles, ...activeToolbar.mobileStyles].join('-'));
									if (activeToolbar.customClasses) subMenu.dom.addClasses([...activeToolbar.customClasses.split(' ')]);
								}
								// render the sub-menu items
								const menuToolbar = this.ntb.settingsManager.getToolbar(toolbarItem.link);
								if (menuToolbar) {
									subMenu.dom.id = menuToolbar.uuid; // add ID in case it's needed for styling
									this.renderMenuItemsSync(
										subMenu, menuToolbar, file, recursions + 1, resolveVars, resolvedMenuText
									);
								}
							});
							break;
						}
						// fall through
					default: {
						// don't show the item if the link has variables and resolves to nothing
						if (resolveVars && this.ntb.vars.hasVars(toolbarItem.link)) {
							const resolvedLink = resolvedItemText?.resolvedLink ?? toolbarItem.link;
							if (resolvedLink === "") {
								this.ntb.debug('renderMenuItems: resolved link is empty - skipping');
								break;
							}
						}

						menu.addItem((item: MenuItem) => {
							const itemTitleFr = new DocumentFragment();
							itemTitleFr.append(title);
							// show hotkey
							if (!Platform.isPhone) {
								const itemCommand = this.ntb.commands.getCommandFor(toolbarItem);
								if (itemCommand) {
									const itemHotkeyEl = this.ntb.hotkeys.getHotkeyEl(itemCommand);
									if (itemHotkeyEl) itemTitleFr.appendChild(itemHotkeyEl);
								}
							}
							// create the item
							item
								.setIcon(toolbarItem.icon && getIcon(toolbarItem.icon)
									? toolbarItem.icon 
									: (hasIcons ? 'note-toolbar-empty' : null))
								.setTitle(itemTitleFr)
								.onClick(async (menuEvent) => {
									await this.ntb.items.handleItemLink(toolbarItem, menuEvent, file);
									// fixes issue where focus sticks on executing commands
									if (toolbarItem.linkAttr.type !== ItemType.Menu) {
										this.removeFocusStyle();
										// note: was previously also focussing in the editor here, but this was removing focus from command items (like find/replace) used from the menu #575
									}
								});
							// disable item if it's not available
							const isCommandAvailable = this.ntb.items.isCommandItemAvailable(toolbarItem, toolbarView);
							item.setDisabled(!isCommandAvailable);
							// set its ID, just for styling purposes
							item.dom.id = toolbarItem.uuid;
						});
						break;
					}
				}
			}
		};

	}

	/**
	 * Resolves variables in menu item labels + links, and returns a map of resolved text.
	 * @param toolbar ToolbarSettings to add menu items for.
	 * @param file TFile to show menu for.
	 * @param resolveVars set to false to skip variable resolution.
	 * @param recursions tracks how deep we are to stop recursion.
	 * @param resolvedMenuText optional map of resolved text, keyed by item UUID, used for recursion to build final text map.
	 * @returns resolved menu text
	 */
	private async resolveMenuVars(
		toolbar: ToolbarSettings, 
		file: TFile | null, 
		resolveVars: boolean, 
		recursions: number = 0,
		resolvedMenuText = new Map<string, { title: string; resolvedLink: string }>()
	): Promise<Map<string, { title: string; resolvedLink: string }>> {

		if (recursions >= 2) {
			return resolvedMenuText;
		}

		for (const item of toolbar.items) {
			const title = resolveVars 
				? await this.ntb.items.getItemText(item, file, false, resolveVars)
				: (item.label || item.tooltip || '');
			
			let resolvedLink = item.link;
			if (resolveVars && this.ntb.vars.hasVars(item.link)) {
				const errorContext: ScriptContext = { errorBehavior: ErrorBehavior.Report, item, toolbar };
				resolvedLink = await this.ntb.vars.replaceVars(item.link, file, errorContext);
			}

			resolvedMenuText.set(item.uuid, { title, resolvedLink });

			// recurse into groups and menus to resolve their items as well
			if (item.linkAttr.type === ItemType.Group || item.linkAttr.type === ItemType.Menu) {
				const subToolbar = this.ntb.settingsManager.getToolbar(item.link);
				if (subToolbar) {
					await this.resolveMenuVars(subToolbar, file, resolveVars, recursions + 1, resolvedMenuText);
				}
			}
		}
		return resolvedMenuText;
	}

	/**
	 * Synchronous version of {@link resolveMenuVars}, but does not resolve any variables.
	 * @param toolbar ToolbarSettings to add menu items for.
	 * @param resolvedMenuText optional map of resolved text, keyed by item UUID, used for recursion to build final text map.
	 * @param recursions tracks how deep we are to stop recursion.
	 * @returns resolved menu text
	 */
	resolveMenuTextSync(
		toolbar: ToolbarSettings,
		resolvedMenuText = new Map<string, { title: string; resolvedLink: string }>(),
		recursions = 0
	): Map<string, { title: string; resolvedLink: string }> {
		if (recursions >= 2) {
			return resolvedMenuText;
		}

		for (const item of toolbar.items) {
			// titles with unresolved variables can't be shown as-is: fall back to the label or tooltip, and truncate if too long
			let title = item.label || item.tooltip || '';
			if (this.ntb.vars.hasVars(title)) title = getItemDisplayText(this.ntb, item);
			if (this.ntb.vars.hasVars(title) && title.length > 24) title = title.slice(0, 24) + '...';
			resolvedMenuText.set(item.uuid, {
				title,
				resolvedLink: item.link
			});

			// recurse into groups and menus
			if (item.linkAttr.type === ItemType.Group || item.linkAttr.type === ItemType.Menu) {
				const subToolbar = this.ntb.settingsManager.getToolbar(item.link);
				if (subToolbar) {
					this.resolveMenuTextSync(
						subToolbar,
						resolvedMenuText,
						recursions + 1
					);
				}
			}
		}

		return resolvedMenuText;
	}

	/**
	 * Renders the toolbar in the provided view or active view, assuming it needs one.
	 */
	async renderForView(view?: ItemView) {

		let toolbarView = view ? view : this.ntb.app.workspace.getActiveViewOfType(ItemView);
		// fix: if Backlinks was previously open it becomes an active view, so fall back to most recent
		if (!toolbarView && Platform.isPhone) {
			const leaf = this.ntb.app.workspace.getMostRecentLeaf();
			toolbarView = (leaf?.view instanceof ItemView) ? leaf.view : null;
		}

		let activeFile: TFile | null = null;
		if (!toolbarView) return;
		if (toolbarView instanceof MarkdownView) {
			activeFile = toolbarView.file;
		}
		else if (toolbarView instanceof ItemView) {
			const viewState = toolbarView.getState();
			const abstractFile = viewState.file ? this.ntb.app.vault.getAbstractFileByPath(viewState.file as string) : null;
			if (abstractFile && abstractFile instanceof TFile) activeFile = abstractFile; 
		}
		
		// for notes and other file types
		if (activeFile) {
			const frontmatter = activeFile ? this.ntb.app.metadataCache.getFileCache(activeFile)?.frontmatter : undefined;
			await this.checkAndRender(activeFile, frontmatter, toolbarView);
		}
		// for New tab + Web viewer views
		else {
			const nonFiletoolbar = toolbarView?.getViewType() === 'webviewer' 
				? this.ntb.settings.webviewerToolbar 
				: this.ntb.settings.emptyViewToolbar;
			if (nonFiletoolbar) {
				const toolbar = this.ntb.settingsManager.getToolbarById(nonFiletoolbar);
				const toolbarRemoved = this.removeIfNeeded(toolbar, toolbarView);
				if (toolbar) {
					// render the toolbar if we have one, and we don't have an existing toolbar to keep
					if (Platform.isPhone || toolbarRemoved) {
						this.ntb.debug('renderForView: rendering...');
						await this.render(toolbar, null, toolbarView);
					}
					this.ntb.debug('renderForView: updating...');
					await this.update(toolbar, null, toolbarView);
				}
			}
		}

		void this.restorePropsState();

	}

	/**
	 * Iterates all leaves and renders toolbars for all active leaves.
	 */
	renderForAllLeaves() {
		this.ntb.app.workspace.iterateAllLeaves(leaf => {
			if (leaf.view instanceof ItemView) void this.renderForView(leaf.view);
		});
	}

	/**
	 * Sets the appropriate class on the given component, based on its visibility settings.
	 * @param element HTMLElement to set the display class on
	 * @param dkVisible true if component is visible on desktop
	 * @param mbVisibile true if component is visible on mobile
	 */
	setComponentDisplayClass(element: HTMLElement, dkVisible: boolean, mbVisibile: boolean): void {
		// remove any display classes in case they were set elsewhere
		element.removeClasses(['hide', 'hide-on-desktop', 'hide-on-mobile']);
		if (!dkVisible && !mbVisibile) {
			element.addClass('hide');
		} else {
			if (!dkVisible) element.addClass('hide-on-desktop');
			if (!mbVisibile) element.addClass('hide-on-mobile');
			// !tabVisible && element.addClass('hide-on-tablet');
		}
	}

	/**
	 * Shows toolbar menu at the given element, adjusting its position if necessary.
	 * @param Menu
	 * @param Element to position the menu at, or null if using a saved menu position.
	 */
	showMenuAtElement(menu: Menu, clickedItemEl: Element | null) {

		this.ntb.debug('showMenuAtElement', menu, clickedItemEl);
		let menuPos: MenuPositionDef | undefined = undefined;

		// store menu position for sub-menu positioning
		if (clickedItemEl) {
			const elemRect = clickedItemEl.getBoundingClientRect();
			menuPos = { x: elemRect.x, y: elemRect.bottom, overlap: true, left: false };
			this.ntb.app.saveLocalStorage(LocalVar.MenuPos, JSON.stringify(menuPos));
		}

		// if we don't have a position yet, try to get it from the previous menu
		if (!menuPos) {
			const previousPosData = this.ntb.app.loadLocalStorage(LocalVar.MenuPos) as string;
			if (previousPosData) {
				try {
					menuPos = JSON.parse(previousPosData) as MenuPositionDef;
				}
				catch (error) {
					this.ntb.warn('Error loading saved menu position from local storage; clearing.', error);
					// clear the value if it's problematic
					this.ntb.app.saveLocalStorage(LocalVar.MenuPos, null);
				}
			}
		}

		// position (and potentially offset) the menu, and then set focus in it if necessary
		if (menuPos) {
			this.showMenuAtPosition(menu, menuPos);
		}

	}

	/**
	 * Shows a menu at the given position, but also repositions it if it's too close to the window edge.
	 */
	showMenuAtPosition(menu: Menu, position: MenuPositionDef) {
		menu.showAtPosition(position);
		// if the menu does not open to the left (=default?)
		if (!position.left) {
			// reposition if the menu overlaps the right edge
			const menuOverflow = activeWindow.innerWidth - (position.x + menu.dom.offsetWidth);
			// not sure why this is close to 2 -- border pixels on either side? is this theme-dependent?
			if (menuOverflow <= 2) {
				// this.ntb.debug('⬅️ repositioned menu');
				// show the menu along the right edge of the window instead
				menu.showAtPosition( { x: activeWindow.innerWidth, y: position.y, overlap: true, left: true } );
			}
		}
	}

	/**
	 * Displays the provided toolbar at the given position, or at the user's cursor/mouse position if not provided.
	 * @param toolbar toolbar to show
	 * @param position type of toolbar to show
	 * @param userPosition where the user expects the toolbar to appear; defaults to `cursor`
	 * @param userEvent MouseEvent: if provided, userPosition is ignored
	 */
    async showToolbarAtPosition(
		toolbar: ToolbarSettings, 
		position: PositionType, 
		userPosition: 'cursor' | 'pointer' | 'toolbar' = 'cursor',
		userEvent: MouseEvent | undefined = undefined
	) {
        // if no cursor position (or editor not in focus), fall back to mouse position
        // TODO: fall back to Quick Tools necessary, for tablets?
        const showAt = userEvent ? this.ntb.utils.getEventPosition(userEvent) : this.ntb.utils.getPosition(userPosition);
        switch (position) {
            case PositionType.Menu: {
                if (!showAt) break;
                const activeFile = this.ntb.app.workspace.getActiveFile();
                await this.renderAsMenu(toolbar, activeFile).then(menu => {
                    menu.showAtPosition({x: showAt.left, y: showAt.top});
                });
                // TODO? is there a need to put the focus in the menu? test on tablet
                break;
            }
            case PositionType.QuickTools: {
                this.ntb.commands.openQuickTools(toolbar.uuid);
                break;
            }
            case PositionType.Floating:
            default: {
                if (!showAt) break;
                await this.renderFloatingToolbar(toolbar, showAt, PositionType.Floating);
                await this.focus(true);
                break;
            }
        }
    }

	/**
	 * Sets the keyboard's focus on the first visible item in the toolbar.
	 * @param isFloatingToolbar set to true if this is for the floating toolbar.
	 */
	async focus(isFloatingToolbar: boolean = false): Promise<void> {

		this.ntb.debug("focus");

		// display the text toolbar at the current cursor position, if it's not already rendered
		if (isFloatingToolbar && !this.hasFloatingToolbar()) {
			// FIXME? remove this check because of Reading/Preview mode?
			const editor = this.ntb.app.workspace.activeEditor?.editor;
			if (!editor) {
				this.ntb.debug('> editor not available - exiting');
				return;
			};
			const toolbar = this.ntb.settingsManager.getToolbarById(this.ntb.settings.textToolbar);
			const showAtPosition = this.ntb.utils.getPosition('cursor');
			await this.renderFloatingToolbar(toolbar, showAtPosition, PositionType.Text);
			// fix: focus in text toolbar command: toolbar disappears immediately
			this.ntb.listeners.doc.isKeyboardSelection = false;
		}

		// need to get the type of toolbar first
		const toolbarEl = this.ntb.el.getToolbarEl(undefined, isFloatingToolbar);
		const toolbarPosition = toolbarEl?.getAttribute('data-tbar-position');
		switch (toolbarPosition) {
			case PositionType.FabRight:
			case PositionType.FabLeft: {
				// trigger the menu
				const toolbarFabEl = toolbarEl?.querySelector('button.cg-note-toolbar-fab') as HTMLButtonElement;
				this.ntb.debug("> button: ", toolbarFabEl);
				if (toolbarEl) {
					const toolbar = this.ntb.settingsManager.getToolbarById(toolbarEl.id);
					// show the toolbar's menu if it has a default item set
					if (toolbar?.defaultItem) {
						// TODO: this is a copy of toolbarFabHandler() -- put in a function?
						const activeFile = this.ntb.app.workspace.getActiveFile();
						await this.renderAsMenu(toolbar, activeFile).then(menu => { 
							const fabPos = toolbarFabEl.getAttribute('data-tbar-position');
							// determine menu orientation based on button position
							const elemRect = toolbarFabEl.getBoundingClientRect();
							const menuPos = { 
								x: (fabPos === PositionType.FabLeft ? elemRect.x : elemRect.x + elemRect.width), 
								y: (elemRect.top - 4),
								overlap: true,
								left: (fabPos === PositionType.FabLeft ? false : true)
							};
							// store menu position for sub-menu positioning
							this.ntb.app.saveLocalStorage(LocalVar.MenuPos, JSON.stringify(menuPos));
							menu.showAtPosition(menuPos);
						});
					}
					else {
						toolbarFabEl.click();
					}
				}
				break;
			}
			case PositionType.Bottom:
			case PositionType.Floating:
			case PositionType.Props:
			case PositionType.Text:
			case PositionType.Top: {
				// get the list and set focus on the first visible item
				const itemsUl: HTMLElement | null = this.ntb.el.getToolbarListEl(isFloatingToolbar);
				if (itemsUl) {
					// this.ntb.debug("> toolbar: ", itemsUl);
					const items = Array.from(itemsUl.children);
					const visibleItems = items.filter(item => {
						const hasSpan = item.querySelector('span') !== null; // to filter out separators
						const isVisible = window.getComputedStyle(item).getPropertyValue('display') !== 'none';
						return hasSpan && isVisible;
					});
					const linkEl = visibleItems[0] ? visibleItems[0].querySelector('span') : null;
					// this.ntb.debug("> focussed item: ", linkEl);
					visibleItems[0]?.addClass(ToolbarStyle.ItemFocused);
					linkEl?.focus();
				}
				break;
			}
			case PositionType.Hidden:
			default:
				// do nothing
				break;
		}

	}

	/**
	 * Restores the Properties section to its previously saved visibility state.
	 */
	async restorePropsState(): Promise<void> {
		if (this.ntb.settings.keepPropsState) {
			// restore properties to the state they were before
			const propsState = this.ntb.app.loadLocalStorage(LocalVar.TogglePropsState) as ToggleUiStateType;
			if (propsState && ['toggle', 'show', 'hide', 'fold'].includes(propsState)) {
				// at app open the Properties element may not exist yet; wait for it before applying the state
				const propsEl = await waitFor(() => this.ntb.el.getPropsEl());
				if (!propsEl) {
					// this.ntb.debug("restorePropsState: Unable to find .metadata-container to restore Properties state");
					return;
				}
				this.ntb.commands.toggleUi('props', propsState, true);
			}
		}

	}

	/**
	 * Builds the key identifying one update pass for a leaf: the toolbar (id and
	 * updated stamp), the file, the view (leaf, file, and mode for Markdown views),
	 * and the theme. Two passes with the same key have nothing new to show.
	 * @param toolbar ToolbarSettings to get values from.
	 * @param activeFile TFile to update toolbar for.
	 * @param currentView ItemView to update toolbar within.
	 * @returns the leaf id and the update key for this pass.
	 */
	private getUpdateKey(toolbar: ToolbarSettings, activeFile: TFile | null, currentView: ItemView | null): { leafId: string | undefined; updateKey: string } {
		const viewKey = getViewId(currentView) ?? `${currentView?.leaf?.id ?? ''} ${currentView?.getViewType() ?? ''}`;
		const theme = activeDocument.body.getAttribute('data-ntb-csstheme') ?? '';
		const updateKey = [toolbar.uuid, toolbar.updated, activeFile?.path ?? '', viewKey, theme].join('|');
		return { leafId: currentView?.leaf?.id, updateKey };
	}

	/**
	 * Updates any toolbar elements that use properties, including labels and tooltips.
	 * If the item resolves to a URI that's empty, the item is hidden.
	 * @param toolbar ToolbarSettings to get values from.
	 * @param activeFile TFile to update toolbar for.
	 * @param view ItemView to update toolbar within; uses active view otherwise.
	 */
	async update(toolbar: ToolbarSettings, activeFile: TFile | null, view?: ItemView) {

		this.ntb.debug(`update: ${toolbar.name}`);

		void this.restorePropsState();

		const currentView = view ? view : this.ntb.app.workspace.getActiveViewOfType(ItemView);
		const toolbarEl = this.ntb.el.getToolbarEl(currentView ?? undefined);
		const currentPosition = this.ntb.settingsManager.getToolbarPosition(toolbar);

		// no need to run update for certain positions
		if ([PositionType.FabLeft, PositionType.FabRight, PositionType.Hidden, PositionType.Text, undefined].includes(currentPosition)) {
			return;
		}

		// if we have a toolbarEl, double-check toolbar's name and updated stamp are as provided
		const toolbarElName = toolbarEl?.getAttribute(TbarData.Name);
		const toolbarElUpdated = toolbarEl?.getAttribute(TbarData.Updated);
		// const toolbarElOverride = toolbarEl?.getAttribute(TbarData.OverrideTbar);
		if (toolbarEl === null || toolbar.name !== toolbarElName || toolbar.updated !== toolbarElUpdated) {
			return;
		}

		// a no-change update is one with the same toolbar, file, view, mode, and theme as the last update for this leaf
		const { leafId, updateKey } = this.getUpdateKey(toolbar, activeFile, currentView);
		const isNoChange = leafId ? this.lastUpdateKeys[leafId] === updateKey : false;

		// build the item lookup once, instead of scanning all toolbars for every item
		const itemById = new Map<string, ToolbarItemSettings>();
		for (const tbar of this.ntb.settings.toolbars) {
			for (const item of tbar.items) {
				if (!itemById.has(item.uuid)) itemById.set(item.uuid, item);
			}
		}

		// iterate over the item elements of this toolbarEl
		const toolbarItemEls = Array.from(toolbarEl.querySelectorAll('.callout-content > ul > li'));
		for (const itemEl of toolbarItemEls) {

			const itemSpanEl = itemEl.querySelector('span.external-link') as HTMLSpanElement;

			// skip separators and breaks
			if (!itemSpanEl) { continue }

			const itemSetting = itemById.get(itemSpanEl.id);
			if (itemSetting && itemSpanEl.id === itemSetting.uuid) {

				// skip a static item on a no-change update, since its values cannot have changed
				const hasVars = this.ntb.vars.hasVars(itemSetting.tooltip) ||
					this.ntb.vars.hasVars(itemSetting.label) ||
					this.ntb.vars.hasVars(itemSetting.link);
				if (isNoChange && !hasVars && itemSetting.linkAttr.type !== ItemType.Command) {
					continue;
				}

				// update tooltip + label
				let itemTooltip = itemSetting.tooltip;
				let itemLabel = itemSetting.label;
				const errorContext = { errorBehavior: ErrorBehavior.Ignore };
				if (this.ntb.vars.hasVars(itemSetting.tooltip)) {
					itemTooltip = await this.ntb.vars.replaceVars(itemSetting.tooltip, activeFile, errorContext);
					setTooltip(itemSpanEl, itemTooltip, { placement: "top" });
				}
				if (this.ntb.vars.hasVars(itemSetting.label)) {
					itemLabel = await this.ntb.vars.replaceVars(itemSetting.label, activeFile, errorContext);
					const itemElLabel = itemEl.querySelector('.cg-note-toolbar-item-label');
					if (itemLabel) {
						itemElLabel?.removeClass('hide');
						itemElLabel?.setText(itemLabel);
					}
					else {
						itemElLabel?.addClass('hide');
						itemElLabel?.setText('');
					}
				}

				// keep the item's accessible name in sync with its label + tooltip
				if (!(itemTooltip && !Platform.isPhone)) {
					const accessibleName = itemLabel || itemTooltip || getItemFallbackName(this.ntb, itemSetting);
					if (accessibleName) itemSpanEl.ariaLabel = accessibleName;
				}

				// disable/re-enable any command items based on availability
				if (itemSetting.linkAttr.type === ItemType.Command) {
					const isCommandAvailable = this.ntb.items.isCommandItemAvailable(itemSetting, currentView);
					if (isCommandAvailable) {
						itemEl.ariaDisabled = 'false';
						itemSpanEl.ariaDisabled = 'false';
						setTooltip(
							itemSpanEl, 
							itemTooltip ?? ''
						);
					}
					else {
						itemEl.ariaDisabled = 'true';
						itemSpanEl.ariaDisabled = 'true';
						setTooltip(
							itemSpanEl, 
							itemTooltip ? `${itemTooltip} (${t('toolbar.item-unavailable-tooltip')})` : t('toolbar.item-unavailable-tooltip')
						);
						continue;
					}
				}

				// if item's empty, is not visible, or its link resolves to nothing, do not show it
				const isItemEmpty = itemSpanEl.innerText === '' && itemSetting.icon === '';
				const isItemHidden = getComputedStyle(itemSpanEl).display === 'none';
				// TODO? at list put this error in the console?
				const isLinkEmpty = this.ntb.vars.hasVars(itemSetting.link) && (await this.ntb.vars.replaceVars(itemSetting.link, activeFile, errorContext) === '');
				if (isItemEmpty || isLinkEmpty || isItemHidden) {
					itemEl.addClass('hide');
					continue;
				}
				else {
					itemEl.removeClass('hide');
				}

				// update li active-file property, to allow tab-like styling
				await this.updateActiveFileTab(itemEl, itemSetting, activeFile);

			}

		}

		// record this pass, so the next identical pass can skip static items
		if (leafId) this.lastUpdateKeys[leafId] = updateKey;

		// re-align bottom toolbar in case width changed 
		if (currentPosition === PositionType.Bottom) {
			this.renderBottomToolbarStyles(toolbar, toolbarEl);
		}

		this.updatePhoneNavigation(currentPosition);

	}

	/**
	 * Updates the toolbar for the active file.
	 */
	async updateActive(): Promise<void> {
		const activeFile = this.ntb.app.workspace.getActiveFile();
		if (activeFile) {
			const frontmatter = this.ntb.app.metadataCache.getFileCache(activeFile)?.frontmatter;
			const [toolbar] = this.ntb.rules.getMappedToolbar(frontmatter, activeFile);
			if (toolbar) await this.update(toolbar, activeFile);
		}
	}

	/**
	 * Updates the item element's `data-active-file` property, to allow tab-like styling.
	 */
	async updateActiveFileTab(itemLiEl: Element, item: ToolbarItemSettings, activeFile: TFile | null): Promise<void> {
		if (!activeFile) return;
		const errorContext = { errorBehavior: ErrorBehavior.Ignore };
		if (item.linkAttr.type === ItemType.File) {
			itemLiEl.toggleAttribute('data-active-file', activeFile.path === item.link);
		}
		else if (item.linkAttr.type === ItemType.Uri) {
			const resolvedLink = await this.ntb.vars.replaceVars(item.link, activeFile, errorContext);
			const resolvedFile = this.ntb.app.metadataCache.getFirstLinkpathDest(resolvedLink, activeFile.path);
			itemLiEl.toggleAttribute('data-active-file', resolvedFile?.path === activeFile.path);
		}
	}

	/**
	 * Updates an `active-item` property with the given element ID.
	 * Used by the Note Toolbar API to expose the last activated item.
	 * @param activeItemId UUID of the item that was clicked/tapped; provide nothing to unset.
	 */
	updateActiveItem(activeItemId?: string): void {
		this.ntb.app.saveLocalStorage(LocalVar.ActiveItem, activeItemId ?? '');
	}

	/** 
	 * Repositions Obsidian's navbar if necessary, and hides navbars/actions if configured.
	 * @param toolbarPosition position of current toolbar.
	 */ 
	updatePhoneNavigation(toolbarPosition: PositionType | undefined): void {

		if (!Platform.isPhone || !toolbarPosition) return;

		// apply the configured navbar visibility (top bar + bottom actions)
		this.updatePhoneNavbarVisibility();

		//
		// bottom navigation bar: make room for the FAB
		//

		const navbarEl = activeDocument.querySelector('.mobile-navbar') as HTMLElement;
		if (!navbarEl) return;

		// navbarEl.style.marginBottom = ''; // reset spacing
		navbarEl.setCssProps({ marginBottom: '' }); // reset spacing

		// move Navbar left/right to make room for the FAB
		navbarEl.toggleClass('note-toolbar-navbar-right', toolbarPosition === PositionType.FabLeft);
		navbarEl.toggleClass('note-toolbar-navbar-left', toolbarPosition === PositionType.FabRight);

	}

	/**
	 * Hides or shows the navigation bar based on settings. 
	 * The top bar is always shown on the plugin views (Help, Gallery, What's New).
	 */
	updatePhoneNavbarVisibility(): void {

		if (!Platform.isPhone) return;

		// navbar overrides don't apply under the native interface
		if (this.ntb.utils.hasNativeChrome()) {
			activeDocument.body.toggleClass('ntb-remove-view-header', false);
			activeDocument.body.toggleClass('ntb-remove-nav', false);
			return;
		}

		//
		// top navigation bar (view header)
		//

		const activeView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		const isPluginView = activeView !== null && [
			VIEW_TYPE_GALLERY, VIEW_TYPE_HELP, VIEW_TYPE_WHATS_NEW
		].includes(activeView.getViewType());
		const hideViewHeader = this.ntb.settings.obsidianUiVisibility?.['view-header'] === false && !isPluginView;
		activeDocument.body.toggleClass('ntb-remove-view-header', hideViewHeader);

		//
		// bottom navigation bar
		//

		const navbarEl = activeDocument.querySelector('.mobile-navbar') as HTMLElement;
		if (!navbarEl) return;

		// hide actions on the navbar
		if (this.ntb.settings.obsidianUiVisibility) {
			const uiElements = new Map(
				OBSIDIAN_UI_ELEMENTS.map(el => [el.key, el])
			);
			const uiElementsVisibility = new Map(
				Object.entries(this.ntb.settings.obsidianUiVisibility)
					.filter(([key]) => key.startsWith('mobile.navbar.'))
			);

			// check if all navbar items are hidden
			const allNavbarKeys = Array.from(
				uiElements.keys()).filter(key => key.startsWith('mobile.navbar.')
			);
			const allHidden = allNavbarKeys.every(key => 
				uiElementsVisibility.get(key) === false
			);
			activeDocument.body.toggleClass('ntb-remove-nav', allHidden);

			// hide items individually if not all are hidden
			if (!allHidden) {
				uiElementsVisibility.forEach((visible, key) => {
					const elDefinition = uiElements.get(key);
					if (!elDefinition) return;
					const elToHide = navbarEl.querySelector(elDefinition.selector) as HTMLElement;
					if (elToHide) elToHide.toggleClass('ntb-hidden', !visible);
				});
			}
		}

	}

	/**
	 * Checks if the provided file and frontmatter meets the criteria to render a toolbar,
	 * or if we need to remove the toolbar if it shouldn't be there.
	 * @param file TFile (note) to check if we need to create a toolbar.
	 * @param frontmatter FrontMatterCache to check if there's a prop for the toolbar.
	 * @param view view to render toolbar in; defaults to active view if not provided.
	 */
	async checkAndRender(file: TFile, frontmatter: FrontMatterCache | undefined, view?: ItemView): Promise<void> {

		this.ntb.debug('checkAndRender: file:', file.name, 'view:', getViewId(view));

		const viewId = getViewId(view);
		if (viewId) {	
			if (this.isRendering[viewId]) {
				this.ntb.debug('checkAndRender: SKIPPED: ALREADY RENDERING', viewId);
				return;
			};
			this.isRendering[viewId] = true;
		}
		else return;

		try {
			// get matching toolbar for this note, if there is one		
			const [matchingToolbar] = this.ntb.rules.getMappedToolbar(frontmatter, file);
			
			// remove existing toolbar if needed
			const toolbarRemoved: boolean = this.removeIfNeeded(matchingToolbar, view);

			this.ntb.debug('checkAndRender:', matchingToolbar?.name);

			if (matchingToolbar) {
				// render the toolbar if we have one, and we don't have an existing toolbar to keep
				if (toolbarRemoved) {
					this.updateActiveViewIds();
					await this.render(matchingToolbar, file, view);	
				}
				else {
					await this.update(matchingToolbar, file, view);
				}
			}
		}
		finally {
			this.isRendering[viewId] = false;
		}

	}

	/**
	 * Positions floating toolbars (e.g., text toolbar), ensuring it doesn't go over the edge of the window.
	 * @param toolbarEl toolbar element to position.
	 * @param position coords to position toolbar at.
	 */
	positionFloating(
		toolbarEl: HTMLDivElement | null, 
		position: Rect
	): void {
		if (!toolbarEl) return;

		//
		// vertically: orient relative to position, and prevent overflow
		//

		// offset default + override
		const cssOffset = getComputedStyle(toolbarEl).getPropertyValue('--cg-nt-tbar-text-offset-y').trim();
		const offset = parseFloat(cssOffset) || 8;

		// orientation default + override
		// on Android and iOS, default below because the system toolbar is above the selection
		const defaultOrientation = (Platform.isAndroidApp || Platform.isIosApp) ? 'below' : 'above';
		const cssOrientation = getComputedStyle(toolbarEl).getPropertyValue('--cg-nt-tbar-text-orientation').trim().toLowerCase();
		let orientation: 'above' | 'below' = defaultOrientation;
		if (cssOrientation === 'above' || cssOrientation === 'below') {
			orientation = cssOrientation;
		}

		// clear the native touch selection menu and the selection handles
		const isTouchWithNativeMenu = (Platform.isDesktopApp || Platform.isIosApp) && this.ntb.listeners.doc.lastPointerType === 'touch';
		const touchOffsetAbove = parseFloat(getComputedStyle(toolbarEl).getPropertyValue('--cg-nt-tbar-text-touch-offset-above'));
		const touchOffsetBelow = parseFloat(getComputedStyle(toolbarEl).getPropertyValue('--cg-nt-tbar-text-touch-offset-below'));
		const offsetAbove = isTouchWithNativeMenu ? offset + (Number.isNaN(touchOffsetAbove) ? 56 : touchOffsetAbove) : offset;
		const offsetBelow = isTouchWithNativeMenu ? offset + (Number.isNaN(touchOffsetBelow) ? 24 : touchOffsetBelow) : offset;

		let top: number;
		if (orientation === 'below') {
			top = position.bottom + offsetBelow;
			if (top + toolbarEl.offsetHeight > activeWindow.innerHeight - offset) {
				top = position.top - toolbarEl.offsetHeight - offsetAbove;
				// if still overflows above, clamp to top
				if (top < offset) top = offset;
			}
		}
		else {
			top = position.top - toolbarEl.offsetHeight - offsetAbove;
			if (top < offset) {
				top = position.bottom + offsetBelow;
				// if still overflows below, clamp to bottom
				if (top + toolbarEl.offsetHeight > activeWindow.innerHeight - offset) {
					top = activeWindow.innerHeight - toolbarEl.offsetHeight - offset;
				}
			}
		}

		//
		// horizontally: use center of provided position (handles text selections)
		//

		const centerX = (position.left + position.right) / 2;
		let left = centerX - (toolbarEl.offsetWidth / 2);

		// ...and prevent horizontal overflow
		const minLeft = 8;
		const maxLeft = activeWindow.innerWidth - toolbarEl.offsetWidth - 8;
		left = Math.max(minLeft, Math.min(left, maxLeft));

		toolbarEl.style.left = `${left}px`;
		toolbarEl.style.top = `${top}px`;
	}

	/**
	 * Removes the floating toolbar if it's present.
	 */
	removeFloatingToolbar() {
		this.floatingToolbarEl?.remove();
		this.floatingToolbarEl = null;
	}

	/**
	 * Renders a floating toolbar at the middle of the given start and end positions in the editor. 
	 * @param toolbar
	 * @param position start position
	 * @param positionType indicate if it's a floating or text toolbar
	 * @returns nothing
	 */
	async renderFloatingToolbar(
		toolbar: ToolbarSettings | undefined, 
		position: Rect | undefined,
		positionType: PositionType.Floating | PositionType.Text | PositionType.Hidden
	): Promise<void> {

		if (!toolbar) {
			this.ntb.debug('⚠️ error: no floating toolbar provided');
			new Notice(t('setting.error-invalid-floating-toolbar')).containerEl.addClass('mod-warning');
			return;
		};
		
		if (!position) return;

		const activeFile = this.ntb.app.workspace.getActiveFile();
		const activeView = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);

		// remove the existing toolbar because we're likely in a new position
		if (this.floatingToolbarEl) {
			// this.ntb.debug('♻️ rendering floating toolbar (removing old toolbar)');
			this.removeFloatingToolbar();
		}

		if (!activeView) return;

		/*
		 * render new toolbar
		 */

		if (!this.ntb.utils.hasVisibleItems(toolbar)) {
			this.ntb.debug("renderFloatingToolbar: toolbar has no visible items → rendering as hidden");
			positionType = PositionType.Hidden;
		}

		const toolbarContainerEl = createDiv();
		toolbarContainerEl.id = toolbar.uuid;
		toolbarContainerEl.addClasses([
			'cg-note-toolbar-container', 'cm-embed-block', 'cm-callout', 'cg-note-toolbar-bar-container'
		]);
		toolbarContainerEl.setAttrs({
			[TbarData.Name]: toolbar.name,
			[TbarData.Position]: positionType,
			[TbarData.Updated]: toolbar.updated
		});
		
		const renderedToolbarEl = await this.renderAsCallout(toolbar, positionType, activeFile, activeView);
		toolbarContainerEl.appendChild(renderedToolbarEl);
		// fix: if separate settings window is open, the text toolbar position is offset (#617)
		activeView.containerEl.ownerDocument.body.appendChild(toolbarContainerEl);

		this.positionFloating(toolbarContainerEl, position);

		this.ntb.registerDomEvent(toolbarContainerEl, 'contextmenu', (e) => this.ntb.toolbars.onContextMenu(e));
		this.ntb.registerDomEvent(toolbarContainerEl, 'keydown', (e) => this.ntb.toolbars.onKeyDown(e, true));

		this.floatingToolbarEl = toolbarContainerEl;

		// plugin.debug('drew toolbar');

		// TODO: need this for placing within modals?
		// const modalEl = activeDocument.querySelector('.modal-container .note-toolbar-ui') as HTMLElement;
		// position relative to modal container if in a modal
		// if (modalEl) modalEl.insertAdjacentElement('afterbegin', embedBlock)
		// else ...

	}

	/**
	 * Updates the list of currently active views.
	 */
	updateActiveViewIds() {
		const currentView: MarkdownView | null = this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
		const currentViewId = getViewId(currentView);

		// if not in the list, add it
		if (currentViewId && !(currentViewId in this.activeViewIds)) this.activeViewIds.push(currentViewId);

		// update list of open views and remove any views that are not currently open
		const openViewIds: string[] = [];
		this.ntb.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) {
				// this.ntb.debug('🚚', leaf);
				const openViewId = getViewId(leaf.view);
				if (openViewId) openViewIds.push(openViewId);
			}
		});
		this.activeViewIds = this.activeViewIds.filter(item => openViewIds.includes(item));
		// this.ntb.debug('🚗', this.activeViewIds);
	}

	/*************************************************************************
	 * TOOLBAR REMOVAL
	 *************************************************************************/

	/** Removes duplicate toolbar elements, keeping the last of each. */
	removeDuplicates() {
		if (!Platform.isPhone) return;
		const seen = new Set<string>();
		[...this.ntb.el.getAllToolbarEl()].reverse().forEach(el => {
			if (seen.has(el.id)) el.remove();
			else seen.add(el.id);
		});
	}

	/**
	 * Remove the toolbar on the active file.
	 */
	removeActive() {
		const toolbarEl = this.ntb.el.getToolbarEl();
		toolbarEl?.remove();
	}

	/**
	 * Removes toolbar in the current view only if needed: there is no valid toolbar to check against; 
	 * the toolbar names don't match; it's out of date with the settings; or it's not in the correct DOM position. 
	 * @param correctToolbar ToolbarSettings for the toolbar that should be used.
	 * @param view view to check toolbar in; if not provided, uses the active view.
	 * @returns true if the toolbar was removed (or doesn't exist), false otherwise.
	 */
	removeIfNeeded(correctToolbar: ToolbarSettings | undefined, view?: ItemView): boolean {

		// this.ntb.debug('removeIfNeeded');

		let toolbarRemoved: boolean = false;

		// fix: (#650) Reading view reuses its header and detaches it while a long note loads;
		// a toolbar left inside it is invisible to getAllToolbarEl() and reappears next to the new one
		const mdView = view ?? this.ntb.app.workspace.getActiveViewOfType(MarkdownView);
		const headerEl = mdView instanceof MarkdownView ? mdView.previewMode.renderer?.header?.el : undefined;
		if (headerEl && !headerEl.isConnected) {
			headerEl.querySelectorAll('.cg-note-toolbar-container').forEach((el) => el.remove());
		}

		// get toolbar elements in current view, or active view if not provided
		const existingToolbarEls = this.ntb.el.getAllToolbarEl(view);

		// this.ntb.debug("> removeIfNeeded: correct:", correctToolbar?.name);
		if (existingToolbarEls?.length > 0) {
			// remove everything on phones
			if (Platform.isPhone) {
				existingToolbarEls.forEach((toolbarEl) => toolbarEl.remove());
				toolbarRemoved = true;
			}
			// otherwise, loop over elements and remove any that are not the correct one, ensuring there's only one (or none)
			else {
				existingToolbarEls.forEach((toolbarEl) => {
					if (toolbarRemoved) toolbarEl.remove() // remove any other toolbar elements
					else {
						toolbarRemoved = this.checkRemoveToolbarEl(correctToolbar, toolbarEl, view);
						if (toolbarRemoved) toolbarEl.remove();
					}
				});
			}
		}
		else {
			// this.ntb.debug("> removeIfNeeded: no existing toolbar");
			toolbarRemoved = true;
		}

		return toolbarRemoved;
	}

	private checkRemoveToolbarEl(correctToolbar: ToolbarSettings | undefined, existingToolbarEl: HTMLElement, view?: ItemView): boolean {

		let removeToolbar = false;
		const toolbarView: ItemView | MarkdownView | null = view ? view : this.ntb.app.workspace.getActiveViewOfType(MarkdownView);

		// this.ntb.debug('checkRemoveToolbarEl: existing toolbar');
		// const existingToolbarOverride = existingToolbarEl.getAttribute(TbarData.OverrideTbar);
		const existingToolbarName = existingToolbarEl?.getAttribute(TbarData.Name);
		const existingToolbarUpdated = existingToolbarEl.getAttribute(TbarData.Updated);
		const existingToolbarHasSibling = existingToolbarEl.nextElementSibling;
		const existingToolbarViewMode = existingToolbarEl.getAttribute(TbarData.ViewMode);

		// if we don't have a toolbar to check against
		if (!correctToolbar) {
			this.ntb.debug("⛔️ toolbar not needed, removing existing toolbar: " + existingToolbarName);
			removeToolbar = true;
		}
		// we need a toolbar BUT the name of the existing toolbar doesn't match
		else if (correctToolbar.name !== existingToolbarName) {
			this.ntb.debug('⛔️ removing existing toolbar (name does not match) correct:"', correctToolbar.name, '" existing: "', existingToolbarName, '"');
			removeToolbar = true;
		}
		// we need a toolbar BUT it needs to be updated
		else if (correctToolbar.updated !== existingToolbarUpdated) {
			this.ntb.debug("⛔️ existing toolbar out of date, removing existing toolbar");
			removeToolbar = true;
		}
		// existingToolbarEl is not in the correct position, in preview mode
		else if (existingToolbarHasSibling?.hasClass('inline-title')) {
			this.ntb.debug("⛔️ toolbar not in correct position (sibling is `inline-title`), removing existing toolbar");
			removeToolbar = true;
		}
		// ensure the toolbar is for the correct view mode
		else if (toolbarView instanceof MarkdownView && toolbarView?.getMode() !== existingToolbarViewMode) {
			this.ntb.debug("⛔️ toolbar not for correct view mode");
			removeToolbar = true;
		}

		return removeToolbar;

	}

}