import { App, ButtonComponent, Component, MarkdownRenderer, Modal } from "obsidian";

interface UiSettings {
    title: string,
    questionLabel?: DocumentFragment | string,
    /** Shown in small type under the confirmation question. */
    notes?: DocumentFragment | string,
    approveLabel: string,
    denyLabel: string,
    /** If true, uses the warning button. */
    warning?: boolean,
    /** If true, styles the prompt as a Gallery prompt. */
    isGalleryPrompt?: boolean
};

export async function confirmWithModal(app: App, uiSettings: UiSettings): Promise<boolean> {
    return new Promise((resolve) => {
        const modal = new ConfirmModal(app, uiSettings);
        modal.onClose = () => {
            resolve(modal.isConfirmed);
        };
        modal.open();
    });
}

export default class ConfirmModal extends Modal {

    public isConfirmed: boolean = false;
    public uiSettings: UiSettings;

	constructor(public app: App, uiSettings: UiSettings) {
        super(app);
        this.modalEl.addClass('note-toolbar-setting-confirm-dialog', 'note-toolbar-setting-mini-dialog');
        if (uiSettings.isGalleryPrompt) this.modalEl.addClass('note-toolbar-gallery-prompt');
        this.uiSettings = uiSettings;
    }

    async onOpen() {
        await this.display();
    }

    async display() {
            
        this.modalEl.addClass('note-toolbar-setting-modal-container');
        this.setTitle(this.uiSettings.title);

        if (this.uiSettings.questionLabel) {
            const questionEl = this.contentEl.createDiv();
            const component = new Component();
            component.load();
            try {
                if (this.uiSettings.questionLabel instanceof DocumentFragment) {
                    questionEl.append(this.uiSettings.questionLabel);
                }
                else {
                    await MarkdownRenderer.render(this.app, this.uiSettings.questionLabel, questionEl, '/', component);
                }
            }
            finally {
                component.unload();
            }
        }

        if (this.uiSettings.notes) {
            const notesEl = this.contentEl.createDiv();
            notesEl.addClass('note-toolbar-setting-confirm-dialog-note');
            const component = new Component();
            component.load();
            try {
                if (this.uiSettings.notes instanceof DocumentFragment) {
                    notesEl.append(this.uiSettings.notes);
                }
                else {
                    await MarkdownRenderer.render(this.app, this.uiSettings.notes, notesEl, '/', component);
                }
            }
            finally {
                component.unload();
            }
        }

        const btnContainerEl = this.contentEl.createDiv();
        btnContainerEl.addClass('note-toolbar-setting-confirm-dialog-buttons');

        new ButtonComponent(btnContainerEl)
            .setButtonText(this.uiSettings.denyLabel)
            .onClick(() => {
                this.close();
            });

        const confirmBtn = new ButtonComponent(btnContainerEl)
            .setButtonText(this.uiSettings.approveLabel)
            .onClick(() => {
                this.isConfirmed = true;
                this.close();
            });

        if (this.uiSettings.warning) {
            // using custom class instead of setWarning() as it's deprecated 
            confirmBtn.setClass('note-toolbar-setting-button-destructive');
        }
        else confirmBtn.setCta();

    }

}