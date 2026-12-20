import NoteToolbarPlugin from 'main';
import { App, ButtonComponent, ItemView, Modal, Notice, Platform, Setting, SettingGroup, ToggleComponent, debounce, setIcon, setTooltip } from 'obsidian';
import { COMMAND_PREFIX_TBAR, POSITION_OPTIONS, PositionType, RibbonItem, SETTINGS_DISCLAIMERS, TOOLBAR_SHOW_POSITION_OPTIONS, ToolbarSettings, t } from 'Settings/NoteToolbarSettings';
import { confirmWithModal } from 'Settings/UI/Modals/ConfirmModal';
import NoteToolbarSettingTab from 'Settings/UI/NoteToolbarSettingTab';
import ItemListUi from '../Components/ItemListUi';
import ToolbarItemUi from '../Components/ToolbarItemUi';
import ToolbarStyleUi from '../Components/ToolbarStyleUi';
import CategorySuggester from '../Suggesters/CategorySuggester';
import ItemSuggester from '../Suggesters/ItemSuggester';
import { fixToggleTab, getDisclaimersFr, iconTextFr, learnMoreFr, removeFieldError } from "../Utils/SettingsUIUtils";
import { getToolbarCategories, isInstanceOf, normalizeToolbarCategory } from 'Utils/Utils';
import IconSuggestModal from './IconSuggestModal';

export const enum SettingsAttr {
	Active = 'data-active',
	ItemUuid = 'data-item-uuid',
	PreviewType = 'data-item-type',
}

export default class ToolbarSettingsModal extends Modal {

	public itemUi: ToolbarItemUi;
	public itemListUi: ItemListUi;

	private scrollListener: ((event: Event) => void) | null = null;

	private hasDesktopFabPosition: boolean = false;
	private hasMobileFabPosition: boolean = false;
	private identityNameEl: HTMLElement | null = null;
	private identitySummaryEl: HTMLElement | null = null;

	/**
	 * Displays a new edit toolbar modal, for the given toolbar.
	 * @param app reference to the app
	 * @param ntb reference to the plugin
	 * @param parent NoteToolbarSettingTab if coming from settings UI; null if coming from editor 
	 * @param toolbar ToolbarSettings to edit
	 * @param isFromCommand if using command to create toolbar, set `true` to prompt user to set note property; default is `false`
	 * @param isNew if the toolbar was just created, set `true` to start with the identity fields expanded; default is `false`
	 */
	constructor(
		app: App, 
		private ntb: NoteToolbarPlugin, 
		private parent: NoteToolbarSettingTab | null = null, 
		private toolbar: ToolbarSettings,
		private isFromCommand = false,
		private isNew = false
	) {
		super(app);
		this.itemUi = new ToolbarItemUi(this.ntb, this, toolbar);
		this.itemListUi = new ItemListUi(this.ntb, this, this.toolbar);
	}

	/**
	 * Displays the toolbar item's settings within the modal window.
	 */
	onOpen() {
		this.ntb.adapters.updateAdapters();
		this.display();
	}

	/**
	 * Removes modal window and refreshes the parent settings window.
	 */
	onClose() {
		const { contentEl } = this;
		contentEl.empty();
		// refresh the parent window, so we see the new toolbar
		this.parent?.render();

		/* TODO: possibly remove promptForDefault, now that CTAs are in the onboarding message */
		// void this.promptForDefault().then((setAsDefault) => {
		if (this.isFromCommand) this.promptForProp();
		// });
	}

	/* TODO: possibly remove promptForDefault, now that CTAs are in the onboarding message */
	// async promptForDefault(): Promise<boolean> {
	// 	// if this is the only toolbar, prompt once to make this the Default
	// 	const onboardingId = `default-${this.toolbar.uuid}`;
	// 	const promptForDefault = this.ntb.settings.toolbars.length === 1 
	// 		&& !this.ntb.settings.defaultToolbar 
	// 		&& !this.ntb.settings.onboarding[onboardingId];
	// 	if (promptForDefault) {
	// 		this.ntb.settings.onboarding[onboardingId] = true;
	// 		await this.ntb.settingsManager.save().then(() => {
	// 			return confirmWithModal(this.ntb.app, { 
	// 				title: t('setting.toolbars.label-set-default', { toolbar: this.toolbar.name, interpolation: { escapeValue: false } }),
	// 				questionLabel: t('setting.toolbars.label-set-default-confirm'),
	// 				notes: t('setting.toolbars.label-set-default-notes'),
	// 				approveLabel: t('setting.toolbars.button-set-default'),
	// 				denyLabel: t('setting.toolbars.button-no')
	// 			}).then((setAsDefault) => {
	// 				if (setAsDefault) {
	// 					this.ntb.settings.defaultToolbar = this.toolbar.uuid;
	// 					void this.ntb.settingsManager.save().then(() => {
	// 						// refresh the parent window again, so we can see the updated Default setting
	// 						this.parent?.render();
	// 					});
	// 					return true;
	// 				}
	// 			});
	// 		});
	// 	}
	// 	return false;
	// }

	promptForProp(): void {
		if (this.toolbar.items.length === 0) return;
		void confirmWithModal(this.ntb.app, { 
			title: t('setting.toolbars.label-set-as-prop', { toolbar: this.toolbar.name, interpolation: { escapeValue: false } }),
			questionLabel: t('setting.toolbars.label-set-as-prop_confirm'),
			approveLabel: t('setting.toolbars.button-set-prop'),
			denyLabel: t('setting.toolbars.button-no')
		}).then((setProp) => {
			if (setProp) {
				void this.ntb.api.setProperty(this.ntb.settings.toolbarProp, this.toolbar.name);
			}
		});
	}

	/**
	 * Closes an expanded form if it's open, otherwise closes the modal. 
	 */
	onEscapeKey() {
		const focussedElement = activeDocument.activeElement;
		if (isInstanceOf(focussedElement, HTMLElement)) {
			const settingForm = focussedElement.closest('.note-toolbar-setting-item');
			if (settingForm) {
				const rowEscaped = focussedElement.closest('.note-toolbar-setting-items-container-row');
				const settingsDiv = this.modalEl.querySelector('.note-toolbar-setting-modal') as HTMLDivElement;
				if (settingsDiv) this.itemListUi.collapseItemForms(settingsDiv, rowEscaped, true);
				return;
			}
		}
		this.close();
	}

	/*************************************************************************
	 * SETTINGS DISPLAY
	 *************************************************************************/

	/**
	 * Displays the toolbar item's settings.
	 */
	public display(focusItemId?: string) {

		// this.ntb.debug("🟡 REDRAWING MODAL 🟡");

		this.contentEl.empty();

		this.modalEl.addClass('note-toolbar-setting-modal-container');
		this.modalEl.addClass('note-toolbar-setting-modal-phone-top-inset-fix');

		// update status of installed plugins so we can display errors if needed
		this.ntb.adapters.checkPlugins();

		const settingsDiv = createDiv();
		settingsDiv.className = "vertical-tab-content note-toolbar-setting-modal note-toolbar-setting-ui";

		// show onboarding message once
		const onboardingId = 'new-toolbar-mapping';
		if (!this.ntb.settings.onboarding[onboardingId]) {
			const contentFr = learnMoreFr(
				t('onboarding.new-toolbar.content', { property: this.ntb.settings.toolbarProp }),
				'Defining-where-to-show-toolbars'
			);
			const messageEl = this.ntb.settingsUtils.createOnboardingMessageEl( 
				onboardingId, t('onboarding.new-toolbar.title'), contentFr, this.toolbar
			);
			settingsDiv.append(messageEl);
		}

		this.displayNameSetting(settingsDiv);
		this.itemListUi.displayItemList(settingsDiv);
		this.displayPositionSetting(settingsDiv);
		const toolbarStyle = new ToolbarStyleUi(this.ntb, this, this.toolbar);
		toolbarStyle.displayStyleSetting(settingsDiv);
		this.displayRibbonButton(settingsDiv);
		this.displayCommandButton(settingsDiv);
		this.displayDeleteButton(settingsDiv);

		this.ntb.settingsUtils.displayHelpSection(settingsDiv, true, () => {
			this.close();
			if (this.parent) this.ntb.settingsUtils.closeSettingsWindow();
		});

		this.contentEl.appendChild(settingsDiv);

		// listen for clicks outside the list area, to collapse form that might be open
		this.ntb.registerDomEvent(this.modalEl, 'click', (e) => {
			const rowClicked = (e.target as HTMLElement).closest('.note-toolbar-setting-items-container-row');
			this.itemListUi.collapseItemForms(settingsDiv, rowClicked);
		});

		// listen for focus changes, to collapse form that might be open
		this.ntb.registerDomEvent(settingsDiv, 'focusin', (e) => {
			const rowClicked = (e.target as HTMLElement).closest('.note-toolbar-setting-items-container-row');
			this.itemListUi.collapseItemForms(settingsDiv, rowClicked);
		});

		if (focusItemId) {
			const selector = `.note-toolbar-sortablejs-list > div[${SettingsAttr.ItemUuid}="${focusItemId}"] > .note-toolbar-setting-item-preview-container > .note-toolbar-setting-item-preview`;
			const focusEl = this.containerEl.querySelector(selector) as HTMLElement;
			focusEl?.focus();
		}

		// scroll to the position when the modal was last open
		this.rememberLastPosition(this.modalEl);

		// show the What's New view once, if the user hasn't seen it yet
		// FIXME: settings UI blank on mobile
		// this.ntb.settingsUtils.showWhatsNewIfNeeded();

	}

	/**
	 * Displays the Name setting.
	 * @param settingsDiv HTMLElement to add the setting to.
	 */
	displayNameSetting(settingsDiv: HTMLElement) {

		const identityEl = settingsDiv.createDiv({ cls: 'note-toolbar-setting-tbar-identity' });
		identityEl.setAttribute('role', 'button');
		identityEl.tabIndex = 0;
		identityEl.setAttribute('aria-expanded', this.isNew.toString());
		identityEl.setAttribute('aria-label', t('setting.name.button-edit-identity-tooltip'));
		setTooltip(identityEl, t('setting.name.button-edit-identity-tooltip'));
		const identityInfoEl = identityEl.createDiv({ cls: 'note-toolbar-setting-tbar-identity-info' });
		this.identityNameEl = identityInfoEl.createDiv({ cls: 'note-toolbar-setting-tbar-identity-name' });
		this.identitySummaryEl = identityInfoEl.createDiv({ cls: 'note-toolbar-setting-tbar-identity-summary' });
		const gearEl = identityEl.createSpan({ cls: 'clickable-icon note-toolbar-setting-tbar-identity-gear' });
		gearEl.setAttribute('aria-hidden', 'true');
		setIcon(gearEl, 'gear');
		this.updateIdentityHeader();

		const descIconEl = settingsDiv.createDiv();
		descIconEl.addClass('note-toolbar-setting-item-link-advanced');
		if (this.isNew) descIconEl.setAttribute('data-active', '');

		const toggleIdentity = () => {
			const expanded = descIconEl.toggleAttribute('data-active');
			identityEl.setAttribute('aria-expanded', expanded.toString());
		};
		this.ntb.registerDomEvent(identityEl, 'click', toggleIdentity);
		this.ntb.registerDomEvent(identityEl, 'keydown', (e) => {
			if (['Enter', ' '].includes(e.key)) {
				e.preventDefault();
				toggleIdentity();
			}
		});

		const iconDescriptionGroup = new SettingGroup(descIconEl);
		iconDescriptionGroup.addClass('note-toolbar-setting-tbar-icon-desc-group');

		// toolbar name
		iconDescriptionGroup.addSetting((nameSetting) => {
			nameSetting
				.setName(t('setting.name.name'))
				.setClass('note-toolbar-setting-item-tbar-name')
				.setDesc(t('setting.name.description'))
				.addText(cb => cb
					.setPlaceholder(t('setting.name.placeholder'))
					.setValue(this.toolbar.name)
					.onChange(debounce(async (value) => {
						// check for existing toolbar with this name
						const existingToolbar = this.ntb.settingsManager.getToolbarByName(value);
						removeFieldError(nameSetting.controlEl, 'beforeend');
						if (value === '') {
							this.ntb.settingsUtils.setFieldError(this, nameSetting.controlEl, 'beforeend', t('setting.name.error-name-empty'));
						}
						else if (existingToolbar && existingToolbar !== this.toolbar) {
							this.ntb.settingsUtils.setFieldError(this, nameSetting.controlEl, 'beforeend', t('setting.name.error-toolbar-already-exists'));
						}
						else {
							this.toolbar.name = value;
							this.toolbar.updated = new Date().toISOString();
							this.ntb.settings.toolbars.sort((a, b) => a.name.localeCompare(b.name));
							if (this.toolbar.hasCommand) this.ntb.commands.updateToolbarCommand(this.toolbar, false);
							await this.ntb.settingsManager.save();
							this.setTitle(this.toolbar.name
								? t('setting.title-edit-toolbar', { toolbar: this.toolbar.name })
								: t('setting.title-edit-toolbar_none'));
							this.updateIdentityHeader();
						}
					}, 750)));
			nameSetting.controlEl.addClass('note-toolbar-setting-item-control-advanced');
			// allow keyboard navigation down to first toolbar item
			this.ntb.registerDomEvent(
				nameSetting.controlEl, 'keydown', (e) => {
					switch (e.key) {
						case 'ArrowDown': {
							const selector = '.note-toolbar-setting-items-container .note-toolbar-setting-item-preview';
							const itemEls = this.containerEl.querySelectorAll<HTMLElement>(selector);
							if (itemEls.length > 0) itemEls[0].focus();
							e.preventDefault();
							break;
						}
					}
				}
			);
		});

		// toolbar icon
		iconDescriptionGroup.addSetting((iconSetting) => {
			iconSetting
				.setClass('note-toolbar-setting-tbar-icon')
				.setName(t('setting.icon.name'))
				.setDesc(t('setting.icon.description'))
				.addButton((cb) => {
					cb.setIcon(this.toolbar.icon || 'lucide-plus-square')
						.setTooltip(t('setting.icon.tooltip'))
						.onClick((e) => {
							e.preventDefault();
							const modal = new IconSuggestModal(
								this.ntb, this.toolbar.icon, true, (icon) => this.updateToolbarIcon(cb.buttonEl, icon));
							modal.open();
						});
					cb.buttonEl.setAttribute("data-note-toolbar-no-icon", !this.toolbar.icon ? "true" : "false");
					this.ntb.registerDomEvent(
						cb.buttonEl, 'keydown', (e) => {
							switch (e.key) {
								case "Enter":
								case " ": {
									e.preventDefault();
									const modal = new IconSuggestModal(
										this.ntb, this.toolbar.icon, true, (icon) => this.updateToolbarIcon(cb.buttonEl, icon));
									modal.open();
								}
							}
						}
					);
				});
		});

		// toolbar description
		iconDescriptionGroup.addSetting((descriptionSetting) => {
			descriptionSetting
				.setName(t('setting.description.name'))
				.setDesc(t('setting.description.description'))
				.addText(cb => cb
					.setValue(this.toolbar.description ?? '')
					.onChange(debounce(async (value) => {
						this.toolbar.description = value;
						this.toolbar.updated = new Date().toISOString();
						await this.ntb.settingsManager.save();
						this.updateIdentityHeader();
					}, 750)));
		});

		// toolbar category
		iconDescriptionGroup.addSetting((categorySetting) => {
			categorySetting
				.setName(t('setting.category.name'))
				.setDesc(t('setting.category.description'))
				.addText(cb => {
					cb.setValue(this.toolbar.category ?? '')
						.onChange(debounce(async (value) => {
							this.toolbar.category = normalizeToolbarCategory(
								value, getToolbarCategories(this.ntb.settings.toolbars));
							this.toolbar.updated = new Date().toISOString();
							await this.ntb.settingsManager.save();
							this.updateIdentityHeader();
						}, 750));
					new CategorySuggester(this.ntb, cb.inputEl);
				});
		});

	}

	// identity header mirrors the name, icon, description, and category fields
	updateIdentityHeader() {
		if (!this.identityNameEl || !this.identitySummaryEl) return;
		this.identityNameEl.empty();
		if (this.toolbar.icon) {
			const iconEl = this.identityNameEl.createSpan({ cls: 'note-toolbar-setting-tbar-identity-icon' });
			setIcon(iconEl, this.toolbar.icon);
		}
		this.identityNameEl.createSpan({ text: this.toolbar.name || t('setting.toolbars.label-tbar-name-not-set') });
		const parts: string[] = [];
		const description = this.toolbar.description?.trim();
		const category = this.toolbar.category?.trim();
		if (description) parts.push(description);
		if (category) parts.push(`${t('setting.category.name')}: ${category}`);
		this.identitySummaryEl.setText(parts.join(' \u00b7 '));
		this.identitySummaryEl.toggleClass('note-toolbar-setting-tbar-identity-summary-empty', parts.length === 0);
	}

	updateToolbarIcon(settingEl: HTMLElement, selectedIcon: string) {
		this.toolbar.icon = (selectedIcon === t('setting.icon-suggester.option-no-icon') ? "" : selectedIcon);
		this.updateIdentityHeader();
		void this.ntb.settingsManager.save().then(() => {
			setIcon(settingEl, selectedIcon === t('setting.icon-suggester.option-no-icon') ? 'lucide-plus-square' : selectedIcon);
			settingEl.setAttribute('data-note-toolbar-no-icon', selectedIcon === t('setting.icon-suggester.option-no-icon') ? 'true' : 'false');
		});
        // update ribbon item if it exists
        const ribbonItem = this.ntb.ribbon.get(this.toolbar.uuid);
        if (ribbonItem !== undefined) {
            const updatedRibbonItem = { ...ribbonItem, icon: this.toolbar.icon || this.ntb.settings.icon };
            this.ntb.ribbon.update(updatedRibbonItem);
        }
	}

	/**
	 * Displays the Position setting.
	 * @param settingsDiv HTMLElement to add the settings to.
	 */
	displayPositionSetting(settingsDiv: HTMLElement) {

		new Setting(settingsDiv)
			.setName(t('setting.position.name'))
			.setDesc(learnMoreFr(t('setting.position.description'), 'Positioning-toolbars'))
			.setHeading();

		const positionGroup = new SettingGroup(settingsDiv);
		positionGroup.addClass('note-toolbar-setting-position-group');

		// 	.setDesc(learnMoreFr(t('setting.position.description'), 'Positioning-toolbars'))

		const initialDesktopPosition = this.toolbar.position.desktop?.allViews?.position ?? PositionType.Props;
		const initialMobilePosition = this.toolbar.position.mobile?.allViews?.position ?? PositionType.Props;

		positionGroup.addSetting((desktopPosSetting) => {

			this.hasMobileFabPosition = [PositionType.FabLeft, PositionType.FabRight].includes(initialMobilePosition);
			this.hasDesktopFabPosition = [PositionType.FabLeft, PositionType.FabRight].includes(initialDesktopPosition);

			desktopPosSetting
				.setName(t('setting.option-platform-desktop'))
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(
							POSITION_OPTIONS.desktop.reduce((acc, option) => {
								return { ...acc, ...option };
							}, {}))
						.setValue(initialDesktopPosition)
						.onChange(async (val: string) => {
							const posVal = val as PositionType;
							this.toolbar.position.desktop = { allViews: { position: posVal } };
							this.toolbar.updated = new Date().toISOString();
							this.hasDesktopFabPosition = [PositionType.FabLeft, PositionType.FabRight].includes(posVal);
							// toggle display of the default item setting
							const defaultItemSettingEl = this.containerEl.querySelector('#note-toolbar-default-item');
							if (!this.hasMobileFabPosition) {
								defaultItemSettingEl?.setAttribute('data-active', this.hasDesktopFabPosition.toString());
							}
							await this.ntb.settingsManager.save();
							this.updatePositionDisclaimers(desktopPosSetting, posVal, 'desktop');
						})
					);
			this.updatePositionDisclaimers(desktopPosSetting, initialDesktopPosition, 'desktop');

		});

		positionGroup.addSetting((mobilePosSetting) => {
			mobilePosSetting
				.setName(t('setting.option-platform-mobile'))
				.setDesc(this.toolbar.position.mobile?.allViews?.position === PositionType.Hidden
					? learnMoreFr(t('setting.position.option-mobile-help'), 'Navigation-bar')
					: ''
				)
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(
							POSITION_OPTIONS.mobile.reduce((acc, option) => {
								return { ...acc, ...option };
							}, {}))
						.setValue(initialMobilePosition)
						.onChange(async (val: string) => {
							const posVal = val as PositionType;
							this.toolbar.position.mobile = { allViews: { position: posVal } };
							this.toolbar.position.tablet = { allViews: { position: posVal } };
							this.toolbar.updated = new Date().toISOString();
							this.hasMobileFabPosition = [PositionType.FabLeft, PositionType.FabRight].includes(posVal);
							// toggle display of the default item setting
							const defaultItemSettingEl = this.containerEl.querySelector('#note-toolbar-default-item');
							if (!this.hasDesktopFabPosition) {
								defaultItemSettingEl?.setAttribute('data-active', this.hasMobileFabPosition.toString());
							}
							await this.ntb.settingsManager.save();
							this.updatePositionDisclaimers(mobilePosSetting, posVal, 'mobile');
						})
					);
			this.updatePositionDisclaimers(mobilePosSetting, initialMobilePosition, 'mobile');
		});

		positionGroup.addSetting((defaultItemSetting) => {

			const initialDefaultItem = this.ntb.settingsManager.getToolbarItemById(this.toolbar.defaultItem);

			defaultItemSetting
				.setName(t('setting.position.option-defaultitem'))
				.setDesc(t('setting.position.option-defaultitem-description'))
				.setClass('note-toolbar-setting-item-full-width-phone')
				.addSearch((cb) => {
					new ItemSuggester(this.ntb, this.toolbar, cb.inputEl, (item) => {
						removeFieldError(cb.inputEl, 'beforeend');
						cb.inputEl.value = item.label || item.tooltip;
						this.toolbar.defaultItem = item.uuid;
						void this.ntb.settingsManager.save();
					});
					cb.setPlaceholder(t('setting.position.option-defaultitem-placeholder'))
						.setValue(initialDefaultItem ? (initialDefaultItem.label || initialDefaultItem.tooltip) : '')
						.onChange(debounce(async (itemText) => {
							if (itemText) {
								cb.inputEl.value = itemText;
								this.ntb.settingsUtils.setFieldError(this, cb.inputEl, 'beforeend', t('setting.position.option-defaultitem-error-invalid'));
							}
							else {
								removeFieldError(cb.inputEl, 'beforeend');
								this.toolbar.defaultItem = null;
								await this.ntb.settingsManager.save();
							}
						}, 250));
				});
			defaultItemSetting.settingEl.id = 'note-toolbar-default-item';
			defaultItemSetting.settingEl.setAttribute('data-active', 
				(this.hasMobileFabPosition || this.hasDesktopFabPosition) ? 'true' : 'false');

			// fallback if item is invalid
			if (this.toolbar.defaultItem && !initialDefaultItem) {
				this.toolbar.defaultItem = null;
			}

		});

	}

	/**
	 * Displays option to add this toolbar to the ribbon.
	 * @param settingsDiv HTMLElement to add the setting to.
	 */
	displayRibbonButton(settingsDiv: HTMLElement) {

		const SUB_OPTIONS_ID = 'ribbon-options-group';
		const initialRibbonItem = this.ntb.settings.ribbon.find(item => item.uuid === this.toolbar.uuid);

		new Setting(settingsDiv)
			.setName(t('setting.ribbon.name'))
			.setHeading()
			.setDesc(learnMoreFr(t('setting.ribbon.description'), 'Ribbon'))
			.addToggle((toggle: ToggleComponent) => {
				toggle
					.setValue(initialRibbonItem !== undefined)
					.onChange(async (isInRibbon) => {
						// toggle display of the position setting
						const commandGroupEl = this.contentEl.querySelector(`#${SUB_OPTIONS_ID}`);
						commandGroupEl?.setAttribute('data-active', isInRibbon.toString());
						// add or remove
						if (isInRibbon) {
							const ribbonItem: RibbonItem = { uuid: this.toolbar.uuid, showAt: PositionType.Menu };
							this.ntb.ribbon.add(ribbonItem);
							await this.ntb.settingsManager.save(false);
							new Notice(t('setting.ribbon.notice-ribbon-added'), 10000).containerEl.addClass('mod-success');
						}
						else {
							this.ntb.ribbon.remove(this.toolbar.uuid);
							await this.ntb.settingsManager.save(false);
							new Notice(t('setting.ribbon.notice-ribbon-removed'), 10000).containerEl.addClass('mod-success');
						}
					});
				fixToggleTab(toggle);
			});

		// command options: hot key + position
		const ribbonOptionsGroupEl = settingsDiv.createDiv('note-toolbar-setting-group-container');
		ribbonOptionsGroupEl.id = SUB_OPTIONS_ID;
		ribbonOptionsGroupEl.setAttribute('data-active', (initialRibbonItem !== undefined).toString());
		const ribbonOptionsGroup = new SettingGroup(ribbonOptionsGroupEl);
		
		ribbonOptionsGroup.addSetting((commandPositionSetting) => {
			const initialCommandPosition = initialRibbonItem?.showAt || PositionType.Menu;
			commandPositionSetting
				.setName(t('setting.ribbon.option-position'))
				.setDesc(t('setting.ribbon.option-position-description'))
				.addDropdown((dropdown) => {
					dropdown
						.addOptions(TOOLBAR_SHOW_POSITION_OPTIONS)
						.setValue(initialCommandPosition)
						.onChange(async (val: string) => {
							const ribbonItemToUpdate = this.ntb.settings.ribbon.find(item => item.uuid === this.toolbar.uuid);
							this.ntb.debug('update ribbon action:', ribbonItemToUpdate);
							if (ribbonItemToUpdate) {
								ribbonItemToUpdate.showAt = val as PositionType;
								await this.ntb.settingsManager.save(false);
							}
							else {
								this.ntb.error('Ribbon item not found for:', this.toolbar.uuid);
							}
						});
					});
		});

	}

	/**
	 * Displays option to add a command for this toolbar.
	 * @param settingsDiv HTMLElement to add the setting to.
	 */
	displayCommandButton(settingsDiv: HTMLElement) {

		const SUB_OPTIONS_ID = 'command-options-group';

		new Setting(settingsDiv)
			.setName(t('setting.open-command.name'))
			.setHeading()
			.setDesc(learnMoreFr(t('setting.open-command.description'), 'Quick-Tools'))
			.addToggle((toggle: ToggleComponent) => {
				toggle
					.setValue(this.toolbar.hasCommand)
					.onChange(async (value) => {
						this.toolbar.hasCommand = value;
						// toggle display of the position setting
						const commandGroupEl = this.contentEl.querySelector(`#${SUB_OPTIONS_ID}`);
						commandGroupEl?.setAttribute('data-active', value.toString());
						// add or remove the command
						if (value) {
							const commandName = t('command.name-open-toolbar', {toolbar: this.toolbar.name});
							this.ntb.addCommand({ 
								id: COMMAND_PREFIX_TBAR + this.toolbar.uuid, 
								name: commandName, 
								icon: this.ntb.settings.icon, 
								callback: () => {
									this.ntb.commands.openQuickTools(this.toolbar.uuid);
								}
							});
							const message = 
								t('setting.open-command.notice-command-added', { command: commandName, interpolation: { escapeValue: false } }) +
								(Platform.isPhone ? '' : '\n' + t('setting.hotkeys.notice-open-settings', { cta: Platform.isDesktop ? t('notice.cta-click') : t('notice.cta-tap') }));
							const notice = new Notice(message, 10000);
							notice.containerEl.addClass('mod-success');
							const noticeEl = notice.messageEl;
							noticeEl.addClass('note-toolbar-notice-pointer');
							this.ntb.registerDomEvent(noticeEl, 'click', () => {
								notice.hide();
								this.close();
								this.ntb.commands.openHotkeySettings(commandName);
							});
						}
						else {
							this.ntb.removeCommand(COMMAND_PREFIX_TBAR + this.toolbar.uuid);
							new Notice(t(
								'setting.open-command.notice-command-removed', 
								{ command: t('command.name-open-toolbar', {toolbar: this.toolbar.name}) }
							)).containerEl.addClass('mod-success');
						}
						// save the setting
						await this.ntb.settingsManager.save();
					});
				fixToggleTab(toggle);
			});

		// command options: hot key + position
		const commandOptionsGroupEl = settingsDiv.createDiv('note-toolbar-setting-group-container');
		commandOptionsGroupEl.id = SUB_OPTIONS_ID;
		commandOptionsGroupEl.setAttribute('data-active', (this.toolbar.hasCommand ?? false).toString());
		const commandOptionsGroup = new SettingGroup(commandOptionsGroupEl);

		const initialToolbarCommand = this.ntb.commands.getCommandFor(this.toolbar);
		const hotkey = this.ntb.hotkeys.getHotkeyText(initialToolbarCommand);
		commandOptionsGroup.addSetting((hotkeySetting) => {
			hotkeySetting
				.setName(t('setting.open-command.option-hotkey'))
				.setDesc(t('setting.open-command.option-hotkey-description'))
				.addButton((btn) => {
					btn
						.setTooltip(t('setting.hotkeys.label-settings'))
						.onClick(() => {
							this.close();
							const toolbarCommand = this.ntb.commands.getCommandFor(this.toolbar);
							if (toolbarCommand) this.ntb.commands.openHotkeySettings(toolbarCommand.name);
						});
					btn.buttonEl.setText(hotkey ?? iconTextFr('keyboard', t('setting.open-command.label-hotkey')));
				});
		});
		
		commandOptionsGroup.addSetting((commandPositionSetting) => {
			const initialCommandPosition = this.toolbar.commandPosition || PositionType.Floating;
			commandPositionSetting
				.setName(t('setting.open-command.option-position'))
				.setDesc(t('setting.open-command.option-position-description'))
				.addDropdown((dropdown) => {
					dropdown
						.addOptions(TOOLBAR_SHOW_POSITION_OPTIONS)
						.setValue(initialCommandPosition)
						.onChange(async (val: string) => {
							this.toolbar.commandPosition = val as PositionType;
							await this.ntb.settingsManager.save(false);
						});
					});
		});

	}

	/**
	 * Displays the Delete button.
	 * @param settingsDiv HTMLElement to add the settings to.
	 */
	displayDeleteButton(settingsDiv: HTMLElement) {

		const usageDescFr = this.ntb.settingsUtils.getToolbarUsageFr(this.toolbar, this);

		new Setting(settingsDiv)
			.setName(t('setting.delete-toolbar.name'))
			.setHeading()
			.setDesc(usageDescFr)
			.setClass("note-toolbar-setting-top-spacing")
			.setClass("note-toolbar-setting-bottom-spacing")
			.addButton((button: ButtonComponent) => {
				button
					.setClass("mod-warning")
					.setTooltip(t('setting.delete-toolbar.button-delete-tooltip'))
					.setButtonText(t('setting.delete-toolbar.button-delete'))
					.setCta()
					.onClick(async () => {
						await this.ntb.settingsUtils.confirmDeleteToolbar(this.toolbar, () => {
							this.parent?.render();
							this.close();
						});
					});
			});

	}

	/*************************************************************************
	 * SETTINGS DISPLAY HANDLERS
	 *************************************************************************/

	private lastScrollPosition!: number;
	/**
	 * Remembers the scrolling position of the user and jumps to it on display.
	 * @author Taitava (Shell Commands plugin)
	 * @link https://github.com/Taitava/obsidian-shellcommands/blob/8d030a23540d587a85bd0dfe2e08c8e6b6b955ab/src/settings/SC_MainSettingsTab.ts#L701 
	*/
    private rememberLastPosition(containerEl: HTMLElement) {

		// this.ntb.debug("rememberLastPosition:", containerEl);

        // go to the last position
		containerEl.scrollTo({
			top: this.lastScrollPosition,
			behavior: "auto",
		});

        // listen to changes
		if (!this.scrollListener) {
			this.scrollListener = () => {
				this.lastScrollPosition = containerEl.scrollTop;
			};
			this.ntb.registerDomEvent(containerEl, 'scroll', this.scrollListener);
		}

    }

	/**
	 * Scrolls to the element, or element with container class provided.
	 * @param selectors Looks for the element that matches these selectors.
	 * @param scrollToClass Looks for this containing class and scrolls to it if provided.
	 */
	public scrollToPosition(selectors: string, scrollToClass?: string) {
		const focusEl = this.contentEl.querySelector(selectors) as HTMLElement;
		focusEl?.focus();
		window.setTimeout(() => { 
			const scrollToEl = scrollToClass ? focusEl.closest(scrollToClass) as HTMLElement : undefined;
			scrollToEl?.scrollIntoView({ behavior: 'instant', block: 'center' });
		}, Platform.isMobile ? 100 : 0); // delay on mobile for the on-screen keyboard
	}

	/**
	 * Updates disclaimers shown for position settings, based on the position selected and the platform.
	 * @param setting Setting
	 * @param position PositionType
	 * @param platform 'desktop' or 'mobile'
	 */
	private updatePositionDisclaimers(setting: Setting, position: PositionType, platform: 'desktop' | 'mobile') {
		setting.descEl.empty();

		const isNativeMenusEnabled: boolean = !!this.ntb.app.vault.getConfig('nativeMenus');
		if (this.hasDesktopFabPosition && isNativeMenusEnabled && platform === 'desktop') {
			setting.descEl.append(getDisclaimersFr(SETTINGS_DISCLAIMERS, ['nativeMenus']));
		}
		
		const currentView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
		const isSourceView = currentView?.editMode?.sourceMode;
		if (isSourceView && position === PositionType.Props) {
			setting.descEl.append(getDisclaimersFr(SETTINGS_DISCLAIMERS, ['sourceProperties']));
		}
	}

}