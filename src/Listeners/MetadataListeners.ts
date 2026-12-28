import NoteToolbarPlugin from "main";
import { TFile, CachedMetadata, debounce, ItemView, Notice, FrontMatterCache } from "obsidian";
import { t } from "Settings/NoteToolbarSettings";
import { isSamePropertyName } from "Utils/Utils";


export default class WorkspaceListeners {

	// track the last used file and property, to prompt if Note Toolbar property references unknown toolbar
	lastFileOpenedOnCacheChange!: TFile | null;
	lastNtbPropValue: string | undefined;

    constructor(
        private ntb: NoteToolbarPlugin
    ) {}

	register() {
		this.ntb.registerEvent(this.ntb.app.metadataCache.on('changed', this.onMetadataChange));
	}

	/**
	 * On changes to metadata, trigger the checks and rendering of a toolbar if necessary.
	 * @param file TFile in which metadata changed.
	 * @param data note content on change (not used).
	 * @param cache CachedMetadata, from which we look at the frontmatter.
	 */
	onMetadataChange = (file: TFile, _data: string, cache: CachedMetadata) => {
		const activeFile = this.ntb.app.workspace.getActiveFile();
		// if the active file is the one that changed,
		// and the file was modified after it was created (fix for a duplicate toolbar on Create new note)
		if (activeFile === file && (file.stat.mtime > file.stat.ctime)) {
			// this.ntb.debug('--- METADATA-CHANGE --- ', file.name);
			this.debouncedRenderToolbar(file, cache.frontmatter);
		}
	};

	/**
	 * Renders the appropriate toolbar for the provided frontmatter, if necessary.
	 * @param file TFile in which metadata cahnged.
	 * @param cachedFrontmatter FrontMatterCache
	 */
	async renderToolbar(file: TFile, cachedFrontmatter: FrontMatterCache | undefined) {
		// FIXME: should this instead update all visible toolbars?
		const toolbarView = this.ntb.app.workspace.getActiveViewOfType(ItemView) ?? undefined;
		await this.ntb.render.checkAndRender(file, cachedFrontmatter, toolbarView);

		// prompt to create a toolbar if it doesn't exist in the Note Toolbar property
		const ntbPropValue = this.ntb.rules.getToolbarNameFromProps(cachedFrontmatter);
		if (ntbPropValue && !isSamePropertyName(this.ntb.settings.toolbarProp, 'tags')) {
			// make sure just the relevant property changed in the open file
			if (this.lastFileOpenedOnCacheChange !== file) this.lastNtbPropValue = undefined;
			const ignoreToolbar = ntbPropValue.includes('none') ? true : false;
			if (ntbPropValue !== this.lastNtbPropValue) {
				const matchingToolbar = ignoreToolbar ? undefined : this.ntb.settingsManager.getToolbar(ntbPropValue);
				if (!matchingToolbar && !ignoreToolbar) {
					const notice = new Notice(t('notice.warning-no-matching-toolbar', { toolbar: ntbPropValue }), 7500);
					notice.messageEl.addClass('note-toolbar-notice-pointer');
					this.ntb.registerDomEvent(notice.messageEl, 'click', async () => {
						const newToolbar = await this.ntb.settingsManager.newToolbar(ntbPropValue);
						this.ntb.settingsManager.openToolbarSettings(newToolbar);
					});
				}
			}
		}
		// track current state to look for future Note Toolbar property changes
		this.lastNtbPropValue = ntbPropValue;
		this.lastFileOpenedOnCacheChange = file;
	}

	private debouncedRenderToolbar = debounce(async (file: TFile, frontmatter: FrontMatterCache | undefined) => {
		try {
			await this.renderToolbar(file, frontmatter);
		}
		catch (error) {
			// this runs fire-and-forget from a metadata event, so catch here to keep a
			// render failure from surfacing as an unhandled promise rejection
			this.ntb.error('Note Toolbar: error rendering toolbar on metadata change.', error);
		}
	}, 300);

}