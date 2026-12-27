// The one voice (READ-034): plays readings with Piper and pw-play, a paragraph per run (ADR 0003).
import { spawn as spawnProcess, type ChildProcess } from "node:child_process"
import { closeSync, openSync, readFileSync, statSync } from "node:fs"
import { readConfig, sampleRate, SPEEDS, voicePath } from "./settings.ts"

// Silence before a message that cut in on another one (READ-022).
export const SWITCH_GAP_MS = 500

// Voice and speed for one reading; a project's .speak.jsonc can change both.
export interface Sound {
  voice: string
  speed: number
}

export interface Reading {
  text: string
  sound: Sound
  sessionID?: string
  // Names the speaker button that asked for it, so only that button pulses.
  key?: string
  // The question this reads, so answering it can stop it (READ-016).
  questionID?: string
  // The host process that asked for it, so its readings go when it does (READ-035).
  client?: string
  // Names a message read while it is written (READ-042). Readings with the same one are the same message, each
  // with all of its text so far, and only the first begins.
  stream?: string
  // Its message is still being written. A finished one may come again with another sound, from the next paragraph on.
  open?: boolean
  // Not the message's first part: ignored where that one never came, such as in a daemon started since.
  continues?: boolean
}

export interface PlayerState {
  speaking: boolean
  // The session whose reply is playing; absent for confirmations without one.
  sessionID?: string
  key?: string
}

export interface Player {
  readonly state: PlayerState
  // Playing, waiting, or in the pause before a message that cut in.
  readonly busy: boolean
  // Cuts off whatever is playing, at once.
  say(reading: Reading): void
  // Plays after whatever is playing.
  enqueue(reading: Reading): void
  // A new model message taking over: the current reading ends after its paragraph (`finish`) or at once,
  // then SWITCH_GAP_MS of silence, then the new message. Messages arriving meanwhile wait after it.
  cutIn(reading: Reading, finish: boolean): void
  stop(): void
  // Whether a message's reading has begun here, or waits.
  knows(stream: string): boolean
  // Whether that reading still goes on or waits its turn.
  reads(stream: string): boolean
  // A question was answered or dismissed: drops its reading, waiting or playing, even one that arrives
  // later; the rest plays on.
  closeQuestion(questionID: string): void
  // Drops the readings of a host that is gone; the others' play on.
  dropClient(gone: (client: string) => boolean): void
  // Ends every program at once, for when this process is about to end.
  shutdown(): void
}

// Each paragraph (line) plays as its own Piper run, so a reading can stop cleanly at a paragraph's end.
interface Current extends Reading {
  paragraphs: string[]
  index: number
}

export interface PlayerOptions {
  // A file only one pw-play at a time can hold, so a crashed or second daemon's sound can't overlap (READ-034).
  voiceLock?: string
  spawn?: typeof spawnProcess
  waitMs?: number
}

// How long a stopped program may take to end before it is killed hard.
const KILL_AFTER_MS = 1000

// How long a reading that caught up with its message waits for more. Hosts say when a message ends, so this only
// keeps one that didn't from holding up the queue for good.
const WAIT_MS = 5 * 60_000

const paragraphsOf = (text: string) => text.split("\n").filter((line) => line.trim())

// A pw-play whose daemon died can keep the voice lock forever if it hangs. Ends the holder when it is one:
// a pw-play whose parent is no daemon.
function freeVoice(voiceLock: string) {
  try {
    closeSync(openSync(voiceLock, "a"))
    const inode = String(statSync(voiceLock).ino)
    for (const line of readFileSync("/proc/locks", "utf8").split("\n")) {
      // "1: FLOCK ADVISORY WRITE <pid> <major>:<minor>:<inode> 0 EOF"; one that waits has "->" second.
      const [, kind, , , pid, file] = line.trim().split(/\s+/)
      if (kind !== "FLOCK" || file?.split(":")[2] !== inode) continue
      const command = (id: string) => readFileSync(`/proc/${id}/cmdline`, "utf8")
      const parent = /^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))![1]!
      if (command(pid!).includes("pw-play") && !command(parent).includes("daemon.ts")) process.kill(Number(pid), "SIGKILL")
    }
  } catch {
    // Gone meanwhile.
  }
}

export function createPlayer(
  onState: (state: PlayerState) => void,
  { voiceLock, spawn = spawnProcess, waitMs = WAIT_MS }: PlayerOptions = {},
): Player {
  let state: PlayerState = { speaking: false }
  let processes: ChildProcess[] | undefined
  let current: Current | undefined
  let queue: Reading[] = []
  let gap: ReturnType<typeof setTimeout> | undefined
  // The message that pause is before.
  let gapItem: Reading | undefined
  let switching = false
  // The current reading only finishes its paragraph.
  let isCut = false
  // Set while the current reading has caught up with its message: nothing plays then.
  let waiting: ReturnType<typeof setTimeout> | undefined
  // Messages whose reading began or waits, so a part that comes after it was stopped doesn't start it again.
  const streams = new Set<string>()
  const closedQuestions = new Set<string>()
  // Every program that hasn't ended yet, stopped ones included.
  const alive = new Set<ChildProcess>()

  const setState = (next: PlayerState) => {
    state = next
    onState(next)
  }
  function end(child: ChildProcess) {
    child.kill()
    const timer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS)
    timer.unref?.()
    child.once("exit", () => clearTimeout(timer))
  }
  const start = (command: string, args: string[], stdio: ("pipe" | "ignore")[]) => {
    const child = spawn(command, args, { stdio })
    alive.add(child)
    child.once("exit", () => alive.delete(child))
    return child
  }
  const kill = () => {
    for (const child of processes ?? []) end(child)
  }
  const occupied = () => current !== undefined || gap !== undefined

  function stop() {
    if (voiceLock) freeVoice(voiceLock)
    queue = []
    clearTimeout(gap)
    gap = gapItem = undefined
    switching = false
    stopWaiting()
    const playing = processes
    // Cleared before killing, so a stopped paragraph never advances.
    processes = undefined
    current = undefined
    for (const child of playing ?? []) end(child)
    // Also true in the pause before a message that cut in.
    if (state.speaking) setState({ speaking: false })
  }

  function begin(reading: Reading): void {
    const paragraphs = paragraphsOf(reading.text)
    if (!paragraphs.length || (reading.questionID && closedQuestions.has(reading.questionID))) return next()
    current = { ...reading, paragraphs, index: 0 }
    isCut = false
    const started: PlayerState = { speaking: true }
    if (reading.sessionID) started.sessionID = reading.sessionID
    if (reading.key) started.key = reading.key
    setState(started)
    playParagraph(current)
  }

  // Called when nothing is left of the current reading.
  function next(): void {
    current = undefined
    const item = queue.shift()
    const pause = switching
    switching = false
    if (!item) {
      if (state.speaking) setState({ speaking: false })
      return
    }
    if (!pause) return begin(item)
    gapItem = item
    gap = setTimeout(() => {
      gap = gapItem = undefined
      begin(item)
    }, SWITCH_GAP_MS)
  }

  function stopWaiting() {
    clearTimeout(waiting)
    waiting = undefined
  }

  function playOrWait(reading: Current) {
    if (reading.index < reading.paragraphs.length) return playParagraph(reading)
    if (!reading.open) return next()
    waiting = setTimeout(() => {
      waiting = undefined
      next()
    }, waitMs)
  }

  // Ends the current reading, after its paragraph (`finish`) or at once; whatever is still written of it is ignored.
  function cutOff(reading: Current, finish: boolean) {
    reading.paragraphs = reading.paragraphs.slice(0, reading.index + 1)
    reading.open = false
    isCut = true
    if (waiting) {
      stopWaiting()
      next()
    } else if (!finish) kill()
  }

  // The reading of a message, unless it was cut off.
  const find = (stream: string) =>
    [current, gapItem, ...queue].find((item) => item?.stream === stream && !(item === current && isCut))

  // Whether this is a later part of a message that began before; its reading, if there still is one, takes it.
  function join(more: Reading): boolean {
    if (!more.stream) return false
    const reading = find(more.stream)
    if (!reading) {
      if (more.continues || streams.has(more.stream)) return true
      if (streams.size > 500) streams.clear()
      streams.add(more.stream)
      return false
    }
    // What the finished message turned out to be decides the voice of its next paragraphs.
    if (!more.open) reading.sound = more.sound
    // Its end is final: parts may arrive out of order.
    if (!reading.open) return true
    reading.open = more.open
    if (more.text.length > reading.text.length) reading.text = more.text
    if (more.key) reading.key = more.key
    if (reading !== current) return true
    current.paragraphs = paragraphsOf(reading.text)
    if (reading.key !== state.key) setState({ ...state, key: reading.key })
    if (waiting) {
      stopWaiting()
      playOrWait(current)
    }
    return true
  }

  // The messages `match` picks have been written, as far as anyone will say.
  function endOpen(match: (reading: Reading) => boolean) {
    for (const reading of [current, gapItem, ...queue])
      if (reading?.open && match(reading)) join({ ...reading, open: false })
  }

  // An agent writes one message at a time, so a new one of its session ends the one before.
  const endOlder = ({ stream, client, sessionID }: Reading) =>
    endOpen((old) => !!stream && old.client === client && old.sessionID === sessionID)

  function playParagraph(reading: Current) {
    const before = new Set(alive)
    try {
      startParagraph(reading)
    } catch (err) {
      // Such as an empty Piper path in the settings: skip the reading rather than hang on it.
      console.error(`[speak] can't play: ${(err as Error).message}`)
      processes = undefined
      for (const child of alive) if (!before.has(child)) end(child)
      if (current === reading) next()
    }
  }

  function startParagraph(reading: Current) {
    if (voiceLock) freeVoice(voiceLock)
    const { voice, speed } = reading.sound
    const rate = String(sampleRate(voice))
    const { lengthScale, tempo } = SPEEDS.get(speed) ?? SPEEDS.get(1)!
    const args = ["--model", voicePath(voice), "--length-scale", String(lengthScale), "--output-raw"]
    const piper = start(readConfig().piper, args, ["pipe", "pipe", "ignore"])
    const output = ["pw-play", "--raw", "--rate", rate, "--channels", "1", "--format", "s16", "-"]
    // --no-fork: pw-play itself holds the lock, for exactly as long as it can sound, however it ends.
    const [program, ...rest] = voiceLock ? ["flock", "--no-fork", voiceLock, ...output] : output
    const play = start(program!, rest, ["pipe", "ignore", "ignore"])
    const raw = ["-f", "s16le", "-ar", rate, "-ac", "1"]
    const stretch = tempo
      ? start("ffmpeg", ["-loglevel", "error", ...raw, "-i", "-", "-filter:a", `atempo=${tempo}`, ...raw, "-"], [
          "pipe",
          "pipe",
          "ignore",
        ])
      : undefined
    const all = stretch ? [piper, stretch, play] : [piper, play]
    processes = all

    let ended = false
    const advance = () => {
      if (ended) return
      ended = true
      if (processes !== all) return
      processes = undefined
      if (current !== reading) return
      reading.index++
      playOrWait(reading)
    }
    for (const [name, child] of [["piper", piper], ["pw-play", play]] as const)
      child.on("exit", (code) => {
        if (code && !child.killed) console.error(`[speak] ${name} ended with code ${code}`)
      })
    play.on("exit", advance)
    // A program that can't start never exits: end the paragraph, or the player would hang on it.
    for (const [name, child] of [["piper", piper], ["ffmpeg", stretch], ["pw-play", play]] as const)
      child?.on("error", (err) => {
        alive.delete(child)
        console.error(`[speak] ${name} failed: ${err.message}`)
        for (const other of all) if (other !== child) end(other)
        advance()
      })
    // Killed programs close their pipes under the writer.
    for (const child of all) child.stdin?.on("error", () => {})

    if (stretch) {
      piper.stdout!.pipe(stretch.stdin!)
      stretch.stdout!.pipe(play.stdin!)
    } else piper.stdout!.pipe(play.stdin!)
    piper.stdin!.end(reading.paragraphs[reading.index])
  }

  // Drops matching readings, waiting or playing; the player's exit then moves on to the next one.
  function drop(match: (reading: Reading) => boolean) {
    queue = queue.filter((reading) => !match(reading))
    if (gapItem && match(gapItem)) {
      clearTimeout(gap)
      gap = gapItem = undefined
      return next()
    }
    if (!current || !match(current)) return
    cutOff(current, false)
  }

  return {
    get state() {
      return state
    },
    get busy() {
      return occupied()
    },
    say(reading) {
      stop()
      begin(reading)
    },
    enqueue(reading) {
      if (join(reading)) return
      endOlder(reading)
      if (occupied()) queue.push(reading)
      else begin(reading)
    },
    cutIn(reading, finish) {
      if (join(reading)) return
      endOlder(reading)
      if (!occupied()) return begin(reading)
      queue.push(reading)
      if (switching || !current) return
      switching = true
      cutOff(current, finish)
    },
    stop,
    knows: (stream) => streams.has(stream),
    reads: (stream) => !!find(stream),
    closeQuestion(questionID) {
      if (closedQuestions.size > 200) closedQuestions.clear()
      closedQuestions.add(questionID)
      drop((reading) => reading.questionID === questionID)
    },
    dropClient(gone) {
      drop((reading) => reading.client !== undefined && gone(reading.client))
    },
    shutdown() {
      stopWaiting()
      queue = []
      clearTimeout(gap)
      processes = current = gap = gapItem = undefined
      for (const child of alive) child.kill("SIGKILL")
    },
  }
}
