/**
 * Browser half: the full text of a suggestion row the menu had to clip.
 *
 * The `@` menu gives a row's name 40% of the row and ellipsizes the rest, so a
 * long file name stays unreadable however wide the composer is — opening the
 * right sidebar only makes it worse. The rows belong to the trigger menu, not to
 * this bundle, so nothing is re-rendered here: when the pointer enters a row this
 * module measures the row's own text parts and, while any of them is clipped,
 * writes the complete text on the row's own line, right after the clipped text.
 * A row whose text fits is left untouched, and the tooltip never takes pointer
 * events.
 */
window.__ModuleLoader__.load({
  id: '@xiaozou-wine/mention-tooltip',
  factory() {
    /** Class of the tooltip node; a stale instance's nodes carry it too. */
    const TIP_CLASS = 'dsh-mention-tooltip'

    /** One suggestion row, and the list that owns it. */
    const ROW_SELECTOR = '[role="option"]'
    const LIST_SELECTOR = '[role="listbox"]'

    /** How long the pointer must rest on a row before the tooltip appears. */
    const HOVER_DELAY_MS = 180

    /** How long the menu must stand still before the tooltip follows a scroll. */
    const SCROLL_IDLE_MS = 120

    /** Space between the tooltip and the text it completes, and window edges. */
    const GAP = 6
    const EDGE = 8

    /** Widest the tooltip may grow, and the width worth wrapping at least. */
    const MAX_WIDTH = 460
    const MIN_WIDTH = 160

    /** Tooltip styling; every colour is a theme alias, so both themes read well. */
    const CSS = `
.dsh-mention-tooltip {
  position: fixed;
  z-index: 3000;
  box-sizing: border-box;
  display: none;
  max-width: min(460px, calc(100vw - 16px));
  padding: 5px 9px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-tooltip-bg, #212123);
  box-shadow: var(--dsw-elevation-prominent, 0 8px 24px rgba(0, 0, 0, 0.15));
  color: var(--dsw-alias-toast-label, #fff);
  font-family: var(--dsw-font-family, inherit);
  font-size: 12px;
  line-height: 17px;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.dsh-mention-tooltip[data-open='true'] { display: block; }
.dsh-mention-tooltip > span { display: block; }
.dsh-mention-tooltip > span[data-muted='true'] { margin-top: 1px; opacity: 0.72; }
`

    /**
     * The suggestion row a node belongs to.
     * @param node - any node inside the menu, or null.
     * @returns the row, or undefined when the node is elsewhere.
     */
    function rowOf(node) {
      if (node === null || typeof node !== 'object') return undefined
      if (typeof node.closest !== 'function') return undefined
      const row = node.closest(ROW_SELECTOR)
      if (row === null || row.closest(LIST_SELECTOR) === null) return undefined
      return row
    }

    /**
     * The row's own text parts in document order, each flagged when the row's
     * stylesheet actually clipped it and carrying the box the pointer sees.
     *
     * Only an `ellipsis` part is clipped on purpose, and only a block-level one
     * reports a usable `clientWidth`; an inline part therefore never counts as
     * clipped even when its text overflows.
     * @param row - one suggestion row.
     * @returns the parts, possibly empty.
     */
    function textParts(row) {
      const parts = []
      for (const element of row.querySelectorAll('span')) {
        if (window.getComputedStyle(element).textOverflow !== 'ellipsis') continue
        const text = String(element.textContent ?? '').trim()
        if (text === '') continue
        parts.push({
          text,
          clipped: element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1,
          rect: element.getBoundingClientRect(),
        })
      }
      return parts
    }

    /** Keep a value inside a range, tolerating a window smaller than the tooltip. */
    function clamp(value, min, max) {
      return Math.max(min, Math.min(value, Math.max(min, max)))
    }

    /**
     * Put the tooltip on the row's own line, just past the text that was cut, so
     * the row above stays readable; it wraps inside the row before it may grow
     * past it, and both axes stay inside the window.
     * @param tip - the tooltip node, already open and laid out.
     * @param row - the row the pointer is over.
     * @param anchor - the box of the row's first text part, when it has one.
     */
    function place(tip, row, anchor) {
      const rowRect = row.getBoundingClientRect()
      const origin = anchor === undefined ? rowRect.left + EDGE : anchor.right + GAP
      const width = window.innerWidth
      const height = window.innerHeight
      // Wrap within the row first; keep a readable width when the row is narrow.
      const room = rowRect.right - origin - GAP
      tip.style.maxWidth = `${Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, room)))}px`
      const size = tip.getBoundingClientRect()
      const left = clamp(origin, EDGE, width - size.width - EDGE)
      const top = clamp(rowRect.top + (rowRect.height - size.height) / 2, EDGE, height - size.height - EDGE)
      tip.style.left = `${Math.round(left)}px`
      tip.style.top = `${Math.round(top)}px`
    }

    /**
     * Follow the suggestion menu for the lifetime of this plugin instance.
     *
     * The row is always resolved from the pointer, never remembered across
     * drafts: a list that re-renders or scrolls under the cursor therefore
     * cannot leave a tooltip describing a row that is no longer there.
     * @returns the disposer that removes the listeners and the nodes.
     */
    function install() {
      if (typeof document === 'undefined' || document.body === null) return () => {}

      // A previous instance (an HMR reload) may still own a style node and a tip.
      for (const stale of document.querySelectorAll(`.${TIP_CLASS}, style[data-${TIP_CLASS}]`)) stale.remove()

      const style = document.createElement('style')
      style.setAttribute(`data-${TIP_CLASS}`, '')
      style.textContent = CSS
      const tip = document.createElement('div')
      tip.className = TIP_CLASS
      // The full text is already the row's accessible name; the tip repeats it.
      tip.setAttribute('aria-hidden', 'true')
      document.head.appendChild(style)
      document.body.appendChild(tip)

      /** Pending reveal, pending scroll re-check, hovered row and last pointer. */
      let timer = 0
      let idle = 0
      let hovered
      let point
      let shown = false
      /** Where the hovered row sat when the tooltip was last placed. */
      let anchorRect

      /**
       * Whether the hovered row still sits where the tooltip describes it.
       * @param row - the row the pointer rests on.
       * @returns true while the row has not moved on screen.
       */
      function stillPlaced(row) {
        if (anchorRect === undefined) return false
        const rect = row.getBoundingClientRect()
        return Math.abs(rect.left - anchorRect.left) < 1 && Math.abs(rect.top - anchorRect.top) < 1
      }

      /** Drop the pending reveal. */
      function cancel() {
        if (timer === 0) return
        clearTimeout(timer)
        timer = 0
      }

      /** Drop the pending scroll re-check. */
      function cancelIdle() {
        if (idle === 0) return
        clearTimeout(idle)
        idle = 0
      }

      /** Forget the hovered row and remove the tooltip from the screen. */
      function hide() {
        cancel()
        cancelIdle()
        hovered = undefined
        anchorRect = undefined
        if (!shown) return
        shown = false
        tip.setAttribute('data-open', 'false')
        tip.textContent = ''
      }

      /**
       * Write the parts the menu cut and position the tooltip on their row.
       *
       * Only clipped parts are repeated: whatever still fits is already on
       * screen, and leaving it out keeps the tooltip on one line.
       * @param row - the row the pointer rests on.
       */
      function reveal(row) {
        if (row.isConnected === false) return
        const parts = textParts(row)
        const clipped = parts.filter(part => part.clipped)
        if (clipped.length === 0) return
        tip.textContent = ''
        clipped.forEach((part, index) => {
          const line = document.createElement('span')
          if (index > 0) line.setAttribute('data-muted', 'true')
          line.textContent = part.text
          tip.appendChild(line)
        })
        tip.setAttribute('data-open', 'true')
        shown = true
        anchorRect = row.getBoundingClientRect()
        place(tip, row, parts[0]?.rect)
      }

      /** Show the tooltip for whatever row the resting pointer is over now. */
      function resync() {
        if (point === undefined) return
        const row = rowOf(document.elementFromPoint(point.x, point.y))
        if (row === undefined) {
          hide()
          return
        }
        hovered = row
        reveal(row)
      }

      /** Entering another row replaces the pending or visible tooltip. */
      function onOver(event) {
        point = { x: event.clientX, y: event.clientY }
        const row = rowOf(event.target)
        if (row === hovered) return
        hide()
        if (row === undefined) return
        hovered = row
        anchorRect = row.getBoundingClientRect()
        timer = setTimeout(() => {
          timer = 0
          reveal(row)
        }, HOVER_DELAY_MS)
      }

      /** Leaving the row — but not merely moving between its own parts — hides it. */
      function onOut(event) {
        if (hovered === undefined) return
        const next = event.relatedTarget
        if (next !== null && typeof next === 'object' && typeof next.contains === 'function') {
          if (hovered.contains(next)) return
        }
        hide()
      }

      /**
       * A scrolled or resized menu moves the rows under a pointer that has not
       * moved: drop the stale tip, then follow the row that ended up there.
       *
       * Everything else scrolls all the time — a streaming reply keeps its
       * transcript at the bottom — and must leave the note alone, or it would
       * blink once per token batch.
       * @param event - the scroll, wheel or resize event.
       */
      function onShift(event) {
        if (event.type !== 'resize') {
          const target = event.target
          // A scroll that cannot reach the row cannot have moved it.
          const reachesRow = hovered === undefined
            || typeof target?.contains !== 'function'
            || target.contains(hovered)
          if (!reachesRow) return
          // The menu can bounce against its own edge without moving the row.
          if (hovered !== undefined && stillPlaced(hovered)) return
        }
        cancelIdle()
        hide()
        idle = setTimeout(() => {
          idle = 0
          resync()
        }, SCROLL_IDLE_MS)
      }

      const listeners = [
        ['pointerover', onOver],
        ['pointerout', onOut],
        // Any editing or picking changes the list: nothing to keep on screen.
        ['pointerdown', hide],
        ['keydown', hide],
        ['wheel', onShift],
        ['scroll', onShift],
        ['resize', onShift],
      ]
      for (const [type, handler] of listeners) document.addEventListener(type, handler, true)

      return () => {
        for (const [type, handler] of listeners) document.removeEventListener(type, handler, true)
        cancel()
        cancelIdle()
        style.remove()
        tip.remove()
      }
    }

    return {
      /**
       * Register the tooltip for the lifetime of this browser plugin.
       * @param ctx - owning client plugin context.
       */
      apply(ctx) {
        ctx.effect(() => install(), 'mention-tooltip: suggestion rows')
      },
    }
  },
})
