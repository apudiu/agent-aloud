// What hosts and the speech daemon agree on: where it listens, and what goes over the socket.
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { speechDirFor } from "./place.ts"
import type { PlayerState, Reading } from "./player.ts"

export { socketPath } from "./place.ts"

// Raised on every change to core's code that a running daemon should pick up; only a newer host replaces
// an older daemon, so two hosts with different versions don't take turns restarting it.
export const VERSION = 3
// Raised when requests or events change so that older code can't talk to newer.
export const PROTOCOL = 1

export interface Hello {
  protocol: number
  version: number
  // Making way for a newer one: finishes what it has, takes nothing new.
  draining: boolean
}

export type How = "say" | "enqueue" | "cutIn"

export interface Play {
  client: string
  how: How
  // For cutIn: let the current paragraph end first.
  finish?: boolean
  reading: Reading
}

export interface Stop {
  client: string
  // The user's Stop, which also drops messages hosts still hold (READ-036); a prompt's stop doesn't.
  dropHeld: boolean
}

// One line of the event stream each; a line without either is a heartbeat.
export interface DaemonEvent {
  state?: PlayerState
  // A user's Stop, from this client.
  stopped?: string
  // The app of the clients whose IDs start with this has closed (presence.ts).
  closed?: string
}

export const HEARTBEAT_MS = 20_000

export const speechDir = () => speechDirFor(process.getuid!(), existsSync)

// Creates the directory for this user only. The daemon speaks what it is sent, so nobody else may own it.
export function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!ours(dir)) throw new Error(`${dir} must be a directory only its owner can use`)
}

// False too when there is none. Checked before anything is sent: another user could have made the one in
// /tmp first, with a socket of their own in it.
export function ours(dir: string): boolean {
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  return !!stat && stat.isDirectory() && stat.uid === process.getuid!() && !(stat.mode & 0o077)
}

// In the home directory, which every environment of a user shares, unlike the socket's (READ-034).
export function voiceLockPath(): string {
  const dir = join(homedir(), ".local/state/agent-aloud")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  // Whoever can open the lock can hold it, and silence everything.
  chmodSync(dir, 0o700)
  return join(dir, "voice.lock")
}

const LOG_CAP = 256 * 1024
export const logPath = (dir: string) => join(dir, "speech.log")

// Hosts hide a plugin's console, so failures go to a file next to the socket. Never the text being read.
export function log(dir: string, message: string) {
  try {
    if (!ours(dir)) return
    const path = logPath(dir)
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > LOG_CAP) {
      rmSync(`${path}.old`, { force: true })
      renameSync(path, `${path}.old`)
    }
    appendFileSync(path, `${new Date().toISOString()} ${message}\n`)
  } catch {}
}
