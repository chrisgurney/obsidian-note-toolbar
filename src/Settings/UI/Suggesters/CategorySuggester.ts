import NoteToolbarPlugin from "main";
import { AbstractInputSuggest } from "obsidian";
import { getToolbarCategories } from "Utils/Utils";

export default class CategorySuggester extends AbstractInputSuggest<string> {

    constructor(
        private ntb: NoteToolbarPlugin,
        private inputEl: HTMLInputElement
    ) {
        super(ntb.app, inputEl);
    }

    getSuggestions(inputStr: string): Array<string> {
        return getToolbarCategories(this.ntb.settings.toolbars)
            .filter((category) => category.toLowerCase().includes(inputStr.toLowerCase()));
    }

    renderSuggestion(category: string, el: HTMLElement): void {
        el.setText(category);
    }

    selectSuggestion(category: string): void {
        this.inputEl.value = category;
        this.inputEl.trigger("input");
        this.inputEl.blur();
        this.close();
    }

}
