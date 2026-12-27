// Tells the daemon that an app is open, for a host whose plugin outlives its app: OpenCode's background
// service goes on after the desktop app quits. The connection is the message: the system closes it however
// the app ends, a crash included, and the app's readings then stop at once (READ-035).
// Runs in Node (Electron's main process). Node's modules are fetched when it starts: the bundle it is in
// also loads in windows, which have none, and is run in a way that `import()` can't be relied on.
import { socketPath, speechDirFor } from "./place.ts"

const RETRY_MS = 1000
// Longer than a plugin reload takes.
const HANDOVER_MS = 5000

export interface Presence {
  // The app is closing: its readings stop now.
  leave(): void
  // It is open after all, or again.
  enter(): void
  // This plugin instance ends. The app may only be reloading it, so the connection stays until the next
  // instance has its own; if the app is quitting, it goes with the process.
  handOver(): void
}

// `clients` is how the IDs of the app's clients start. Never starts a daemon.
export function present(app: string, clients: string, at?: string): Presence {
  const http = process.getBuiltinModule("node:http")
  const { existsSync } = process.getBuiltinModule("node:fs")
  const path = `/events?client=${encodeURIComponent(app)}&clients=${encodeURIComponent(clients)}`
  let here = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: import("node:http").ClientRequest | undefined
  const connect = () => {
    const dir = at ?? speechDirFor(process.getuid!(), existsSync)
    const mine = http.get({ socketPath: socketPath(dir), path }, (response) => {
      response.on("error", again)
      response.on("close", again)
      response.resume()
    })
    const again = () => {
      if (request !== mine) return
      request = undefined
      timer = setTimeout(connect, RETRY_MS)
    }
    request = mine
    mine.on("error", again)
  }
  const presence: Presence = {
    leave() {
      here = false
      clearTimeout(timer)
      const last = request
      // Cleared first, so its end doesn't connect again.
      request = undefined
      last?.destroy()
    },
    enter() {
      if (here) return
      here = true
      connect()
    },
    handOver: () => void setTimeout(presence.leave, HANDOVER_MS).unref(),
  }
  presence.enter()
  return presence
}
