import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { setTimeout, clearTimeout } from 'node:timers'
import { performance } from 'node:perf_hooks'
import { Buffer } from 'node:buffer'

function browserPath() {
  const paths = [
    process.env.DEPFOX_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ]
  const found = paths.find((p) => p && existsSync(p))
  assert(found, 'Set DEPFOX_BROWSER to a local Chromium executable')
  return found
}

// A fresh profile with a private pipe, no debug TCP listener, no session cookies.
// Capture both script failures and attempted network access while the page is offline.
class Chrome {
  constructor() {
    const profile = mkdtempSync(join(tmpdir(), 'depfox-browser-'))
    this.requests = new Map()
    this.errors = []
    this.id = 0
    this.browser = spawn(
      browserPath(),
      [
        '--headless=new',
        '--remote-debugging-pipe',
        '--user-data-dir=' + profile,
        '--no-first-run',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-extensions',
        '--disable-sync',
        'about:blank',
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] },
    )
    this.browser.stderr.on('data', (chunk) => {
      this.log = String(chunk).slice(-500)
    })
    this.browser.once('exit', () => {
      for (const p of this.requests.values()) p.reject(new Error('Chrome closed: ' + this.log))
    })
    let received = ''
    this.browser.stdio[4].setEncoding('utf8')
    this.browser.stdio[4].on('data', (chunk) => {
      const messages = (received + chunk).split('\0')
      received = messages.pop()
      for (const message of messages) this.receive(JSON.parse(message))
    })
  }
  receive({ id, result, error, method, params }) {
    if (method === 'Runtime.exceptionThrown') this.errors.push(params.exceptionDetails)
    if (method === 'Page.javascriptDialogOpening') this.errors.push(params.message)
    if (method === 'Network.requestWillBeSent' && /^https?:/.test(params.request.url))
      this.errors.push(params.request.url)
    if (method === 'Page.loadEventFired') this.loaded?.()
    const req = this.requests.get(id)
    if (!req) return
    this.requests.delete(id)
    if (error) return req.reject(new Error(error.message))
    req.resolve(result)
  }
  send(method, params = {}, sessionId = this.session) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(method + ' timed out ' + (this.log ?? ''))),
        30000,
      )
      this.requests.set(id, {
        resolve: (v) => {
          clearTimeout(timer)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      this.browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    })
  }
  async start() {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' })
    this.session = (await this.send('Target.attachToTarget', { targetId, flatten: true })).sessionId
    for (const name of ['Network', 'Runtime', 'Page']) await this.send(name + '.enable')
    await this.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
    await this.size(1440, 960)
  }
  size(width, height) {
    return this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
  }
  async open(file) {
    const start = performance.now()
    // A timeout must fail the check, even when a previous report already
    // left a valid .workspace on screen or this document is only partly parsed.
    let timer
    const loaded = new Promise((resolve, reject) => {
      this.loaded = resolve
      timer = setTimeout(() => reject(new Error('Page load timed out: ' + file)), 30000)
    })
    const url = pathToFileURL(file).href
    try {
      const navigate = this.send('Page.navigate', { url }).then((event) => {
        assert(!event.errorText, event.errorText)
      })
      await Promise.all([navigate, loaded])
    } finally {
      clearTimeout(timer)
      this.loaded = undefined
    }
    assert.deepEqual(this.errors, [])
    assert.equal(await this.evaluate('location.href'), url)
    assert(await this.evaluate('!!document.querySelector(".workspace")'))
    return performance.now() - start
  }
  async evaluate(expression) {
    const response = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    assert(!response.exceptionDetails, response.exceptionDetails?.exception?.description)
    return response.result.value
  }
  async act(action, value) {
    const start = performance.now()
    const expression = '(' + action.toString() + ')(' + JSON.stringify(value) + ')'
    const data = await this.evaluate(expression)
    await this.afterPaint()
    return { ms: performance.now() - start, data }
  }
  afterPaint() {
    return this.evaluate(
      'new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
    )
  }
  async capture(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(data, 'base64'))
  }
}
export async function offline(run) {
  const chrome = new Chrome()
  try {
    await chrome.start()
    await run(chrome)
    assert.deepEqual(chrome.errors, [])
  } finally {
    chrome.browser.kill()
  }
}
