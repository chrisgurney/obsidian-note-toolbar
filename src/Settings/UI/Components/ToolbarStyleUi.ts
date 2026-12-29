import { DEFAULT_STYLE_DISCLAIMERS, DEFAULT_STYLE_OPTIONS, DefaultStyleType, MOBILE_STYLE_DISCLAIMERS, MOBILE_STYLE_OPTIONS, MobileStyleType, PositionType, t, ToolbarItemSettings, ToolbarSettings } from "Settings/NoteToolbarSettings";
import NoteToolbarPlugin from "main";
import { debounce, ItemView, MarkdownView, Setting, SettingGroup } from "obsidian";
import StyleModal from "../Modals/StyleModal";
import ToolbarSettingsModal from "../Modals/ToolbarSettingsModal";
import { isInstanceOf } from "Utils/Utils";
import { getDisclaimersFr, getValueForKey, learnMoreFr } from "../Utils/SettingsUIUtils";

// remembered across modal opens, reset on reload
let isStylesSectionOpen = true;

export default class ToolbarStyleUi {

    constructor(
        private ntb: NoteToolbarPlugin, 
        private parent: ToolbarSettingsModal | StyleModal, 
        private toolbar: ToolbarSettings,
        private isForFloatingToolbar = false
    ) {}

    /**
     * Displays the Style settings.
     * @param settingsDiv HTMLElement to add the settings to.
     */
    public displayStyleSetting(settingsDiv: HTMLElement) {

        const isToolbarModal = this.parent instanceof ToolbarSettingsModal;

        // collapsible section in the Edit toolbar modal only
        const sectionEl = isToolbarModal ? settingsDiv.createDiv('note-toolbar-setting-styles-container') : settingsDiv;
        if (isToolbarModal) sectionEl.setAttribute('data-active', isStylesSectionOpen.toString());

        const heading = new Setting(sectionEl)
            .setDesc(learnMoreFr(t('setting.styles.description'), 'Styling-toolbars'));

        if (isToolbarModal) {
            heading.setName(t('setting.styles.name')).setHeading();
            heading.settingEl.setAttribute('aria-expanded', isStylesSectionOpen.toString());

            const toggleSection = () => {
                isStylesSectionOpen = !isStylesSectionOpen;
                sectionEl.setAttribute('data-active', isStylesSectionOpen.toString());
                heading.settingEl.setAttribute('aria-expanded', isStylesSectionOpen.toString());
            };
            this.ntb.registerDomEvent(heading.infoEl, 'click', (event) => {
                // ignore the "Learn more" link
                if (!(isInstanceOf(event.targetNode, HTMLElement) &&
                    event.targetNode.matches('a.note-toolbar-setting-focussable-link'))) {
                    toggleSection();
                }
            });
            heading.infoEl.tabIndex = 0;
            this.ntb.registerDomEvent(heading.infoEl, 'keydown', (event) => {
                if (['Enter', ' '].includes(event.key) &&
                    !(isInstanceOf(event.targetNode, HTMLElement) &&
                        event.targetNode.matches('a.note-toolbar-setting-focussable-link'))) {
                    event.preventDefault();
                    toggleSection();
                }
            });
            heading.addExtraButton((cb) => {
                cb.setIcon('right-triangle')
                    .setTooltip(t('setting.button-expand-collapse-tooltip'))
                    .onClick(() => toggleSection());
                cb.extraSettingsEl.addClass('note-toolbar-setting-item-expand');
                this.ntb.settingsUtils.handleKeyClick(cb.extraSettingsEl);
            });
        }

        const collapsibleEl = isToolbarModal
            ? sectionEl.createDiv('note-toolbar-setting-items-collapsible-container')
            : settingsDiv;

        const styleGroup = new SettingGroup(collapsibleEl);
        styleGroup.listEl.addClass('note-toolbar-setting-styles-group');

        //
        // Default
        //

        const defaultStyleDiv = createDiv();
        defaultStyleDiv.className = "note-toolbar-setting-item-style";

        if (this.toolbar.defaultStyles.length == 0) {
            const emptyMsg = this.parent.containerEl.createDiv({ text: this.ntb.settingsUtils.emptyMessageFr(t('setting.styles.option-default-empty')) });
            emptyMsg.className = "note-toolbar-setting-empty-message";
            defaultStyleDiv.append(emptyMsg);
        }
        else {

            this.toolbar.defaultStyles.forEach(
                (style, index) => {
                    const styleDisclaimer = getValueForKey(DEFAULT_STYLE_DISCLAIMERS, style);
                    const styleSetting = new Setting(defaultStyleDiv)
                        .setName(getValueForKey(DEFAULT_STYLE_OPTIONS, style) || style)
                        .setTooltip((styleDisclaimer ? styleDisclaimer + ' ' : '') + t('setting.styles.style-tooltip-use-class', { class: style }));
                    styleSetting.addExtraButton((cb) => {
                            cb.setIcon("cross")
                                .setTooltip(t('setting.styles.style-remove-tooltip'))
                                .onClick(async () => this.listMoveHandler(null, this.toolbar.defaultStyles, index, "delete"));
                            cb.extraSettingsEl.setAttribute("tabindex", "0");
                            this.ntb.registerDomEvent(
                                cb.extraSettingsEl, 'keydown', (e) => this.listMoveHandler(e, this.toolbar.defaultStyles, index, "delete"));
                            // clicking anywhere on the chip focuses the remove button, so its shortcuts work
                            this.ntb.registerDomEvent(
                                styleSetting.settingEl, 'click', (evt) => cb.extraSettingsEl.focus());
                        });
            });

        }

        const excludeFromDefault: string[] = this.getExcludedDefaultStyles();
        const defaultStyleOptions = [{ placeholder: t('setting.styles.option-placeholder') }, ...DEFAULT_STYLE_OPTIONS]
            .filter((option) => {
                const key = Object.keys(option)[0];
                return !this.toolbar.defaultStyles.includes(key) && !excludeFromDefault.includes(key);
            })
            .sort((a, b) => {
                const nameA = Object.values(a)[0];
                const nameB = Object.values(b)[0];
                return nameA.localeCompare(nameB);
            })
            .reduce((acc, option) => ({ ...acc, ...option }), {});

        const defaultStyleDropdown = new Setting(defaultStyleDiv)
            .addDropdown((dropdown) =>
                dropdown
                    .addOptions(defaultStyleOptions)
                    .setValue('placeholder')
                    .onChange(async (val) => {
                        if (this.toolbar.defaultStyles.includes(val)) {
                            this.toolbar.defaultStyles =
                                this.toolbar.defaultStyles.filter((i) => i !== val);
                        } 
                        else {
                            this.toolbar.defaultStyles.push(val);
                        }
                        this.toolbar.updated = new Date().toISOString();
                        await this.ntb.settingsManager.save();
                        this.parent.display();
                    })
        );
        defaultStyleDropdown.controlEl.id = 'default-style-dropdown';

        const defaultDesc = new DocumentFragment();
        defaultDesc.append(t('setting.styles.option-default-description'), createEl('br'));
        defaultDesc.append(getDisclaimersFr(DEFAULT_STYLE_DISCLAIMERS, this.toolbar.defaultStyles));

        styleGroup.addSetting((defaultSetting) => {
            defaultSetting
                .setName(t('setting.styles.option-default-name'))
                .setDesc(defaultDesc)
                .setClass("note-toolbar-setting-item-styles")
                .settingEl.append(defaultStyleDiv);
        });

        //
        // Mobile
        //

        const mobileStyleDiv = createDiv();
        mobileStyleDiv.className = "note-toolbar-setting-item-style";

        if (this.toolbar.mobileStyles.length == 0) {
            const emptyMsg = this.parent.containerEl.createDiv({ text: this.ntb.settingsUtils.emptyMessageFr(t('setting.styles.option-mobile-empty')) });
            emptyMsg.className = "note-toolbar-setting-empty-message";
            mobileStyleDiv.append(emptyMsg);
        }
        else {

            this.toolbar.mobileStyles.forEach(
                (style, index) => {
                    const styleDisclaimer = getValueForKey(MOBILE_STYLE_DISCLAIMERS, style);
                    const styleSetting = new Setting(mobileStyleDiv)
                        .setName(getValueForKey(MOBILE_STYLE_OPTIONS, style) || style)
                        .setTooltip((styleDisclaimer ? styleDisclaimer + ' ' : '') + t('setting.styles.style-tooltip-use-class', { class: style }));
                    styleSetting.addExtraButton((cb) => {
                            cb.setIcon("cross")
                                .setTooltip(t('setting.styles.style-remove-tooltip'))
                                .onClick(async () => this.listMoveHandler(null, this.toolbar.mobileStyles, index, "delete"));
                            cb.extraSettingsEl.setAttribute("tabindex", "0");
                            this.ntb.registerDomEvent(
                                cb.extraSettingsEl, 'keydown', (e) => this.listMoveHandler(e, this.toolbar.mobileStyles, index, "delete"));
                            // clicking anywhere on the chip focuses the remove button, so its shortcuts work
                            this.ntb.registerDomEvent(
                                styleSetting.settingEl, 'click', () => cb.extraSettingsEl.focus());
                        });
            });

        }

        const excludeFromMobile: string[] = this.getExcludedMobileStyles();
        const mobileStyleOptions = [{ placeholder: t('setting.styles.option-placeholder') }, ...MOBILE_STYLE_OPTIONS]
            .filter((option) => {
                const key = Object.keys(option)[0];
                return !this.toolbar.mobileStyles.includes(key) && !excludeFromMobile.includes(key);
            })
            .sort((a, b) => {
                const nameA = Object.values(a)[0];
                const nameB = Object.values(b)[0];
                return nameA.localeCompare(nameB);
            })
            .reduce((acc, option) => ({ ...acc, ...option }), {});

        new Setting(mobileStyleDiv)
            .addDropdown((dropdown) =>
                dropdown
                    .addOptions(mobileStyleOptions)
                    .setValue('placeholder')
                    .onChange(async (val) => {
                        if (this.toolbar.mobileStyles.includes(val)) {
                            this.toolbar.mobileStyles =
                                this.toolbar.mobileStyles.filter((i) => i !== val);
                        } 
                        else {
                            this.toolbar.mobileStyles.push(val);
                        }
                        this.toolbar.updated = new Date().toISOString();
                        await this.ntb.settingsManager.save();
                        this.parent.display();
                    })
        );

        const mobileDesc = new DocumentFragment();
        mobileDesc.append(t('setting.styles.option-mobile-description'), createEl('br'));
        mobileDesc.append(getDisclaimersFr(MOBILE_STYLE_DISCLAIMERS, this.toolbar.mobileStyles));

        styleGroup.addSetting((mobileSetting) => {
            mobileSetting
                .setName(t('setting.styles.option-mobile-name'))
                .setDesc(mobileDesc)
                .setClass("note-toolbar-setting-item-styles")
                .settingEl.append(mobileStyleDiv);
        });

        styleGroup.addSetting((customSetting) => {
            customSetting
                .setName(t('setting.styles.option-custom-name'))
                .setDesc(learnMoreFr(t('setting.styles.option-custom-description'), 'Custom-styling'))
                .setClass('note-toolbar-setting-item-full-width')
                .addText(text => text
                    .setPlaceholder(t('setting.styles.option-custom-empty'))
                    .setValue(this.toolbar.customClasses)
                    .onChange(debounce(async (value) => {
                        this.toolbar.customClasses = value.trim();
                        await this.ntb.settingsManager.save();
                    }, 750)));

            // add message below about using custom styles
            const styleSettingsMsg = collapsibleEl.createDiv();
            new Setting(styleSettingsMsg)
                .setDesc(learnMoreFr(t('setting.styles.help'), 'Style-Settings-plugin-support'));
            customSetting.settingEl.insertAdjacentElement('afterend', styleSettingsMsg);

        });

    }

    /**
     * Figures out list of default styles not to show, based on toolbar position and other styles set.
     * @returns list of styles to exclude
     */
    getExcludedDefaultStyles(): string[] {
        const excludedStyles: string[] = [];

        if (this.toolbar.position.desktop?.allViews?.position !== PositionType.Props) excludedStyles.push(DefaultStyleType.Sticky);
        if (this.toolbar.position.desktop?.allViews?.position !== PositionType.Top &&
            this.toolbar.position.desktop?.allViews?.position !== PositionType.Bottom) excludedStyles.push(DefaultStyleType.Wide);

        if (this.isForFloatingToolbar) {
            excludedStyles.push(
                DefaultStyleType.Autohide, DefaultStyleType.Between, DefaultStyleType.Center, DefaultStyleType.Even, 
                DefaultStyleType.Inactive, DefaultStyleType.Left, DefaultStyleType.NoWrap, DefaultStyleType.Right, 
                DefaultStyleType.Sticky, DefaultStyleType.Tab, DefaultStyleType.Wide);
        }
        else if (this.isUsingLaunchpad()) {
            excludedStyles.push('center', 'left', 'right', 'between', 'even', 'sticky', 'tab');
        }

        const { defaultStyles } = this.toolbar;
        if (defaultStyles.includes('left')) excludedStyles.push('right', 'center');
        if (defaultStyles.includes('right')) excludedStyles.push('left', 'center');
        if (defaultStyles.includes('center')) excludedStyles.push('left', 'right');
        if (defaultStyles.includes('between')) excludedStyles.push('even');
        if (defaultStyles.includes('even')) excludedStyles.push('between');

        return excludedStyles;
    }

    /**
     * Figures out list of mobile styles not to show, based on toolbar position and other styles set.
     * @returns list of styles to exclude
     */
    getExcludedMobileStyles(): string[] {
        const excludedStyles: string[] = [];
        
        const position: PositionType | undefined = this.toolbar.position.mobile?.allViews?.position;
        if (position !== PositionType.Top && position !== PositionType.Bottom) excludedStyles.push(
            MobileStyleType.NoWide, MobileStyleType.Wide
        );
        if (position !== PositionType.Props) excludedStyles.push(
            MobileStyleType.Sticky, MobileStyleType.NoSticky
        );

        if (this.isForFloatingToolbar) {
            excludedStyles.push(
                MobileStyleType.Autohide, MobileStyleType.Between, MobileStyleType.Center, MobileStyleType.Even,
                MobileStyleType.Left, MobileStyleType.NoAutohide, MobileStyleType.NoSticky, MobileStyleType.NoTab,
                MobileStyleType.NoWrap, MobileStyleType.Right, MobileStyleType.Sticky, MobileStyleType.Tab, 
                MobileStyleType.Wide, MobileStyleType.Wrap
            );
        }
        else if (this.isUsingLaunchpad()) {
            excludedStyles.push('mctr', 'mlft', 'mrght', 'mbtwn', 'mevn', 'mstcky', 'mnstcky', 'mntb', 'mnwrp', 'mtb');
        }

        const { mobileStyles } = this.toolbar;
        if (mobileStyles.includes('mlft')) excludedStyles.push('mrght', 'mctr');
        if (mobileStyles.includes('mrght')) excludedStyles.push('mlft', 'mctr');
        if (mobileStyles.includes('mctr')) excludedStyles.push('mlft', 'mrght');
        if (mobileStyles.includes('mbtwn')) excludedStyles.push('mevn');
        if (mobileStyles.includes('mevn')) excludedStyles.push('mbtwn');
        if (mobileStyles.includes('mnwd')) excludedStyles.push('mwd');
        if (mobileStyles.includes('mwd')) excludedStyles.push('mnwd');

        const { defaultStyles } = this.toolbar;
        if (defaultStyles.includes('border')) excludedStyles.push('mbrder');
        if (!defaultStyles.includes('border')) excludedStyles.push('mnbrder');
        if (defaultStyles.includes('button')) excludedStyles.push('mbtn');
        if (defaultStyles.includes('wide')) excludedStyles.push('mwd');

        return excludedStyles;
    }

    /**
     * Checks if the toolbar is being displayed in the Launchpad view.
     * @returns true if the toolbar is being displayed in the Launchpad view, false otherwise.
     */
    isUsingLaunchpad(): boolean {
        const toolbarView = this.ntb.app.workspace.getActiveViewOfType(ItemView);
        return Boolean(
            !(toolbarView instanceof MarkdownView) && toolbarView?.getViewType() === 'empty' 
            && this.ntb.settings.showLaunchpad && this.ntb.settings.emptyViewToolbar
        );
    }

    /**
     * Handles moving items within a list, and deletion, based on click or keyboard event.
     * @param keyEvent KeyboardEvent, if the keyboard is triggering this handler.
     * @param itemArray Array that we're operating on.
     * @param index Number of the item in the list we're moving/deleting.
     * @param action Direction of the move, or "delete".
     */
    async listMoveHandler(
        keyEvent: KeyboardEvent | null, 
        itemArray: ToolbarItemSettings[] | string[],
        index: number, 
        action?: 'up' | 'down' | 'delete'
    ): Promise<void> {
        if (keyEvent) {
            switch (keyEvent.key) {
                case 'Delete':
                case 'Backspace':
                    keyEvent.preventDefault();
                    action = 'delete';
                    break;
                case 'Enter':
                case ' ':
                    keyEvent.preventDefault();
                    break;
                default:
                    return;
            }
        }
        switch (action) {
            case 'delete':
                itemArray.splice(index, 1);
                this.toolbar.updated = new Date().toISOString();
                break;
        }
        await this.ntb.settingsManager.save();
        this.parent.display();
        // move focus to the next chip, if one was deleted by keyboard
        if (keyEvent && action === 'delete') {
            const styleLists = this.parent.contentEl.querySelectorAll('.note-toolbar-setting-item-style');
            const listEl = styleLists[itemArray === this.toolbar.defaultStyles ? 0 : 1];
            const removeButtons = listEl?.querySelectorAll('.extra-setting-button');
            const button = removeButtons?.[Math.min(index, removeButtons.length - 1)];
            if (isInstanceOf(button, HTMLElement)) button.focus();
        }
    }

}