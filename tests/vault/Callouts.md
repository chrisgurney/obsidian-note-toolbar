# Callouts

Each callout below should render as a toolbar in the note, in both editing and reading view. The syntax is documented on the [Note Toolbar Callouts](https://github.com/chrisgurney/obsidian-note-toolbar/wiki/Note-Toolbar-Callouts) wiki page.

A basic callout, with a website, a command, and a note link:

> [!note-toolbar]
> - [Obsidian](https://obsidian.md)
> - [Pin note](<obsidian://note-toolbar?commandid=workspace:toggle-pin>)
> - [[Home]]

The same callout with styles applied:

> [!note-toolbar|border-right-sticky]
> - [Obsidian](https://obsidian.md)
> - [Pin note](<obsidian://note-toolbar?commandid=workspace:toggle-pin>)
> - [[Home]]

Line breaks and separators:

> [!note-toolbar]
> - [Obsidian](https://obsidian.md)
> - <br/>
> - [Wiki](https://github.com/chrisgurney/obsidian-note-toolbar/wiki)
> - <hr/>
> - [[Home]]
