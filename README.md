# Mention tooltip

A DeepSeek Harness bundle that shows the full text of an `@` suggestion row the
menu had to clip.

The composer's `@` menu gives a row's name 40% of the row and ellipsizes the
rest, so a long file name stays unreadable however wide the window is — and the
right sidebar narrows it further. Rest the pointer on such a row and the complete
text appears on that row's own line, just past the ellipsis.

## What it does

- Only a row whose text is really clipped reacts; every other row looks
  untouched.
- Only the parts the menu cut are repeated — a hidden file name, a hidden
  folder, or both — so the note usually stays one line and never repeats what is
  already on screen.
- The note sits inside the hovered row, so the rows above and below stay
  readable. It wraps within the row instead of growing past it.
- It follows the app theme, takes no pointer events, and closes on pointer-out,
  click, typing, or a row that moves.

## Install

The package is published as **`@xiaozou-wine/mention-tooltip`**.

From the Web GUI: **Plugins → Add plugin**, enter
`@xiaozou-wine/mention-tooltip`, then enable the plugin.

From a terminal:

```bash
dsh plugin --profile web add @xiaozou-wine/mention-tooltip
```

The bundle adds its own row and needs no configuration. To place the row by
hand in the profile's `cordis.patch.yml`:

```yaml
- id: mention-tooltip
  name: '@xiaozou-wine/mention-tooltip'
```

## How it decides

On `pointerover` the plugin measures the row's own text parts — the ones whose
computed `text-overflow` is `ellipsis` — and compares `scrollWidth` with
`clientWidth`. A part that is really clipped makes the note appear after a
180 ms rest.

Scrolling only matters when it can move the row. A transcript scrolling under a
streaming reply is ignored, so the note cannot blink per token; a menu that
really scrolls asks the note to follow the row under the pointer.

## Limits

- Only the trigger menu is covered. Truncated text elsewhere — session titles,
  chips, file trees — is left alone.
- The note repeats text that is already the row's accessible name, so it is
  marked `aria-hidden` and adds no screen-reader noise.

## License

MIT
