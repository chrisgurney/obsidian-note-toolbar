import NoteToolbarPlugin from "main";
import { ItemView, Menu, MenuItem, Platform } from "obsidian";
import { ItemType, PositionType, t } from "Settings/NoteToolbarSettings";
import ItemModal from "Settings/UI/Modals/ItemModal";
import RulesModal from "Settings/UI/Modals/RulesModal";
import ShareModal from "Settings/UI/Modals/ShareModal";
import StyleModal from "Settings/UI/Modals/StyleModal";
import ToolbarSettingsModal from "Settings/UI/Modals/ToolbarSettingsModal";
import { isInstanceOf, isSamePropertyName } from "Utils/Utils";
import { TbarData } from "./ToolbarRenderer";


export default class ContextMenu {

    constructor(
        private ntb: NoteToolbarPlugin
    ) {}

    async render(event: MouseEvent) {

		event.preventDefault();

		// figure out what toolbar we're in
		const toolbarEl = (event.target as Element).closest('.cg-note-toolbar-container') as HTMLElement;
		const toolbarSettings = toolbarEl?.id ? this.ntb.settingsManager.getToolbarById(toolbarEl.id) : undefined;
		const isFloatingToolbar = 
			toolbarEl.getAttribute(TbarData.Position) === PositionType.Floating || 
			toolbarEl.getAttribute(TbarData.Position) === PositionType.Text;

		// figure out what item was clicked on (if any)
		let toolbarItemEl: Element | null;
		if (isInstanceOf(event.targetNode, HTMLLIElement)) {
			toolbarItemEl = (event.target as Element).querySelector('.cg-note-toolbar-item');
		}
		else {
			toolbarItemEl = (event.target as Element).closest('.cg-note-toolbar-item');
		}
		const toolbarItem = toolbarItemEl?.id ? this.ntb.settingsManager.getToolbarItemById(toolbarItemEl.id) : undefined;

		const contextMenu = new Menu();

		const currentView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		const isSourceView = currentView?.editMode?.sourceMode;
		const currentPosition = toolbarSettings ? this.ntb.settingsManager.getToolbarPosition(toolbarSettings) : undefined;

		if (toolbarSettings !== undefined) {

			if (Platform.isPhone) {
				contextMenu.addItem((item: MenuItem) => {
					item
						.setTitle(t('plugin.note-toolbar'))
						.setIsLabel(true)
				});
			}

			//
			// show/hide properties + bases toolbars
			//

			let addSeparator = false;
			if (this.ntb.utils.hasView('markdown') && !isSourceView) {
				const propsEl = this.ntb.el.getPropsEl();
				if (propsEl) {
					const propsDisplayStyle = getComputedStyle(propsEl).getPropertyValue('display');
					const uiHidden = propsDisplayStyle === 'none';
					contextMenu.addItem((item: MenuItem) => {
						item.setTitle(uiHidden ? t('toolbar.menu-show-properties') : t('toolbar.menu-hide-properties'))
							.setIcon(uiHidden ? 'captions' : 'captions-off')
							.onClick(() => this.ntb.commands.toggleUi('props', uiHidden ? 'show' : 'hide'));
					});
					addSeparator = true;
				}
			}
			else if (this.ntb.utils.hasView('bases')) {
				const baseToolbarEl = activeDocument.querySelector('.bases-header');
				if (baseToolbarEl) {
					const baseToolbarDisplayStyle = getComputedStyle(baseToolbarEl).getPropertyValue('display');
					const uiHidden = baseToolbarDisplayStyle === 'none';
					contextMenu.addItem((item: MenuItem) => {
						item.setTitle(uiHidden ? t('toolbar.menu-show-base-toolbar') : t('toolbar.menu-hide-base-toolbar'))
							.setIcon(uiHidden ? 'panel-top-open' : 'panel-top-close')
							.onClick(() => this.ntb.commands.toggleUi('baseToolbar', uiHidden ? 'show' : 'hide'));
					});
					addSeparator = true;
				}
			}

			if (addSeparator) {
				contextMenu.addSeparator();
			}

		}

		//
		// add item
		//

		contextMenu.addItem((item: MenuItem) => {
			item
				.setIcon('plus')
				.setTitle(t('toolbar.menu-add-item'))
				.onClick(() => {
					const toolbarItemIndex = this.ntb.utils.calcToolbarItemIndex(event);
					if (toolbarSettings) this.ntb.settingsUtils.openItemSuggestModal(toolbarSettings, 'New', undefined, toolbarItemIndex);
				});
		});

		//
		// edit item
		//

		if (toolbarItem) {
			const activeFile = this.ntb.app.workspace.getActiveFile();
			let itemText = await this.ntb.items.getItemText(toolbarItem, activeFile, true);
			if (toolbarItem.linkAttr.type === ItemType.Separator) itemText = t('setting.item.option-separator');
			if (toolbarItem.linkAttr.type === ItemType.Spreader) itemText = t('setting.item.option-spreader');
			contextMenu.addItem((item: MenuItem) => {
				item
					.setIcon('lucide-pen-box')
					.setTitle(itemText 
						? t('toolbar.menu-edit-item', { text: itemText, interpolation: { escapeValue: false } }) 
						: t('toolbar.menu-edit-item_none'))
					.onClick(() => {
						if (toolbarSettings) {
							const itemModal = new ItemModal(this.ntb, toolbarSettings, toolbarItem);
							itemModal.open();
						}
					});
			});

			if (toolbarItem.linkAttr.type === ItemType.Menu) {
				const menuToolbar = this.ntb.settingsManager.getToolbar(toolbarItem.link);
				if (menuToolbar) {
					contextMenu.addItem((item: MenuItem) => {
						item
							.setIcon('square-menu')
							.setTitle(t('toolbar.menu-edit-menu', { toolbar: menuToolbar.name, interpolation: { escapeValue: false } }))
							.onClick(() => {
								const modal = new ToolbarSettingsModal(this.ntb.app, this.ntb, null, menuToolbar);
								modal.setTitle(t('setting.title-edit-toolbar', { toolbar: menuToolbar.name, interpolation: { escapeValue: false } }));
								modal.open();
							});
					});					
				}
			}
		}

		contextMenu.addSeparator();

		//
		// edit toolbar
		//

		if (toolbarSettings !== undefined) {
			contextMenu.addItem((item: MenuItem) => {
				item
					.setTitle(t('toolbar.menu-edit-toolbar', { toolbar: toolbarSettings?.name, interpolation: { escapeValue: false } }))
					.setIcon('rectangle-ellipsis')
					.onClick(() => {
						const modal = new ToolbarSettingsModal(this.ntb.app, this.ntb, null, toolbarSettings);
						modal.setTitle(t('setting.title-edit-toolbar', { toolbar: toolbarSettings?.name, interpolation: { escapeValue: false } }));
						modal.open();
					});
			  });
		}

		//
		// position
		//

		if (!isFloatingToolbar) {

			if (Platform.isTablet) contextMenu.addSeparator();

			// workaround: sub-menus only work on non-tablet devices
			let positionMenu = contextMenu;
			if (!Platform.isTablet) {
				contextMenu.addItem((item: MenuItem) => {
					item.setTitle(t('toolbar.menu-position'));
					item.setIcon('move');
					positionMenu = item.setSubmenu();
				});
			}

			if (currentView?.getViewType() === 'empty') {
				const EMPTY_VIEW_POSITIONS = this.ntb.settings.showLaunchpad
					? { types: [PositionType.Props, PositionType.Top], title: t('setting.position.option-centered'), icon: 'layout-grid' }
					: { types: [PositionType.Top], title: t('setting.position.option-top'), icon: 'arrow-up-to-line' };

				if (currentPosition && !EMPTY_VIEW_POSITIONS.types.includes(currentPosition)) {
					positionMenu.addItem((item: MenuItem) => {
						item.setTitle(EMPTY_VIEW_POSITIONS.title)
							.setIcon(EMPTY_VIEW_POSITIONS.icon)
							.onClick(async () => {
								await this.ntb.settingsManager.updatePosition(toolbarSettings, EMPTY_VIEW_POSITIONS.types[0]);
								contextMenu.hide();
							});
					});
				}
			}
			else if (currentView?.getViewType() === 'webviewer' && this.ntb.settings.webviewerToolbar) {
				const WEB_VIEWER_POSITIONS = [
					{ types: [PositionType.TabBar], title: t('setting.position.option-addressbar'), icon: 'panel-top-close' },
					{ types: [PositionType.Props], title: t('setting.position.option-below-addressbar'), icon: 'panel-top-open' },
					{ types: [PositionType.Bottom], title: t('setting.position.option-bottom'), icon: 'arrow-down-to-line' }
				].filter(option => !(Platform.isPhone && this.ntb.utils.hasNativeChrome() && option.types.includes(PositionType.TabBar)));
				if (currentPosition) {
					WEB_VIEWER_POSITIONS
						.filter(option => !option.types.includes(currentPosition))
						.forEach(option => {
							positionMenu.addItem((item: MenuItem) => {
								item.setTitle(option.title)
									.setIcon(option.icon)
									.onClick(async () => {
										await this.ntb.settingsManager.updatePosition(toolbarSettings, option.types[0]);
										contextMenu.hide();
									});
							});
						});
				}
			}
			else {
				const DEFAULT_POSITIONS = this.getDefaultPositions();

				DEFAULT_POSITIONS.forEach(({ type, title, icon }) => {
					if (currentPosition !== type) {
						positionMenu.addItem((item: MenuItem) => {
							item.setTitle(title)
								.setIcon(icon)
								.onClick(async () => {
									await this.ntb.settingsManager.updatePosition(toolbarSettings, type);
									contextMenu.hide();
								});
						});
					}
				});
			}

			const fabPositions = [
				{ type: PositionType.FabLeft, title: t('setting.position.option-fabl'), icon: 'circle-chevron-left' },
				{ type: PositionType.FabRight, title: t('setting.position.option-fabr'), icon: 'circle-chevron-right' }
			];

			fabPositions.forEach(({ type, title, icon }) => {
				if (currentPosition !== type) {
					positionMenu.addItem((item: MenuItem) => {
						item.setTitle(title)
							.setIcon(icon)
							.onClick(async () => {
								await this.ntb.settingsManager.updatePosition(toolbarSettings, type);
								contextMenu.hide();
							});
					});
				}
			});

			if (Platform.isTablet) contextMenu.addSeparator();

		}

		//
		// style toolbar
		//

		// no need to show it for the tab bar position, as it can't be styled there
		if (currentPosition !== PositionType.TabBar) {
			contextMenu.addItem((item: MenuItem) => {
				item
					.setIcon('palette')
					.setTitle(t('toolbar.menu-style'))
					.onClick(() => {
						if (toolbarSettings) {
							const styleModal = new StyleModal(this.ntb, toolbarSettings, isFloatingToolbar);
							styleModal.open();
						}
					});
			});
		}
		
		if (toolbarSettings !== undefined) {
			
			contextMenu.addSeparator();

			//
			// swap toolbar
			//

			// (if filetype is markdown, and prop != 'tags' so we don't accidentally remove them)
			if (!isFloatingToolbar && currentView?.getViewType() === 'markdown' && !isSamePropertyName(this.ntb.settings.toolbarProp, 'tags')) {
				contextMenu.addItem((item: MenuItem) => {
					item
						.setIcon('repeat')
						.setTitle(t('toolbar.menu-swap-toolbar'))
						.onClick(() => this.ntb.commands.useToolbar());
				});
			}

			//
			// copy as callout / share
			//

			contextMenu.addItem((item: MenuItem) => {
				item
					.setIcon('share')
					.setTitle(t('export.menu-copy-share'))
					.onClick(async () => {
						if (toolbarSettings) {
							const shareUri = await this.ntb.protocolManager.getShareUri(toolbarSettings);
							const shareModal = new ShareModal(this.ntb, shareUri, toolbarSettings);
							shareModal.open();
						}
					});
			});

			contextMenu.addSeparator();

		}

		if (!isFloatingToolbar
			&& currentView?.getViewType() !== 'webviewer' 
			&& currentView?.getViewType() !== 'empty'
		) {
			contextMenu.addItem((item: MenuItem) => {
				item
					.setTitle(t('toolbar.menu-rules'))
					.setIcon('list-filter')
					.onClick(() => {
						const rulesModal = new RulesModal(this.ntb);
						rulesModal.open();
					});
				});
		}

		contextMenu.addItem((item: MenuItem) => {
			item
				.setTitle(t('toolbar.menu-toolbar-settings'))
				.setIcon('gear')
				.onClick(() => {
					// open after the menu hides, so the sheet does not jump
					contextMenu.onHide(() => this.ntb.commands.openSettings());
					contextMenu.hide();
				});
			});

		navigator.vibrate(50);
		contextMenu.showAtPosition(event);

    }

	/**
	 * Gets the default possible positions for the toolbar.
	 * @returns array of default positions.
	 */
	getDefaultPositions(): { type: PositionType, title: string, icon: string }[] {
		const currentView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		const isSourceView = currentView?.editMode?.sourceMode;

		const defaultPositions = [];
		if (Platform.isPhone) {
			defaultPositions.push({ type: PositionType.Top, title: t('setting.position.option-top'), icon: 'arrow-up-to-line' });
			// should not be able to set position to tab bar, if view header is hidden
			const isViewHeaderHidden = this.ntb.settings.obsidianUiVisibility['view-header'] === false;
			const hasNativeChrome = this.ntb.utils.hasNativeChrome();
			if (!isViewHeaderHidden && !hasNativeChrome) {
				defaultPositions.push({ type: PositionType.TabBar, title: t('setting.position.option-tabbar'), icon: 'panel-top' });
			}
		}
		else {
			defaultPositions.push({ type: PositionType.TabBar, title: t('setting.position.option-tabbar'), icon: 'panel-top' });
			defaultPositions.push({ type: PositionType.Top, title: t('setting.position.option-top'), icon: 'arrow-up-to-line' });
		}
		if (this.ntb.utils.hasView('markdown')) {
			defaultPositions.push({ type: PositionType.Props, title: isSourceView ? t('setting.position.option-below-title') : t('setting.position.option-props'), icon: 'arrow-down-narrow-wide' });
		}
		defaultPositions.push({ type: PositionType.Bottom, title: t('setting.position.option-bottom'), icon: 'arrow-down-to-line' });
		return defaultPositions;
	}	

}