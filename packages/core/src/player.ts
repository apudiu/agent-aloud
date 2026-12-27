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
}

// How long a stopped program may take to end before it is killed hard.
const KILL_AFTER_MS = 1000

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
  { voiceLock, spawn = spawnProcess }: PlayerOptions = {},
): Player {
  let state: PlayerState = { speaking: false }
  let processes: ChildProcess[] | undefined
  let current: Current | undefined
  let queue: Reading[] = []
  let gap: ReturnType<typeof setTimeout> | undefined
  // The message that pause is before.
  let gapItem: Reading | undefined
  let switching = false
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
    const playing = processes
    // Cleared before killing, so a stopped paragraph never advances.
    processes = undefined
    current = undefined
    for (const child of playing ?? []) end(child)
    // Also true in the pause before a message that cut in.
    if (state.speaking) setState({ speaking: false })
  }

  function begin(reading: Reading): void {
    const paragraphs = reading.text.split("\n").filter((line) => line.trim())
    if (!paragraphs.length || (reading.questionID && closedQuestions.has(reading.questionID))) return next()
    current = { ...reading, paragraphs, index: 0 }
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
      if (++reading.index < reading.paragraphs.length) playParagraph(reading)
      else next()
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
    current.paragraphs = current.paragraphs.slice(0, current.index + 1)
    kill()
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
      if (occupied()) queue.push(reading)
      else begin(reading)
    },
    cutIn(reading, finish) {
      if (!occupied()) return begin(reading)
      queue.push(reading)
      if (switching || !current) return
      switching = true
      current.paragraphs = current.paragraphs.slice(0, current.index + 1)
      if (!finish) kill()
    },
    stop,
    closeQuestion(questionID) {
      if (closedQuestions.size > 200) closedQuestions.clear()
      closedQuestions.add(questionID)
      drop((reading) => reading.questionID === questionID)
    },
    dropClient(gone) {
      drop((reading) => reading.client !== undefined && gone(reading.client))
    },
    shutdown() {
      queue = []
      clearTimeout(gap)
      processes = current = gap = gapItem = undefined
      for (const child of alive) child.kill("SIGKILL")
    },
  }
}
