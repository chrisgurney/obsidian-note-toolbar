import { COMMAND_PREFIX_ITEM, COMMAND_PREFIX_TBAR, DEFAULT_ITEM_SETTINGS, DEFAULT_SETTINGS, ItemType, LocalVar, NONE_TOOLBAR, NONE_TOOLBAR_ID, NoteToolbarSettings, PositionType, t, ToolbarItemSettings, ToolbarSettings } from "Settings/NoteToolbarSettings";
import { confirmWithModal } from "Settings/UI/Modals/ConfirmModal";
import { getDefaultItemIcon, getToolbarCategories, getUUID, isUuid, normalizeToolbarCategory } from "Utils/Utils";
import NoteToolbarPlugin from "main";
import { normalizePath, Notice, Platform } from "obsidian";
import { PLUGIN_VERSION, SETTINGS_VERSION } from "version";
import SettingsMigrator from "./SettingsMigrator";
import ToolbarSettingsModal from "./UI/Modals/ToolbarSettingsModal";
import NoteToolbarSettingTab from "./UI/NoteToolbarSettingTab";
import { getNewToolbarDefaultStyles } from "Utils/Utils";

export default class SettingsManager {

	// set when settings could not be loaded
	// while set, save() asks before overwriting the stored file; overwriteConfirmed records a per-session approval
	private settingsLoadFailed = false;
	private settingsOverwriteConfirmed = false;

	/**
	 * Path of the backup copy made automatically after the most recent
	 * migration failure in this session, or null if no such copy was made.
	 */
	public migrationBackupPath: string | null = null;

	/**
	 * True if an automatic backup was attempted after the most recent
	 * migration failure in this session and that attempt failed.
	 */
	public migrationBackupFailed = false;

	constructor(
		private ntb: NoteToolbarPlugin
	) {}
	
	/**
	 * Adds the given toolbar to the plugin settings.
	 * @param toolbar ToolbarSettings to add.
	 */
	public async addToolbar(toolbar: ToolbarSettings): Promise<void> {
		this.ntb.settings.toolbars.push(toolbar);
		this.ntb.settings.toolbars.sort((a, b) => a.name.localeCompare(b.name));
		await this.save();
	}

	/**
	 * Adds the given item to the given toolbar.
	 * @param toolbar toolbar to add the item to
	 * @param item ToolbarItemSettings to add
	 * @param insertIndex optional index to insert the item at; if too large, the item is added to the end of the toolbar; if not provided, the item is added to the end of the toolbar
	 */
	public async addToolbarItem(
		toolbar: ToolbarSettings,
		items: ToolbarItemSettings | ToolbarItemSettings[],
		insertIndex?: number,
		isEmptyItem = false
	): Promise<void> {
		const itemsToAdd = Array.isArray(items) ? items : [items];
		if (insertIndex !== undefined && insertIndex >= 0) {
			toolbar.items.splice(insertIndex, 0, ...itemsToAdd);
		}
		else {
			toolbar.items.push(...itemsToAdd);
		}
		toolbar.updated = new Date().toISOString();
		await this.save(!isEmptyItem);
	}

	/**
	 * Removes the provided toolbar from settings; does nothing if it does not exist.
	 * @param id UUID of the toolbar to remove.
	 */
	public async deleteToolbar(id: string): Promise<void> {
		const toolbarToDelete = this.ntb.settingsManager.getToolbarById(id);
		if (!toolbarToDelete) return;
		toolbarToDelete.items.forEach((item) => {
			if (item.hasCommand) this.ntb.removeCommand(COMMAND_PREFIX_ITEM + item.uuid);
		});
		this.ntb.removeCommand(COMMAND_PREFIX_TBAR + id);
		this.ntb.ribbon.remove(toolbarToDelete.uuid);
		this.ntb.settings.toolbars = this.ntb.settings.toolbars.filter(tbar => tbar.uuid !== id);
		(['defaultToolbar', 'editorMenuToolbar', 'emptyViewToolbar', 'ribbonToolbar', 'textToolbar', 'webviewerToolbar'] as const).forEach(key => {
			if (this.ntb.settings[key] === id) this.ntb.settings[key] = null;
		});
		await this.ntb.settingsManager.save();
	}

	/** 
	 * Removes the provided item from the toolbar; does nothing if it does not exist.
	 */
	public deleteToolbarItemById(uuid: string): void {
		this.ntb.removeCommand(COMMAND_PREFIX_ITEM + uuid);
		this.ntb.ribbon.remove(uuid);
		for (const toolbar of this.ntb.settings.toolbars) {
			const index = toolbar.items.findIndex(item => item.uuid === uuid);
			if (index !== -1) {
				toolbar.items.splice(index, 1);
				return;
			}
		}
	}

	/**
	 * Duplicates the given toolbar and adds it to the plugin settings.
	 * @param toolbar ToolbarSettings to duplicate.
	 * @returns string UUID of the new toolbar.
	 */
	public async duplicateToolbar(toolbar: ToolbarSettings): Promise<string> {
		this.ntb.debug('duplicateToolbar', toolbar);
		const newToolbar = JSON.parse(JSON.stringify(toolbar)) as ToolbarSettings;
		newToolbar.uuid = getUUID();
		newToolbar.name = this.getUniqueToolbarName(toolbar.name, true);
		newToolbar.updated = new Date().toISOString();
		newToolbar.hasCommand = false;
		newToolbar.items = [];
		newToolbar.defaultItem = null;
		for (const item of toolbar.items) {
			const dupeItem = await this.duplicateToolbarItem(newToolbar, item);
			if (item.uuid === toolbar.defaultItem) newToolbar.defaultItem = dupeItem.uuid;
		}
		this.ntb.debug('duplicateToolbar: duplicated', newToolbar);
		await this.addToolbar(newToolbar);
		return newToolbar.uuid;
	}

	/**
	 * Duplicates the given toolbar item, and adds it to the given toolbar.
	 * @param toolbar ToolbarSettings to duplicate the item within.
	 * @param item ToolbarItemSettings to duplicate.
	 * @param insertIndex optional index to insert the new item at; if not provided, the item is added to the end of the toolbar.
	 * @returns the new item.
	 */
	public async duplicateToolbarItem(toolbar: ToolbarSettings, item: ToolbarItemSettings, insertIndex?: number): Promise<ToolbarItemSettings> {
		const dupeItem = JSON.parse(JSON.stringify(item)) as ToolbarItemSettings;
		const isEmptyItem = item.uuid === 'NEW_ITEM';
		dupeItem.hasCommand = false;
		dupeItem.inGallery = false;
		dupeItem.uuid = getUUID();
		await this.addToolbarItem(toolbar, dupeItem, insertIndex, isEmptyItem);
		return dupeItem;
	}

	/**
	 * Gets the settings for the toolbar in the current view.
	 * @returns ToolbarSettings for the current toolbar, or undefined if it doesn't exist.
	 */
	getCurrentToolbar(): ToolbarSettings | undefined {
		const noteToolbarEl = this.ntb.el.getToolbarEl();
		// TODO: return replaced toolbar if set?
		const noteToolbarSettings = noteToolbarEl ? this.getToolbarById(noteToolbarEl?.id) : undefined;
		return noteToolbarSettings;
	}

	/**
	 * Returns an item with default settings, for the provided item type.
	 * @param itemType ItemType to get default settings for; defaults to Command.
	 * @returns ToolbarItemSettings
	 */
	getDefaultItem(itemType: ItemType = ItemType.Command): ToolbarItemSettings {
		const item: ToolbarItemSettings = JSON.parse(JSON.stringify(DEFAULT_ITEM_SETTINGS)) as ToolbarItemSettings;
		item.linkAttr.type = itemType;
		// new items start with their type's default icon
		item.icon = getDefaultItemIcon(itemType);
		item.uuid = getUUID();
		return item;
	}

	/**
	 * Gets the toolbar from settings, using the provided value, checking both names and UUIDs.
	 */
	public getToolbar(nameOrUuid: string | null): ToolbarSettings | undefined {
		if (!nameOrUuid) return undefined;
		const isValidUuid = isUuid(nameOrUuid);
		return this.ntb.settings.toolbars.find(tbar => 
			isValidUuid ? tbar.uuid === nameOrUuid : tbar.name.toLowerCase() === nameOrUuid.toLowerCase()
		);
	}

	/**
	 * Gets toolbar from settings, using the provided UUID.
	 * @param id UUID of toolbar to get settings for.
	 * @returns ToolbarSettings for the provided matched toolbar ID, undefined otherwise.
	 */
	public getToolbarById(uuid: string | null): ToolbarSettings | undefined {
		if (uuid === NONE_TOOLBAR_ID) return { ...NONE_TOOLBAR };
		return uuid ? this.ntb.settings.toolbars.find(tbar => tbar.uuid === uuid) : undefined;
	}

	/**
	 * Gets toolbar from settings, using the provided name.
	 * @param name Name of toolbar to get settings for (case-insensitive).
	 * @returns ToolbarSettings for the provided matched toolbar name, undefined otherwise.
	 */
	public getToolbarByName(name: string | null): ToolbarSettings | undefined {
		return name ? this.ntb.settings.toolbars.find(tbar => tbar.name.toLowerCase() === name.toLowerCase()) : undefined;
	}

	/**
	 * Gets toolbar item from settings, using the provided UUID.
	 * @param id UUID of toolbar item to get settings for.
	 * @returns ToolbarItemSettings for the provided matched item ID, undefined otherwise.
	 */
	public getToolbarItemById(uuid: string | null): ToolbarItemSettings | undefined {
		if (!uuid) return undefined;
		for (const toolbar of this.ntb.settings.toolbars) {
			const item = toolbar.items.find((item: ToolbarItemSettings) => item.uuid === uuid);
			if (item) {
				return item;
			}
		}
		return undefined;
	}

	/**
	 * Gets toolbar from settings, using the provided item UUID.
	 * @param id UUID of toolbar item to get toolbar settings for.
	 * @returns ToolbarSettings for the provided matched item ID, undefined otherwise.
	 */
	public getToolbarByItemId(uuid: string | null): ToolbarSettings | undefined {
		if (!uuid) return undefined;
		for (const toolbar of this.ntb.settings.toolbars) {
			const item = toolbar.items.find((item: ToolbarItemSettings) => item.uuid === uuid);
			if (item) {
				return toolbar;
			}
		}
		return undefined;
	}

	/**
	 * Gets the name of the toolbar based on its UUID.
	 * @param uuid 
	 * @returns Name of the toolbar; empty string otherwise.
	 */
	public getToolbarName(uuid: string): string {
		const toolbarName = this.ntb.settings.toolbars.find(tbar => tbar.uuid === uuid)?.name;
		return toolbarName ? toolbarName : "";
	}

	/**
	 * Gets the current position of the toolbar based on the provided settings.
	 * @param ToolbarSettings to check for a position.
	 * @returns PositionType | undefined
	 */
	public getToolbarPosition(settings: ToolbarSettings): PositionType | undefined {
		let currentPosition: PositionType | undefined;
		if (Platform.isDesktop) {
			currentPosition = settings.position.desktop?.allViews?.position;
		}
		else if (Platform.isMobile) {
			currentPosition = settings.position.mobile?.allViews?.position;
		}
		return currentPosition;
	}

	/**
	 * Gets a unique name for a new toolbar copy, using the provided name.
	 * @param name name of the toolbar to generate a unique copy name for
	 * @param isCopy true if this is a copy, appending word "copy"; false otherwise
	 * @returns unique toolbar name
	 */
	public getUniqueToolbarName(name: string, isCopy: boolean): string {
		let uniqueName = name;
		let counter = 1;
	
		const existingNames = this.ntb.settings.toolbars.map(toolbar => toolbar.name);
	
		while (existingNames.includes(uniqueName)) {
			uniqueName = `${name}`;
			uniqueName += isCopy ? ` ${t('setting.toolbars.duplicated-tbar-suffix')}` : '';
			uniqueName += (counter > 1) ? ` ${counter}` : '';
			counter++;
		}
	
		return uniqueName;
	}

	/**
	 * Safely loads a recent files/items/toolbars list from local storage.
	 * @param localVar the list to load (`recentFiles`, `recentItems`, `recentToolbars`)
	 * @returns list or empty array
	 */
	public loadRecentList(localVar: LocalVar.RecentFiles | LocalVar.RecentItems | LocalVar.RecentToolbars): string[] {
        let recentList: string[] = [];
        try {
            recentList = (JSON.parse(this.ntb.app.loadLocalStorage(localVar) as string || '[]') as string[]);
        }
        catch (error) {
            // local storage value is corrupt (won't parse)
            this.ntb.warn(`Error loading ${localVar} from local storage; clearing.`, error);
			// clear the value if it's problematic
            this.ntb.app.saveLocalStorage(localVar, null);
        }
		return recentList;
	}

	/**
	 * Moves the given toolbar item to the given toolbar.
	 * @param item ToolbarItemSettings to move.
	 * @param toToolbar ToolbarSettings to move the item to.
	 * @param insertIndex optional index to insert the moved item at; if not provided, the item is added to the end of the toolbar.
	 */
	public async moveToolbarItem(item: ToolbarItemSettings, toToolbar: ToolbarSettings, insertIndex?: number): Promise<void> {
		const fromToolbar = this.getToolbarByItemId(item.uuid);
		if (!fromToolbar) return;
		fromToolbar.items.remove(item);
		fromToolbar.updated = new Date().toISOString();
		await this.addToolbarItem(toToolbar, item, insertIndex);
	}

	/**
	 * Creates a new toolbar with default settings, with an optional name.
	 * @param name name of the toolbar
	 * @returns ToolbarSettings for the new toolbar
	 */
	public async newToolbar(
		name: string = t('setting.toolbars.new-tbar-name'),
		description?: string, 
		icon?: string,
		category?: string
	): Promise<ToolbarSettings> {
		const newToolbar = {
			uuid: getUUID(),
			category: category ? normalizeToolbarCategory(category, getToolbarCategories(this.ntb.settings.toolbars)) : undefined,
			commandPosition: PositionType.Floating,
			customClasses: "",
			defaultItem: null,
			defaultStyles: getNewToolbarDefaultStyles(),
			description: description ?? '',
			hasCommand: false,
			icon: icon ?? '',
			items: [],
			mobileStyles: [],
			name: name ? this.getUniqueToolbarName(name, false) : '',
			position: { 
				desktop: { allViews: { position: 'props' } }, 
				mobile: { allViews: { position: 'props' } }, 
				tablet: { allViews: { position: 'props' } } },
			updated: new Date().toISOString(),
		} as ToolbarSettings;
		await this.addToolbar(newToolbar);
		return newToolbar;
	}

	/** Updates a toolbar's identity fields and their side effects. */
	public async updateToolbarIdentity(
		toolbar: ToolbarSettings,
		identity: { name?: string, description?: string, icon?: string, category?: string }
	): Promise<void> {
		if (identity.name !== undefined) {
			toolbar.name = identity.name;
			this.ntb.settings.toolbars.sort((a, b) => a.name.localeCompare(b.name));
			if (toolbar.hasCommand) this.ntb.commands.updateToolbarCommand(toolbar, false);
		}
		if (identity.description !== undefined) toolbar.description = identity.description;
		if (identity.icon !== undefined) {
			toolbar.icon = identity.icon;
			const ribbonItem = this.ntb.ribbon.get(toolbar.uuid);
			if (ribbonItem !== undefined) {
				this.ntb.ribbon.update({ ...ribbonItem, icon: toolbar.icon || this.ntb.settings.icon } as typeof ribbonItem);
			}
		}
		if ('category' in identity) {
			toolbar.category = normalizeToolbarCategory(
				identity.category ?? '', getToolbarCategories(this.ntb.settings.toolbars));
		}
		toolbar.updated = new Date().toISOString();
		await this.save();
	}

	/**
	 * Opens the toolbar settings modal for the provided toolbar.
	 * @param toolbar ToolbarSettings to open
	 * @param parent provide the NoteToolbarSettingTab if coming from settings UI; null if coming from editor 
	 * @param isFromCommand if using command to create toolbar, set `true` to prompt user to set note property; default is `false`
	 * @param isNew if the toolbar was just created, set `true` to start with the identity fields expanded; default is `false`
	 */
    public openToolbarSettings(
		toolbar: ToolbarSettings, 
		parent: NoteToolbarSettingTab | null | undefined = null, 
		isFromCommand = false,
		isNew = false
	) {
        const modal = new ToolbarSettingsModal(this.ntb.app, this.ntb, parent, toolbar, isFromCommand, isNew);
		modal.setTitle( toolbar.name 
			? t('setting.title-edit-toolbar', { toolbar: toolbar.name, interpolation: { escapeValue: false } }) 
			: t('setting.title-edit-toolbar_none'));
        modal.open();
    }

	/**
	 * Transforms items from the Gallery into types that can be handled by the toolbar.
	 * @param item ToolbarItemSettings to update
	 * @returns true if the item is resolved, false otherwise
	 */
	async resolveGalleryItem(item: ToolbarItemSettings): Promise<boolean> {

		if (!item.linkAttr?.type) {
			this.ntb.error(t('gallery.error-missing-item-type'));
			return false;
		}

		switch (item.linkAttr.type) {
			case ItemType.JavaScript: {
				if (item.scriptConfig?.expression) {
					item.scriptConfig.pluginFunction = 'evaluate';
					return true;
				}
				break;
			}
			case ItemType.Plugin: {
				const pluginType = await this.resolvePluginType(item);
				return pluginType ? true : false;
			}
			default:
				return true;
		}

		// should not reach this point
		return false;

	}

	/**
	 * Transforms "plugin" type items from the Gallery into types that can be handled by the toolbar.
	 * Prompts user if there's more than one enabled plugin available.
	 * Reports errors if the plugin's not supported, chosen plugin's not enabled, or the proper parameters aren't provided.
	 * @param item ToolbarItemSettings to update
	 * @returns a supported ItemType, or undefined
	 */
	async resolvePluginType(item: ToolbarItemSettings): Promise<ItemType | undefined> {

		let pluginType: ItemType | undefined;

		if (item.plugin && item.scriptConfig?.expression) {
			const plugins = Array.isArray(item.plugin) ? item.plugin : [item.plugin];
			
			if (plugins.length === 1) {
				pluginType = plugins[0] as ItemType;
			}
			else {
				const pluginNames = plugins.map(p => {
					const name = t(`plugin.${p}`);
					if (!name) return; // ignore plugins that aren't supported
					const isEnabled = !!this.ntb.adapters.getAdapterForItemType(p as ItemType);
					return isEnabled 
						? t('gallery.select-plugin-suggestion', { plugin: name }) 
						: t('gallery.select-plugin-suggestion-not-enabled', { plugin: name });
				}).filter((n): n is string => n !== undefined);
				pluginType = await this.ntb.api.suggester(pluginNames, plugins, {
					class: 'note-toolbar-setting-mini-dialog',
					placeholder: t('gallery.select-plugin-placeholder')
				}) as ItemType | undefined;
				if (!pluginType) {
					return undefined;
				}
			}

			if (pluginType) {
				item.linkAttr.type = pluginType;
				if (item.scriptConfig) {
					// set appropriate plugin function to execute the script
					switch (item.linkAttr.type) {
						case ItemType.Dataview:
							item.scriptConfig.pluginFunction = 'executeJs';
							break;
						case ItemType.JsEngine:
							item.scriptConfig.pluginFunction = 'evaluate';
							break;
						case ItemType.Templater:
							item.scriptConfig.pluginFunction = 'parseTemplate';
							break;
					}
				}
			}
			else {
				this.ntb.error(t('gallery.error-invalid-plugin'));
				return undefined;
			}
		}
		else {
			this.ntb.error(t('gallery.error-missing-property'));
			return undefined;
		}

		return pluginType;

	}

	async updatePosition(toolbarSettings: ToolbarSettings | undefined, newPosition: PositionType) {
		if (toolbarSettings?.position) {
			if (Platform.isDesktop) toolbarSettings.position.desktop = { allViews: { position: newPosition } }
				else toolbarSettings.position.mobile = { allViews: { position: newPosition } };
			toolbarSettings.updated = new Date().toISOString();
			await this.save();
		}
	}

	/**
	 * Updates one of the recent_ settings, maintaining a maximum size of 10.
	 * @param list the list to update (`recentFiles`, `recentItems`, `recentToolbars`)
	 * @param value value to update the list with
	 */
	updateRecentList(
		localVar: LocalVar.RecentFiles | LocalVar.RecentItems | LocalVar.RecentToolbars,
		value: string
	): void {
		const MAX_SIZE = 10;
		let list: string[] = [];
		try {
			list = JSON.parse(this.ntb.app.loadLocalStorage(localVar) as string || '[]') as string[];
		} 
		catch (error) {
			// ignore corrupted local storage
			this.ntb.warn(`Error loading ${localVar} from local storage; clearing.`, error);
			// restart from an empty list below
		}
		const i = list.indexOf(value);
		if (i !== -1) list.splice(i, 1); // remove if it already exists
		list.unshift(value); // add to top
		if (list.length > MAX_SIZE) list.pop(); // remove oldest
		this.ntb.app.saveLocalStorage(localVar, JSON.stringify(list));
	}

	/*************************************************************************
	 * SAVE / LOAD / MIGRATION
	 *************************************************************************/

	/**
	 * Loads settings, and migrates from old versions if needed.
	 * 
	 * 1. Update SETTINGS_VERSION in NoteToolbarSettings.
	 * 2. Add MIGRATION block below.
	 * 
	 * Credit to Fevol on Discord for the sample code to migrate.
	 * @link https://discord.com/channels/686053708261228577/840286264964022302/1213507979782127707
	 */
	async load(): Promise<void> {

		this.migrationBackupPath = null;
		this.migrationBackupFailed = false;

		let loaded_settings: NoteToolbarSettings | null = null;
		try {
			loaded_settings = await this.ntb.loadData() as NoteToolbarSettings;
		}
		catch (error) {
			// could not read the stored settings at all; fall back to defaults below, without overwriting what's on disk;
			// using console.error, as ntb.error isn't guaranteed to exist yet
			this.settingsLoadFailed = true;
			console.error('Note Toolbar: failed to load settings; starting with defaults.', error);
			// warn now, before anything can save: a later save would persist these defaults over the stored settings
			new Notice(t('setting.error-load-failed'), 10000).containerEl.addClass('mod-warning');
		}

		if (loaded_settings !== null && (typeof loaded_settings !== 'object' || Array.isArray(loaded_settings))) {
			this.settingsLoadFailed = true;
			console.error('Note Toolbar: stored settings could not be loaded; starting with defaults.', loaded_settings);
			new Notice(t('setting.error-load-failed'), 10000).containerEl.addClass('mod-warning');
			loaded_settings = null;
		}
		this.ntb.settings = Object.assign({}, DEFAULT_SETTINGS, loaded_settings);
		
		// initialize debugging based on user preference
		this.ntb.toggleDebugging();
		this.ntb.debug(`Note Toolbar ${PLUGIN_VERSION}: loading with settings:`, loaded_settings);
	
		const old_version = loaded_settings?.version;

		// if we actually have existing settings for this plugin, and the old version does not match the current...
		if (loaded_settings && (old_version !== SETTINGS_VERSION)) {
			this.ntb.debug("SettingsManager: versions do not match: data.json: ", old_version, " !== latest: ", SETTINGS_VERSION);
			try {
				const migrator = new SettingsMigrator(this.ntb);
				migrator.run(loaded_settings, loaded_settings.version);
			}
			catch (error) {
				// a failed migration must not stop the plugin from loading, or destroy the user's settings:
				// keep the settings as loaded (the migrator only stamps the new version once it completes),
				// and don't save here, so the stored settings are left untouched for the next attempt
				this.ntb.error('Note Toolbar: failed to migrate settings from version ' + old_version + '; continuing with settings as loaded.', error);
				// back up the stored settings automatically, without asking the user, so a later
				// save cannot be the first thing that overwrites the failing file
				try {
					this.migrationBackupPath = await this.findOrCreateMigrationBackup();
				}
				catch (backupError) {
					this.migrationBackupFailed = true;
					this.ntb.error('Note Toolbar: failed to back up settings automatically after migration failure.', backupError);
				}
				if (this.migrationBackupPath) {
					new Notice(t('setting.error-migration-failed', { path: this.migrationBackupPath }), 10000).containerEl.addClass('mod-warning');
				}
				else {
					new Notice(t('setting.error-migration-failed-backup-failed'), 10000).containerEl.addClass('mod-warning');
				}
				return;
			}
			// don't render the initial toolbar, as managers + helpers may not be initialized yet
			try {
				await this.save(false);
			}
			catch (error) {
				// a failed save must not stop the plugin from loading: the migrated
				// settings are kept in memory, and migration will retry on the next load
				// (the version on disk is still the old one)
				this.ntb.error('Note Toolbar: failed to save migrated settings.', error);
				new Notice(t('setting.error-migration-save-failed'), 10000).containerEl.addClass('mod-warning');
			}
		}

	}

	/**
	 * Saves settings.
	 */
	async save(renderToolbar: boolean = true): Promise<void> {
		// if settings did not load from disk, confirm before overwriting the stored file
		if (this.settingsLoadFailed && !this.settingsOverwriteConfirmed) {
			const confirmed = await confirmWithModal(this.ntb.app, {
				title: t('setting.confirm-overwrite-title'),
				questionLabel: t('setting.confirm-overwrite-question'),
				approveLabel: t('setting.confirm-overwrite-approve'),
				denyLabel: t('setting.confirm-overwrite-deny'),
				warning: true,
			});
			if (confirmed) {
				this.settingsOverwriteConfirmed = true;
			}
			else {
				// the user chose not to save: skip both the write and the re-render
				new Notice(t('setting.save-cancelled-notice'), 10000).containerEl.addClass('mod-warning');
				return;
			}
		}
		await this.ntb.saveData(this.ntb.settings);

		if (renderToolbar) {
			this.ntb.render.removeActive();
			await this.ntb.render.renderForView();

			// apply the configured phone navbar visibility, even when no toolbar renders
			this.ntb.render.updatePhoneNavbarVisibility();
		}

		this.ntb.debug("SETTINGS SAVED: " + new Date().getTime());
	}

	/**
	 * Returns a backup copy of the stored settings file for a failed migration,
	 * creating one only if no identical copy already exists.
	 * @returns the vault path of the existing or new backup copy
	 */
	private async findOrCreateMigrationBackup(): Promise<string> {
		const adapter = this.ntb.app.vault.adapter;
		const pluginFolder = this.ntb.manifest.dir ?? `${this.ntb.app.vault.configDir}/plugins/${this.ntb.manifest.id}`;
		const dataFilePath = normalizePath(`${pluginFolder}/data.json`);
		if (!(await adapter.exists(dataFilePath))) {
			throw new Error('Note Toolbar settings file was not found.');
		}
		const backupFolder = 'Note Toolbar Backups';
		try {
			const data = await adapter.read(dataFilePath);
			const listing = await adapter.list(backupFolder);
			for (const file of listing.files) {
				if (!file.includes('note-toolbar-settings-') || !file.endsWith('.json')) continue;
				const backupFilePath = file.startsWith(`${backupFolder}/`) ? file : `${backupFolder}/${file}`;
				try {
					if ((await adapter.read(backupFilePath)) === data) return backupFilePath;
				}
				catch {
					continue;
				}
			}
		}
		catch {
			// fall through to a fresh copy below
		}
		return await this.exportSettings();
	}

	/**
	 * Copies the plugin's settings file (data.json), exactly as it is on disk, into the vault, 
	 * so it can be attached to a support report or restored manually. 
	 * Current settings are NOT saved first, so the copy captures the stored file as-is.
	 * Used by the settings UI, and exposed to scripts as `ntb.exportSettings()`.
	 * @param filename optional file name, or vault-relative path, for the copy.
	 * A name without a folder is placed in the default backups folder, and `.json` is added if 
	 * no extension is provided. If omitted, a timestamped name in the default backups folder is used.
	 * An existing file is never overwritten: a number is appended to the name instead.
	 * @returns the vault path of the backup copy
	 */
	public async exportSettings(filename?: string): Promise<string> {

		const adapter = this.ntb.app.vault.adapter;

		const pluginFolder = this.ntb.manifest.dir ?? `${this.ntb.app.vault.configDir}/plugins/${this.ntb.manifest.id}`;
		const dataFilePath = normalizePath(`${pluginFolder}/data.json`);
		if (!(await adapter.exists(dataFilePath))) {
			throw new Error('Note Toolbar settings file was not found.');
		}

		const backupFolder = 'Note Toolbar Backups';
		let backupPath: string;
		const requestedName = filename?.trim();
		if (requestedName) {
			const normalized = normalizePath(requestedName);
			if (normalized.split('/').some(part => part === '..')) {
				throw new Error('Note Toolbar backup filename must be a path inside the vault.');
			}
			const withExtension = normalized.toLowerCase().endsWith('.json') ? normalized : `${normalized}.json`;
			backupPath = withExtension.includes('/') ? withExtension : `${backupFolder}/${withExtension}`;
		}
		else {
			const timestamp = new Date().toISOString().replace('T', '-').replace(/[:.]/g, '-');
			backupPath = `${backupFolder}/note-toolbar-settings-${timestamp}.json`;
		}

		// create the folder the copy is going into, if it doesn't exist yet
		const targetFolder = backupPath.split('/').slice(0, -1).join('/');
		if (targetFolder) {
			let currentPath = '';
			for (const part of targetFolder.split('/')) {
				currentPath = currentPath ? `${currentPath}/${part}` : part;
				const stat = await adapter.stat(currentPath);
				if (stat?.type === 'file') {
					throw new Error(`Note Toolbar backup folder cannot be created because ${currentPath} is a file.`);
				}
				if (!stat) await adapter.mkdir(currentPath);
			}
		}

		// never overwrite an existing file
		const fileBase = backupPath.slice(0, -'.json'.length);
		let uniquePath = backupPath;
		let copyNumber = 2;
		while (await adapter.exists(uniquePath)) {
			uniquePath = `${fileBase}-${copyNumber}.json`;
			copyNumber++;
		}

		await adapter.copy(dataFilePath, uniquePath);
		return uniquePath;

	}

}