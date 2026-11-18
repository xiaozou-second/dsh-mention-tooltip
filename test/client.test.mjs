/**
 * Wiring tests for the browser half: a fake DOM runs the real hover path and
 * asserts that a clipped row shows the complete text, that a row which fits
 * stays quiet, and that disposing the plugin leaves nothing behind.
 *
 * Run: node --test
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

/** The bundle descriptor captured from the module-loader stub. */
let entry

/** One node of the fake DOM: the tree, text and box behaviour the bundle reads. */
class FakeElement {
  constructor(tag, document) {
    this.tagName = String(tag).toUpperCase()
    this.ownerDocument = document
    this.children = []
    this.parentNode = null
    this.style = {}
    this.attributes = new Map()
    this.text = ''
    this.clientWidth = 0
    this.scrollWidth = 0
    this.textOverflow = 'clip'
    this.rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }
  }

  get className() {
    return this.attributes.get('class') ?? ''
  }

  set className(value) {
    this.attributes.set('class', value)
  }

  get textContent() {
    return this.children.length === 0
      ? this.text
      : this.children.map(child => child.textContent).join('')
  }

  set textContent(value) {
    this.text = String(value)
    for (const child of this.children) child.parentNode = null
    this.children = []
  }

  get isConnected() {
    let node = this
    while (node !== null) {
      if (node === this.ownerDocument.body || node === this.ownerDocument.head) return true
      node = node.parentNode
    }
    return false
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value))
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null
  }

  appendChild(child) {
    if (child.parentNode !== null) child.remove()
    child.parentNode = this
    this.children.push(child)
    return child
  }

  remove() {
    if (this.parentNode === null) return
    const siblings = this.parentNode.children
    const index = siblings.indexOf(this)
    if (index >= 0) siblings.splice(index, 1)
    this.parentNode = null
  }

  contains(node) {
    let current = node
    while (current !== null && current !== undefined) {
      if (current === this) return true
      current = current.parentNode
    }
    return false
  }

  matches(selector) {
    if (selector.startsWith('.') && !selector.includes('[')) return this.className === selector.slice(1)
    const attribute = /^([a-z]*)\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(selector)
    if (attribute !== null) {
      const [, tag, name, value] = attribute
      if (tag !== '' && this.tagName !== tag.toUpperCase()) return false
      const actual = this.attributes.get(name)
      return value === undefined ? actual !== undefined : actual === value
    }
    return this.tagName === selector.toUpperCase()
  }

  closest(selector) {
    let node = this
    while (node !== null) {
      if (node.matches(selector)) return node
      node = node.parentNode
    }
    return null
  }

  querySelectorAll(selector) {
    const selectors = selector.split(',').map(part => part.trim())
    const found = []
    const visit = node => {
      for (const child of node.children) {
        if (selectors.some(one => child.matches(one))) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }

  getBoundingClientRect() {
    return this.rect
  }
}

/** A document whose bound listeners a test can fire, and which owns its nodes. */
function createDocument() {
  const bound = []
  const document = {
    listenerCount: () => bound.length,
    dispatch(type, event) {
      for (const [name, handler] of [...bound]) if (name === type) handler(event)
    },
    addEventListener(name, handler, capture) {
      bound.push([name, handler, capture])
    },
    removeEventListener(name, handler, capture) {
      const index = bound.findIndex(([n, h, c]) => n === name && h === handler && c === capture)
      if (index >= 0) bound.splice(index, 1)
    },
    createElement(tag) {
      return new FakeElement(tag, document)
    },
    querySelectorAll(selector) {
      const selectors = selector.split(',').map(part => part.trim())
      const found = []
      const visit = node => {
        for (const child of node.children) {
          if (selectors.some(one => child.matches(one))) found.push(child)
          visit(child)
        }
      }
      visit(document.head)
      visit(document.body)
      return found
    },
    elementFromPoint(x, y) {
      const nodes = []
      const visit = node => {
        for (const child of node.children) {
          nodes.push(child)
          visit(child)
        }
      }
      visit(document.body)
      let hit = null
      for (const node of nodes) {
        const rect = node.rect
        if (rect.width <= 0 || rect.height <= 0) continue
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) hit = node
      }
      return hit
    },
  }
  document.head = new FakeElement('head', document)
  document.body = new FakeElement('body', document)
  return document
}

/** A window that answers the layout questions the bundle asks. */
function createWindow(innerWidth = 1200, innerHeight = 700) {
  return {
    innerWidth,
    innerHeight,
    getComputedStyle: element => ({ textOverflow: element.textOverflow }),
  }
}

/** One suggestion row inside its list, laid out where a menu would sit. */
function createMenu(document, rows) {
  const list = document.createElement('div')
  list.setAttribute('role', 'listbox')
  const parts = rows.map(({ name, clipped, path, pathClipped, top }) => {
    const row = document.createElement('button')
    row.setAttribute('role', 'option')
    row.rect = { left: 100, top, right: 500, bottom: top + 34, width: 400, height: 34 }
    const label = document.createElement('span')
    label.textOverflow = 'ellipsis'
    label.textContent = name
    label.clientWidth = clipped ? 90 : 400
    label.scrollWidth = clipped ? 320 : 400
    label.rect = { left: 122, top, right: 222, bottom: top + 34, width: 100, height: 34 }
    row.appendChild(label)
    const detail = path === undefined ? undefined : document.createElement('span')
    if (detail !== undefined) {
      detail.textOverflow = 'ellipsis'
      detail.textContent = path
      detail.clientWidth = pathClipped ? 120 : 240
      detail.scrollWidth = pathClipped ? 300 : 240
      detail.rect = { left: 260, top, right: pathClipped ? 380 : 500, bottom: top + 34, width: 120, height: 34 }
      row.appendChild(detail)
    }
    list.appendChild(row)
    return { row, label, detail }
  })
  document.body.appendChild(list)
  return parts
}

/** Load the bundle once. Its module body only registers a factory. */
async function loadEntry() {
  if (entry !== undefined) return entry
  const saved = globalThis.window
  globalThis.window = {
    __ModuleLoader__: {
      load(descriptor) {
        entry = descriptor
      },
    },
  }
  await import('../client.js')
  globalThis.window = saved
  return entry
}

/** Install the behaviour over one fake document and return its disposer. */
async function install(document, win = createWindow()) {
  globalThis.document = document
  globalThis.window = win
  const bundle = await loadEntry()
  let dispose
  bundle.factory().apply({
    effect(run) {
      dispose = run()
    },
  })
  return dispose
}

/** Wait past the bundle's hover delay. */
const rest = () => new Promise(resolve => setTimeout(resolve, 260))

/** The tooltip node the bundle owns. */
const tipOf = document => document.body.children.find(node => node.className === 'dsh-mention-tooltip')

test('registers the client bundle under its package name', async () => {
  const bundle = await loadEntry()
  assert.equal(bundle.id, '@xiaozou-wine/mention-tooltip')
  assert.equal(typeof bundle.factory, 'function')
  assert.equal(typeof bundle.factory().apply, 'function')
})

test('shows the complete text of a row the menu had to clip', async () => {
  const document = createDocument()
  const name = '离散数学_2023_期中试卷_参考答案(完整版).pdf'
  const [clipped] = createMenu(document, [{ name, clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  const tip = tipOf(document)
  assert.ok(tip, 'the tooltip node exists')
  assert.equal(tip.getAttribute('data-open'), 'true')
  assert.equal(tip.getAttribute('aria-hidden'), 'true')
  assert.equal(tip.textContent, name)
  dispose()
})

test('repeats only the part the menu cut', async () => {
  const document = createDocument()
  const location = '~/桌面/files/assignments/离散数学/期中考'
  const [row] = createMenu(document, [{
    name: '离散数学期中试卷答案',
    clipped: false,
    path: location,
    pathClipped: true,
    top: 400,
  }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: row.detail, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  const tip = tipOf(document)
  assert.equal(tip.getAttribute('data-open'), 'true')
  assert.equal(tip.textContent, location)
  assert.equal(tip.children.length, 1)
  dispose()
})

test('sits on the row own line, past the text it completes', async () => {
  const document = createDocument()
  const [clipped] = createMenu(document, [{ name: 'a'.repeat(120), clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  const tip = tipOf(document)
  // After the clipped name (right edge 222) and centred on its 34px row.
  assert.equal(tip.style.left, '228px')
  assert.equal(tip.style.top, '417px')
  // Wrapped inside the row instead of growing past it.
  assert.equal(tip.style.maxWidth, '266px')
  dispose()
})

test('stays quiet while the row text fits', async () => {
  const document = createDocument()
  const [fitted] = createMenu(document, [{ name: 'README.md', clipped: false, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: fitted.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  const tip = tipOf(document)
  assert.equal(tip.getAttribute('data-open'), null)
  assert.equal(tip.textContent, '')
  dispose()
})

test('hides as soon as the pointer leaves the row', async () => {
  const document = createDocument()
  const [clipped] = createMenu(document, [{ name: 'b'.repeat(80), clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')

  document.dispatch('pointerout', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  const tip = tipOf(document)
  assert.equal(tip.getAttribute('data-open'), 'false')
  assert.equal(tip.textContent, '')
  dispose()
})

test('keeps the tooltip while the pointer moves within the row', async () => {
  const document = createDocument()
  const [clipped] = createMenu(document, [{ name: 'c'.repeat(80), clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  document.dispatch('pointerout', { target: clipped.label, relatedTarget: clipped.row, clientX: 200, clientY: 410 })
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')
  dispose()
})

test('follows the row under the pointer again after the menu scrolls', async () => {
  const document = createDocument()
  const name = 'e'.repeat(80)
  const [clipped] = createMenu(document, [{ name, clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')

  // The list scrolls under a resting pointer: the row moves up by 8px.
  const list = clipped.row.closest('[role="listbox"]')
  clipped.row.rect = { left: 100, top: 392, right: 500, bottom: 426, width: 400, height: 34 }
  clipped.label.rect = { left: 122, top: 392, right: 222, bottom: 426, width: 100, height: 34 }
  document.dispatch('scroll', { target: list })
  assert.equal(tipOf(document).getAttribute('data-open'), 'false')
  await rest()
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')
  assert.equal(tipOf(document).textContent, name)
  assert.equal(tipOf(document).style.top, '409px')
  dispose()
})

test('leaves the note alone while something else scrolls', async () => {
  const document = createDocument()
  const [clipped] = createMenu(document, [{ name: 'g'.repeat(80), clipped: true, top: 400 }])
  // A streaming transcript keeps scrolling while the menu stands still.
  const transcript = document.createElement('div')
  document.body.appendChild(transcript)
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')

  for (let index = 0; index < 5; index += 1) document.dispatch('scroll', { target: transcript })
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')
  assert.equal(tipOf(document).textContent, 'g'.repeat(80))

  // Nor does the menu's own edge stop: the row has not moved.
  document.dispatch('scroll', { target: clipped.row.closest('[role="listbox"]') })
  assert.equal(tipOf(document).getAttribute('data-open'), 'true')
  dispose()
})

test('stays hidden after a scroll when the pointer rests over a row that fits', async () => {
  const document = createDocument()
  const [fitted] = createMenu(document, [{ name: 'index.ts', clipped: false, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: fitted.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()
  document.dispatch('scroll', { target: document.body })
  await rest()

  assert.equal(tipOf(document).getAttribute('data-open'), null)
  assert.equal(tipOf(document).textContent, '')
  dispose()
})

test('does not come back after a click that followed a scroll', async () => {
  const document = createDocument()
  const [clipped] = createMenu(document, [{ name: 'f'.repeat(80), clipped: true, top: 400 }])
  const dispose = await install(document)

  document.dispatch('pointerover', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()
  document.dispatch('scroll', { target: document.body })
  document.dispatch('pointerdown', { target: clipped.label, relatedTarget: null, clientX: 200, clientY: 410 })
  await rest()

  assert.equal(tipOf(document).getAttribute('data-open'), 'false')
  assert.equal(tipOf(document).textContent, '')
  dispose()
})

test('removes its nodes and listeners on dispose', async () => {
  const document = createDocument()
  createMenu(document, [{ name: 'd'.repeat(80), clipped: true, top: 400 }])
  const dispose = await install(document)
  assert.ok(document.listenerCount() > 0)
  assert.ok(document.head.children.some(node => node.tagName === 'STYLE'))

  dispose()

  assert.equal(document.listenerCount(), 0)
  assert.equal(tipOf(document), undefined)
  assert.equal(document.head.children.length, 0)
})