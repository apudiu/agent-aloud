// Desktop part: a session header button and palette commands. The button reads the last reply aloud
// (`/speak again`), shows an animated icon while that session's reply plays, and stops it when clicked again.
// "Read selection aloud" reads the selected text; it has no default keybind (set one in Settings > Shortcuts).
// Speakers are also injected under replies, on text selections and on the answers of a question.
import { createEffect, createSignal, onMount, untrack } from "solid-js"
import { Schema } from "effect"
import { Command, Plugin, SettingsPage, Slot, Store } from "@opencode/plugin/gui"
import { present } from "agent-aloud-core/presence"
import { Speak, type SpeakState } from "../rpc"

const speaker = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none">
  <path d="M2.5 6h2l3-2.5v9L4.5 10h-2z" stroke="currentColor" stroke-linejoin="round" />
  <path d="M10 6a2.5 2.5 0 0 1 0 4M11.5 4a5 5 0 0 1 0 8" stroke="currentColor" stroke-linecap="round" />
</svg>`

// First frame is the resting drawing, as the host holds icons there under reduced motion.
const speaking = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none">
  <path d="M2.5 6h2l3-2.5v9L4.5 10h-2z" fill="currentColor" stroke="currentColor" stroke-linejoin="round" />
  <path d="M10 6a2.5 2.5 0 0 1 0 4" stroke="currentColor" stroke-linecap="round">
    <animate attributeName="opacity" values="1;0.3;1" dur="1.2s" repeatCount="indefinite" />
  </path>
  <path d="M11.5 4a5 5 0 0 1 0 8" stroke="currentColor" stroke-linecap="round">
    <animate attributeName="opacity" values="1;0.3;1" dur="1.2s" begin="0.3s" repeatCount="indefinite" />
  </path>
</svg>`

type SessionLike = { id: string; directory?: string; server: { client: any } }

export default Plugin.define({
  icons: { speaker, speaking },
  stores: {
    // Desktop-only preference, so it lives in the app's plugin store rather than speak.json.
    prefs: Store.global(Schema.Struct({ selectionButton: Schema.Boolean }), { selectionButton: true }),
    // Its own store so the existing prefs value needs no migration.
    reply: Store.global(Schema.Struct({ enabled: Schema.Boolean }), { enabled: true }),
    answers: Store.global(Schema.Struct({ enabled: Schema.Boolean }), { enabled: true }),
  },
  i18n: {
    en: {
      replay: "Read last reply aloud",
      stop: "Stop reading",
      selection: "Read selection aloud",
      answer: "Read this answer aloud",
      question: "Read this question aloud",
      "selection.empty": "Select some text to read aloud first",
      "settings.title": "Speech",
      "settings.description": "Replies read aloud with Piper",
      "settings.mode": "Read aloud",
      "settings.mode.description": "What is read automatically in projects where /speak is on.",
      "settings.mode.first": "First paragraph of the final reply",
      "settings.mode.full": "Full final reply",
      "settings.mode.all": "Every message as it's written",
      "settings.streaming": "Streaming read",
      "settings.streaming.description":
        "Starts speaking as soon as a message's second paragraph begins, instead of when the message is finished. A progress update read this way starts in the primary voice and changes to the secondary one at its next paragraph. Works when every message is read.",
      "settings.interrupt": "Stop reading when",
      "settings.interrupt.description": "What cuts off a reading in progress. Otherwise new messages wait their turn.",
      "settings.interrupt.both": "A new message or your prompt",
      "settings.interrupt.model": "A new message from the model",
      "settings.interrupt.user": "You send a prompt",
      "settings.interrupt.never": "Never",
      "settings.finish": "Finish the paragraph first",
      "settings.finish.description":
        "When a new model message stops a reading, finish the current paragraph before switching. Off stops at once. Either way, the new message starts after half a second of silence.",
      "settings.speed": "Primary voice speed",
      "settings.speed.description": "Applies from the next reading. Above 2x, ffmpeg speeds the voice up further.",
      "settings.voice": "Primary voice",
      "settings.voice.description": "Reads final replies, questions and anything else that isn't an update.",
      "settings.secondary": "Secondary voice",
      "settings.secondary.description":
        "Reads the agent's progress updates: the messages it writes before using a tool. Same as primary reads everything in one voice.",
      "settings.secondary.same": "Same as primary",
      "settings.secondarySpeed": "Secondary voice speed",
      "settings.secondarySpeed.description": "Applies to updates. Voices differ in pace, so this can make them match.",
      "settings.voices": "More voices",
      "settings.voices.listen": "Listen to voices and find their names at",
      "settings.voices.download": "Download the voice's .onnx and .onnx.json files from",
      "settings.voices.into": "into",
      "settings.voices.reopen": "then reopen this page.",
      "settings.selection": "Speaker on text selection",
      "settings.selection.description": "Show a speaker button next to Quote when you select text in a session.",
      "settings.reply": "Speaker under replies",
      "settings.reply.description": "Show a speaker button next to the copy button under each reply.",
      "settings.answer": "Speaker on question answers",
      "settings.answer.description":
        "Show speaker buttons next to the question and on each answer when the agent asks a question.",
      "settings.announce": "Announce questions in other sessions",
      "settings.announce.description":
        "When a session that isn't read aloud, or a subagent, asks you a question, say \"<session> has a question.\" Only in projects where /speak is on.",
      "settings.openOnly": "Only the session you're viewing",
      "settings.openOnly.description":
        "Read replies automatically only for the session on screen. Sessions in other tabs stay silent. Turn off to also hear sessions used from the terminal UI.",
    },
  },
  // In the app's main process, for as long as the app runs: its end ends OpenCode's readings (READ-035), as
  // the background service with the server part goes on. The IDs of its clients start with "opencode-".
  main(ctx) {
    const app = present("opencode-app", "opencode-")
    // Quitting closes the windows first; the process can take seconds more.
    ctx.windows.on("close", (closed) => {
      if (ctx.windows.list().every((window) => window === closed)) app.leave()
    })
    ctx.windows.on("open", () => app.enter())
    return app.handOver
  },
  setup(ctx) {
    const [state, setState] = createSignal<SpeakState>({ speaking: false })
    // The current project's .speak.jsonc overrides; they win over the switches on Settings > Speech.
    const [projectFile, setProjectFile] = createSignal<{
      selectionButton?: boolean
      replyButton?: boolean
      answerButton?: boolean
    }>({})
    const refreshProject = () => {
      const directory = ctx.sessions.current()?.directory
      if (!directory) return setProjectFile({})
      void ctx.client
        .rpc(Speak)
        .project({}, { location: { directory } })
        .then(setProjectFile)
        .catch(() => setProjectFile({}))
    }
    createEffect(() => {
      ctx.sessions.current()?.directory
      refreshProject()
    })
    window.addEventListener("focus", refreshProject, { signal: ctx.signal })
    const selectionOn = () => projectFile().selectionButton ?? ctx.stores.prefs.value.selectionButton
    const replyOn = () => projectFile().replyButton ?? ctx.stores.reply.value.enabled
    const answersOn = () => projectFile().answerButton ?? ctx.stores.answers.value.enabled

    // Any reading counts, whichever session it came from, so the header button can always stop it.
    const reading = () => state().speaking
    const speak = (session: SessionLike) => session.server.client.rpc(Speak)

    ctx.client.rpc(Speak).events.on("changed", (event) => void setState(event.data as unknown as SpeakState), {
      signal: ctx.signal,
    })

    // `/speak reset` (CTL-013): the speaker switches live here, out of the server's reach.
    const [resets, setResets] = createSignal(0)
    ctx.client.rpc(Speak).events.on(
      "reset",
      () => {
        ctx.stores.prefs.set({ selectionButton: true })
        ctx.stores.reply.set({ enabled: true })
        ctx.stores.answers.set({ enabled: true })
        setResets((count) => count + 1)
      },
      { signal: ctx.signal },
    )

    const refresh = (session: SessionLike) =>
      void speak(session)
        .status({}, { location: { directory: session.directory } })
        .then(setState)
        .catch(() => {})

    const toggle = (session: SessionLike) => {
      if (reading()) {
        void speak(session).stop({}, { location: { directory: session.directory } })
        return
      }
      void session.server.client.session.command({ sessionID: session.id, name: "speak", text: "again" })
    }

    ctx.add(
      Command,
      (): Command => {
        const session = ctx.sessions.current()
        return {
          id: "replay",
          title: reading() ? ctx.t("stop") : ctx.t("replay"),
          keywords: "speak speech read aloud replay voice stop",
          section: "session",
          enabled: !!session,
          run: () => {
            if (session) toggle(session)
          },
        }
      },
    )

    // The reply part a selection starts in, so an update keeps its voice (READ-028).
    const selectionPart = () => {
      const selection = window.getSelection()
      if (!selection?.rangeCount) return undefined
      const node = selection.getRangeAt(0).startContainer
      const element = node instanceof Element ? node : node.parentElement
      return element?.closest("[data-timeline-part-id]")?.getAttribute("data-timeline-part-id") ?? undefined
    }

    // Opening the palette moves focus to its input and collapses the page selection, so keep the
    // last non-empty one until the user deselects outside a text field.
    let lastSelection = ""
    let lastSelectionPart: string | undefined
    document.addEventListener(
      "selectionchange",
      () => {
        const text = window.getSelection()?.toString().trim() ?? ""
        const editing = document.activeElement?.matches("input, textarea, [contenteditable]") ?? false
        if (text) {
          lastSelection = text
          lastSelectionPart = selectionPart()
        } else if (!editing) {
          lastSelection = ""
          lastSelectionPart = undefined
        }
      },
      { signal: ctx.signal },
    )

    ctx.add(
      Command,
      (): Command => {
        const session = ctx.sessions.current()
        return {
          id: "read-selection",
          title: state().speaking ? ctx.t("stop") : ctx.t("selection"),
          keywords: "speak speech read aloud selection selected text voice stop",
          section: "session",
          enabled: !!session,
          run: () => {
            if (!session) return
            const location = { location: { directory: session.directory } }
            if (state().speaking) {
              void speak(session).stop({}, location)
              return
            }
            const live = window.getSelection()?.toString().trim()
            const text = live || lastSelection
            if (!text) {
              ctx.toast.show({ title: ctx.t("selection.empty") })
              return
            }
            const partID = live ? selectionPart() : lastSelectionPart
            void speak(session).say({ text, sessionID: session.id, ...(partID ? { partID } : {}) }, location)
          },
        }
      },
    )

    // The app has no plugin hook for its selection toolbar (Quote), so this is our own floating button
    // at the end of a selection, placed with standard Selection/Range APIs rather than the app's markup.
    const button = document.createElement("button")
    button.type = "button"
    button.setAttribute("aria-label", ctx.t("selection"))
    button.title = ctx.t("selection")
    Object.assign(button.style, {
      position: "fixed",
      zIndex: "2147483647",
      display: "none",
      width: "28px",
      height: "28px",
      padding: "6px",
      border: "1px solid rgba(255,255,255,0.12)",
      borderRadius: "8px",
      background: "rgba(38,38,38,0.96)",
      color: "#e5e5e5",
      cursor: "pointer",
      boxShadow: "0 2px 8px rgba(0,0,0,0.35)",
    })
    document.body.appendChild(button)
    ctx.signal.addEventListener("abort", () => button.remove())

    let buttonText = ""
    let buttonPart: string | undefined
    createEffect(() => {
      const active = state().speaking
      button.innerHTML = active ? speaking : speaker
      button.querySelector("svg")?.setAttribute("style", "display:block;width:16px;height:16px")
      button.title = active ? ctx.t("stop") : ctx.t("selection")
      button.setAttribute("aria-label", button.title)
      if (!active && window.getSelection()?.isCollapsed) hide()
    })
    function hide() {
      button.style.display = "none"
    }

    // `final` allows the end-of-selection fallback; earlier tries wait for Quote so the button doesn't jump.
    const place = (final = true) => {
      if (!selectionOn()) return hide()
      const selection = window.getSelection()
      const text = selection?.toString().trim() ?? ""
      const editing = document.activeElement?.matches("input, textarea, [contenteditable]") ?? false
      if (!text || editing || !selection?.rangeCount || !ctx.sessions.current()) {
        if (!state().speaking) hide()
        return
      }
      buttonText = text
      buttonPart = selectionPart()
      // Sit right after the app's Quote pill when it's showing (found by its label, so English only);
      // otherwise after the end of the selection.
      const quote = [...document.querySelectorAll("button")].find(
        (b) => b !== button && b.textContent?.trim() === "Quote" && b.getClientRects().length > 0,
      )
      if (!quote && !final) return
      const anchor = quote?.getBoundingClientRect() ?? [...selection.getRangeAt(0).getClientRects()].pop()
      if (!anchor) return hide()
      button.style.left = `${Math.min(anchor.right + 6, window.innerWidth - 34)}px`
      button.style.top = `${Math.max(4, anchor.top + anchor.height / 2 - 14)}px`
      button.style.display = "block"
    }
    // Quote renders a moment after the selection ends, so place again once it has had time to appear.
    const placeSoon = () => {
      hide()
      for (const delay of [0, 30, 60, 100, 150]) setTimeout(() => place(false), delay)
      setTimeout(() => place(true), 200)
    }

    // Act on press, not click: the app clears the selection on mousedown, which hides this button
    // before a click could land.
    button.addEventListener(
      "pointerdown",
      (event) => {
        event.preventDefault()
        event.stopPropagation()
        const session = ctx.sessions.current()
        if (!session) return
        const location = { location: { directory: session.directory } }
        if (state().speaking) void ctx.client.rpc(Speak).stop({}, location)
        else if (buttonText) {
          const part = buttonPart ? { partID: buttonPart } : {}
          void ctx.client.rpc(Speak).say({ text: buttonText, sessionID: session.id, ...part }, location)
        }
      },
      { signal: ctx.signal },
    )
    document.addEventListener("mouseup", placeSoon, { signal: ctx.signal })
    document.addEventListener("keyup", placeSoon, { signal: ctx.signal })
    document.addEventListener("selectionchange", () => window.getSelection()?.isCollapsed && !state().speaking && hide(), {
      signal: ctx.signal,
    })
    document.addEventListener("scroll", hide, { capture: true, passive: true, signal: ctx.signal })

    // A speaker beside each reply's copy button. There is no plugin hook for that row, so this finds it by
    // the app's own `data-slot="text-part-copy-wrapper"` marker (OpenCode 2.5.1); an update may move it.
    // Each injected speaker knows the key it reads with; the server echoes the key of the reading in
    // progress, so only that speaker pulses, even when one reading replaces another.
    const injected = new Map<HTMLButtonElement, () => string>()
    const isReading = (key: string) => state().speaking && state().key === key
    const partText = (part: Element) => {
      const copy = part.cloneNode(true) as HTMLElement
      copy.querySelectorAll("pre, table, button, [data-slot=text-part-copy-wrapper]").forEach((e) => e.remove())
      document.body.appendChild(copy)
      copy.style.cssText = "position:fixed;left:-99999px;top:0;white-space:normal"
      const text = copy.innerText
      copy.remove()
      return text
    }
    const paint = (el: HTMLButtonElement, key: string) => {
      const active = isReading(key)
      el.innerHTML = active ? speaking : speaker
      el.querySelector("svg")?.setAttribute("style", "display:block;width:16px;height:16px")
      el.setAttribute("aria-label", active ? ctx.t("stop") : el.dataset.speakIdle!)
      el.title = el.getAttribute("aria-label")!
    }
    // Starts the reading named `key`, or stops it when it's the one playing. `start` gets the RPC, the
    // current session and its location.
    const readOrStop = (key: string, start: (rpc: any, sessionID: string, location: object) => unknown) => {
      const session = ctx.sessions.current()
      if (!session) return
      const location = { location: { directory: session.directory } }
      if (isReading(key)) void ctx.client.rpc(Speak).stop({}, location)
      else void start(ctx.client.rpc(Speak), session.id, location)
    }
    const sayOrStop = (key: string, text: () => string, partID?: () => string | undefined) =>
      readOrStop(key, (rpc, sessionID, location) => {
        const part = partID?.()
        return rpc.say({ text: text(), sessionID, key, ...(part ? { partID: part } : {}) }, location)
      })
    const removeInjected = (kind: "reply" | "answer") => {
      for (const el of injected.keys()) {
        if (el.dataset.speakButton !== kind) continue
        el.remove()
        injected.delete(el)
      }
    }
    const injectReplies = () => {
      if (!replyOn()) return
      for (const wrapper of document.querySelectorAll("[data-slot=text-part-copy-wrapper]")) {
        if (wrapper.querySelector("[data-speak-button]")) continue
        const part = wrapper.closest("[data-timeline-part-id]")
        const copyButton = wrapper.querySelector("button")
        if (!part || !copyButton) continue
        const el = document.createElement("button")
        el.type = "button"
        el.className = copyButton.className
        for (const { name, value } of copyButton.attributes) if (name.startsWith("data-")) el.setAttribute(name, value)
        el.dataset.speakButton = "reply"
        el.dataset.speakIdle = ctx.t("replay")
        const key = () => `part:${part.getAttribute("data-timeline-part-id") ?? ""}`
        el.addEventListener("mousedown", (event) => event.preventDefault())
        el.addEventListener("click", () =>
          sayOrStop(
            key(),
            () => partText(part),
            () => part.getAttribute("data-timeline-part-id") ?? undefined,
          ),
        )
        // After the copy button's tooltip trigger, which wraps the button.
        const anchor = copyButton.closest("[data-slot=text-part-copy-wrapper] > *") ?? copyButton
        anchor.after(el)
        injected.set(el, key)
        paint(el, key())
      }
    }
    // The question box (CTL-014, READ-024). No plugin hook exists for it either, so this finds it by the
    // app's markup (OpenCode 2.5.1): the box is `[data-component=session-question-dock]`, the question on
    // screen its `[data-slot=question-text]`, each answer a `[data-slot=question-option]` div; the
    // free-text answer is marked `data-custom=true`. The box shows one question at a time and swaps its
    // content as you move between them, so everything is read from it live.
    const DOCK = "[data-component=session-question-dock]"
    const OFFERED = "[data-slot=question-option]:not([data-custom=true])"
    const questionOf = (dock: Element) => dock.querySelector("[data-slot=question-text]")?.textContent?.trim() ?? ""
    const slotText = (option: Element, slot: string) =>
      option.querySelector(`[data-slot=${slot}]`)?.textContent?.trim() ?? ""
    const answersOf = (dock: Element) =>
      [...dock.querySelectorAll(OFFERED)]
        .map((option) => ({ label: slotText(option, "option-label"), description: slotText(option, "option-description") }))
        .filter((answer) => answer.label)
    const questionKey = (dock: Element) => `question:${questionOf(dock)}`
    const askQuestion = (dock: Element, asked: boolean) => (rpc: any, sessionID: string, location: object) =>
      rpc.question({ question: questionOf(dock), answers: answersOf(dock), sessionID, key: questionKey(dock), asked }, location)
    const answerText = (option: Element) =>
      ["option-label", "option-description"]
        .map((slot) => slotText(option, slot))
        .filter(Boolean)
        .join("\n")
    const answerKey = (option: Element) => {
      const dock = option.closest(DOCK)
      return `answer:${dock ? questionOf(dock) : ""}\n${answerText(option)}`
    }
    // Our speakers sit inside rows and a header that pick answers, fold the box and handle keys on press,
    // click and keydown, so none of those may reach them from here. Mouse only: out of Tab order, so focus
    // never lands where the box's own keyboard shortcuts can't reach.
    const speakerButton = (kind: string, idle: string, onClick: () => void) => {
      const el = document.createElement("button")
      el.type = "button"
      el.tabIndex = -1
      el.dataset.speakButton = kind
      el.dataset.speakIdle = idle
      Object.assign(el.style, {
        flex: "0 0 auto",
        alignSelf: "center",
        width: "24px",
        height: "24px",
        padding: "4px",
        border: "0",
        borderRadius: "6px",
        background: "transparent",
        color: "var(--v2-icon-icon-base, currentColor)",
        cursor: "pointer",
      })
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
        el.addEventListener(type, (event) => {
          event.stopPropagation()
          if (type === "mousedown") event.preventDefault()
        })
      el.addEventListener("keydown", (event) => event.stopPropagation())
      el.addEventListener("click", (event) => {
        event.stopPropagation()
        event.preventDefault()
        onClick()
      })
      return el
    }
    const injectAnswers = () => {
      if (!answersOn()) return
      for (const dock of document.querySelectorAll(DOCK)) {
        const text = dock.querySelector("[data-slot=question-text]")
        if (text && !text.querySelector("[data-speak-button]")) {
          const el = speakerButton("answer", ctx.t("question"), () => readOrStop(questionKey(dock), askQuestion(dock, true)))
          Object.assign(el.style, { display: "inline-flex", verticalAlign: "middle", marginInlineStart: "6px" })
          // At the end of the question's last line: inside its last paragraph when it's rendered as Markdown
          // blocks, since appending after a block puts the speaker on a line of its own.
          const blocks = text.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6")
          ;(blocks[blocks.length - 1] ?? text.querySelector("bdi") ?? text).append(el)
          injected.set(el, () => questionKey(dock))
          paint(el, questionKey(dock))
        }
      }
      for (const option of document.querySelectorAll(`${DOCK} ${OFFERED}`)) {
        if (option.querySelector("[data-speak-button]") || !option.querySelector("[data-slot=option-label]")) continue
        const key = () => answerKey(option)
        const el = speakerButton("answer", ctx.t("answer"), () => sayOrStop(key(), () => answerText(option)))
        const shortcut = option.querySelector("[data-slot=question-option-shortcut]")
        if (shortcut?.parentElement === option) shortcut.before(el)
        else option.append(el)
        injected.set(el, key)
        paint(el, key())
      }
    }
    // Reads a question the first time you move to it (READ-024). The one on screen when a box appears was
    // read by the server as the agent asked, so it only counts as heard. Keyed by session, since switching
    // sessions builds a new box.
    const boxes = new WeakSet<Element>()
    const heard = new Set<string>()
    const watchQuestions = () => {
      const session = ctx.sessions.current()
      if (!session) return
      for (const dock of document.querySelectorAll(DOCK)) {
        const question = questionOf(dock)
        if (!question || !dock.querySelector(OFFERED)) continue
        const id = `${session.id}\n${question}`
        const fresh = boxes.has(dock) && !heard.has(id)
        boxes.add(dock)
        if (heard.size > 500) heard.clear()
        heard.add(id)
        if (fresh) {
          const location = { location: { directory: session.directory } }
          void askQuestion(dock, false)(ctx.client.rpc(Speak), session.id, location)
        }
      }
    }
    const inject = () => {
      injectReplies()
      injectAnswers()
      watchQuestions()
      for (const el of injected.keys()) if (!el.isConnected) injected.delete(el)
    }
    let pending = false
    const observer = new MutationObserver(() => {
      if (pending) return
      pending = true
      requestAnimationFrame(() => {
        pending = false
        inject()
      })
    })
    observer.observe(document.body, { childList: true, subtree: true })
    // Untracked so painting the new speakers doesn't make these effects re-run on every reading change.
    createEffect(() => {
      if (replyOn()) untrack(injectReplies)
      else removeInjected("reply")
    })
    createEffect(() => {
      if (answersOn()) untrack(injectAnswers)
      else removeInjected("answer")
    })
    createEffect(() => {
      state()
      for (const [el, key] of injected) paint(el, key())
    })
    ctx.signal.addEventListener("abort", () => {
      observer.disconnect()
      removeInjected("reply")
      removeInjected("answer")
    })

    // Settings has no session, so route to any open session's location, else the server's default.
    const anyLocation = () => {
      const directory = ctx.sessions.current()?.directory ?? (ctx.sessions.list()[0] as any)?.location?.directory
      return directory ? { location: { directory } } : undefined
    }

    // Tell the server which session this window is showing: on every change, every minute (it treats a
    // window silent for two minutes as closed), an empty list for none, and that it closed when it goes away. Sessions in
    // other tabs count as background and stay silent.
    const windowID = crypto.randomUUID()
    const report = (ids: string[], closed = false) =>
      void ctx.client
        .rpc(Speak)
        .openSessions({ window: windowID, ids, ...(closed ? { closed } : {}) }, anyLocation())
        .catch(() => {})
    const openIDs = () => {
      const current = ctx.sessions.current()
      return current ? [current.id] : []
    }
    createEffect(() => report(openIDs()))
    const heartbeat = setInterval(() => {
      report(openIDs())
      refreshProject()
    }, 60_000)
    ctx.signal.addEventListener("abort", () => {
      clearInterval(heartbeat)
      report([], true)
    })
    window.addEventListener("beforeunload", () => report([], true), { signal: ctx.signal })

    const SpeechSettings = () => {
      // Each value is read from the server on open and again after `/speak reset`.
      const reload = (load: () => void) =>
        createEffect(() => {
          resets()
          untrack(load)
        })
      const [speed, setSpeed] = createSignal<string>()
      const [speeds, setSpeeds] = createSignal<number[]>([])
      const [openOnly, setOpenOnly] = createSignal(true)
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .openOnly({}, anyLocation())
          .then((value) => {
            const result = value as { openOnly: boolean }
            return setOpenOnly(result.openOnly)
          })
          .catch(() => {}),
      )
      const chooseOpenOnly = (checked: boolean) => {
        setOpenOnly(checked)
        void ctx.client.rpc(Speak).setOpenOnly({ openOnly: checked }, anyLocation())
      }
      const [announce, setAnnounce] = createSignal(true)
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .announceQuestions({}, anyLocation())
          .then((value) => {
            const result = value as { announceQuestions: boolean }
            return setAnnounce(result.announceQuestions)
          })
          .catch(() => {}),
      )
      const chooseAnnounce = (checked: boolean) => {
        setAnnounce(checked)
        void ctx.client.rpc(Speak).setAnnounceQuestions({ announceQuestions: checked }, anyLocation())
      }
      type Interrupt = "both" | "model" | "user" | "never"
      const [interrupt, setInterrupt] = createSignal<Interrupt>()
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .interrupt({}, anyLocation())
          .then((value) => {
            const result = value as { interrupt: Interrupt }
            return setInterrupt(result.interrupt)
          })
          .catch(() => {}),
      )
      const chooseInterrupt = (value: Interrupt) => {
        setInterrupt(value)
        void ctx.client.rpc(Speak).setInterrupt({ interrupt: value }, anyLocation())
      }
      const [finish, setFinish] = createSignal(false)
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .finishParagraph({}, anyLocation())
          .then((value) => {
            const result = value as { finishParagraph: boolean }
            return setFinish(result.finishParagraph)
          })
          .catch(() => {}),
      )
      const chooseFinish = (checked: boolean) => {
        setFinish(checked)
        void ctx.client.rpc(Speak).setFinishParagraph({ finishParagraph: checked }, anyLocation())
      }
      const [streaming, setStreaming] = createSignal(true)
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .streaming({}, anyLocation())
          .then((value) => {
            const result = value as { streaming: boolean }
            return setStreaming(result.streaming)
          })
          .catch(() => {}),
      )
      const chooseStreaming = (checked: boolean) => {
        setStreaming(checked)
        void ctx.client.rpc(Speak).setStreaming({ streaming: checked }, anyLocation())
      }
      const [mode, setMode] = createSignal<"first" | "full" | "all">()
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .mode({}, anyLocation())
          .then((value) => {
            const result = value as { mode: "first" | "full" | "all" }
            return setMode(result.mode)
          })
          .catch(() => {}),
      )
      const chooseMode = (value: "first" | "full" | "all") => {
        setMode(value)
        void ctx.client.rpc(Speak).setMode({ mode: value }, anyLocation())
      }
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .speed({}, anyLocation())
          .then((value) => {
            const result = value as { speed: number; speeds: number[] }
            setSpeeds(result.speeds)
            setSpeed(String(result.speed))
          })
          .catch(() => {}),
      )
      const choose = (value: string) => {
        setSpeed(value)
        void ctx.client.rpc(Speak).setSpeed({ speed: Number(value) }, anyLocation())
      }
      // SET-010, SET-011: installed voices only. The app's Select shows "" as no choice, so "Same as
      // primary" (the server's "") uses a value no voice can have: voice names never contain "/".
      const SAME = "/same"
      const [voices, setVoices] = createSignal<string[]>([])
      const [voicesDir, setVoicesDir] = createSignal("")
      const [voice, setVoice] = createSignal<string>()
      const [secondary, setSecondary] = createSignal<string>(SAME)
      reload(() => {
        const rpc = ctx.client.rpc(Speak)
        void rpc
          .voices({}, anyLocation())
          .then((value) => {
            const result = value as { voices: string[]; voicesDir: string }
            setVoices(result.voices)
            setVoicesDir(result.voicesDir)
          })
          .catch(() => {})
        void rpc
          .voice({}, anyLocation())
          .then((value) => setVoice((value as { voice: string }).voice))
          .catch(() => {})
        void rpc
          .secondaryVoice({}, anyLocation())
          .then((value) => setSecondary((value as { secondaryVoice: string }).secondaryVoice || SAME))
          .catch(() => {})
      })
      const chooseVoice = (value: string) => {
        setVoice(value)
        void ctx.client.rpc(Speak).setVoice({ voice: value }, anyLocation())
        if (secondary() === value) chooseSecondary(SAME)
      }
      // READ-031, SET-013: the server's 0 is "Same as primary".
      const [secondarySpeed, setSecondarySpeed] = createSignal<string>(SAME)
      reload(() =>
        void ctx.client
          .rpc(Speak)
          .secondarySpeed({}, anyLocation())
          .then((value) => {
            const result = value as { secondarySpeed: number }
            setSecondarySpeed(result.secondarySpeed ? String(result.secondarySpeed) : SAME)
          })
          .catch(() => {}),
      )
      const chooseSecondarySpeed = (value: string) => {
        setSecondarySpeed(value)
        const secondarySpeed = value === SAME ? 0 : Number(value)
        void ctx.client.rpc(Speak).setSecondarySpeed({ secondarySpeed }, anyLocation())
      }
      const chooseSecondary = (value: string) => {
        setSecondary(value)
        void ctx.client.rpc(Speak).setSecondaryVoice({ secondaryVoice: value === SAME ? "" : value }, anyLocation())
      }
      // Lists the current voice even when the folder can't be read, so the select never shows blank.
      const voiceOptions = () => {
        const names = voices()
        const current = voice()
        return (current && !names.includes(current) ? [current, ...names] : names).map((name) => ({ value: name, label: name }))
      }
      const link = (url: string) => (
        <a
          href={url}
          onClick={(event) => {
            event.preventDefault()
            ctx.system.openExternal(url)
          }}
        >
          {url.replace(/^https:\/\//, "")}
        </a>
      )
      return (
        <ctx.ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
          <ctx.ui.SettingsSection>
            <ctx.ui.SettingsRow
              id="mode"
              title={ctx.t("settings.mode")}
              description={ctx.t("settings.mode.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.mode")}
                options={[
                  { value: "first" as const, label: ctx.t("settings.mode.first") },
                  { value: "full" as const, label: ctx.t("settings.mode.full") },
                  { value: "all" as const, label: ctx.t("settings.mode.all") },
                ]}
                value={mode()}
                onChange={chooseMode}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="streaming"
              title={ctx.t("settings.streaming")}
              description={ctx.t("settings.streaming.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.streaming")}
                hideLabel
                checked={streaming()}
                onChange={chooseStreaming}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="interrupt"
              title={ctx.t("settings.interrupt")}
              description={ctx.t("settings.interrupt.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.interrupt")}
                options={(["both", "model", "user", "never"] as const).map((value) => ({
                  value,
                  label: ctx.t(`settings.interrupt.${value}`),
                }))}
                value={interrupt()}
                onChange={chooseInterrupt}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="finish"
              title={ctx.t("settings.finish")}
              description={ctx.t("settings.finish.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.finish")}
                hideLabel
                checked={finish()}
                onChange={chooseFinish}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="voice"
              title={ctx.t("settings.voice")}
              description={ctx.t("settings.voice.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.voice")}
                options={voiceOptions()}
                value={voice()}
                onChange={chooseVoice}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="speed"
              title={ctx.t("settings.speed")}
              description={ctx.t("settings.speed.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.speed")}
                options={speeds().map((s) => ({ value: String(s), label: `${s}x` }))}
                value={speed()}
                onChange={choose}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="secondaryVoice"
              title={ctx.t("settings.secondary")}
              description={ctx.t("settings.secondary.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.secondary")}
                options={[
                  { value: SAME, label: ctx.t("settings.secondary.same") },
                  ...[...new Set([...voices(), secondary()])]
                    .filter((name) => name !== SAME && name !== voice())
                    .map((name) => ({ value: name, label: name })),
                ]}
                value={secondary()}
                onChange={chooseSecondary}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="secondarySpeed"
              title={ctx.t("settings.secondarySpeed")}
              description={ctx.t("settings.secondarySpeed.description")}
            >
              <ctx.ui.Select
                label={ctx.t("settings.secondarySpeed")}
                options={[
                  { value: SAME, label: ctx.t("settings.secondary.same") },
                  ...speeds().map((s) => ({ value: String(s), label: `${s}x` })),
                ]}
                value={secondarySpeed()}
                onChange={chooseSecondarySpeed}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="voices"
              title={ctx.t("settings.voices")}
              description={
                <>
                  {ctx.t("settings.voices.listen")} {link("https://rhasspy.github.io/piper-samples")}.{" "}
                  {ctx.t("settings.voices.download")} {link("https://huggingface.co/rhasspy/piper-voices")}{" "}
                  {ctx.t("settings.voices.into")} {voicesDir()}, {ctx.t("settings.voices.reopen")}
                </>
              }
            />
            <ctx.ui.SettingsRow
              id="selection"
              title={ctx.t("settings.selection")}
              description={ctx.t("settings.selection.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.selection")}
                hideLabel
                checked={ctx.stores.prefs.value.selectionButton}
                onChange={(checked) => {
                  ctx.stores.prefs.update((draft) => {
                    draft.selectionButton = checked
                  })
                  if (!checked) hide()
                }}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="openOnly"
              title={ctx.t("settings.openOnly")}
              description={ctx.t("settings.openOnly.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.openOnly")}
                hideLabel
                checked={openOnly()}
                onChange={chooseOpenOnly}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="announce"
              title={ctx.t("settings.announce")}
              description={ctx.t("settings.announce.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.announce")}
                hideLabel
                checked={announce()}
                onChange={chooseAnnounce}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="reply"
              title={ctx.t("settings.reply")}
              description={ctx.t("settings.reply.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.reply")}
                hideLabel
                checked={ctx.stores.reply.value.enabled}
                onChange={(checked) => ctx.stores.reply.set({ enabled: checked })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow
              id="answer"
              title={ctx.t("settings.answer")}
              description={ctx.t("settings.answer.description")}
            >
              <ctx.ui.Switch
                label={ctx.t("settings.answer")}
                hideLabel
                checked={ctx.stores.answers.value.enabled}
                onChange={(checked) => ctx.stores.answers.set({ enabled: checked })}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
        </ctx.ui.SettingsLayout>
      )
    }

    ctx.add(SettingsPage, {
      id: "speech",
      icon: ctx.icons.speaker,
      get title() {
        return ctx.t("settings.title")
      },
      get entries() {
        return [
          { id: "mode", title: ctx.t("settings.mode"), keywords: "speech mode read aloud paragraph full every message" },
          { id: "interrupt", title: ctx.t("settings.interrupt"), keywords: "speech stop interrupt cut off queue" },
          { id: "finish", title: ctx.t("settings.finish"), keywords: "speech paragraph finish stop switch pause" },
          { id: "voice", title: ctx.t("settings.voice"), keywords: "speech voice piper primary final reply" },
          { id: "speed", title: ctx.t("settings.speed"), keywords: "speech voice speak read aloud rate fast" },
          { id: "secondaryVoice", title: ctx.t("settings.secondary"), keywords: "speech voice piper secondary updates progress" },
          { id: "secondarySpeed", title: ctx.t("settings.secondarySpeed"), keywords: "speech voice secondary updates speed rate pace" },
          { id: "voices", title: ctx.t("settings.voices"), keywords: "speech voice piper download install samples" },
          { id: "selection", title: ctx.t("settings.selection"), keywords: "speech speaker selection select quote" },
          { id: "reply", title: ctx.t("settings.reply"), keywords: "speech speaker reply response copy" },
          { id: "answer", title: ctx.t("settings.answer"), keywords: "speech speaker question answer option" },
          { id: "openOnly", title: ctx.t("settings.openOnly"), keywords: "speech open sessions background tabs" },
          { id: "announce", title: ctx.t("settings.announce"), keywords: "speech question background sessions subagent" },
        ]
      },
      render: () => <SpeechSettings />,
    })

    ctx.add(Slot, {
      at: "session.header",
      render: (input) => {
        onMount(() => refresh(input.session))
        const label = () => (reading() ? ctx.t("stop") : ctx.t("replay"))
        return (
          <ctx.ui.Tooltip value={label()}>
            <ctx.ui.IconButton
              icon={reading() ? ctx.icons.speaking : ctx.icons.speaker}
              label={label()}
              pressed={reading()}
              variant="ghost-muted"
              size="small"
              onClick={() => toggle(input.session)}
            />
          </ctx.ui.Tooltip>
        )
      },
    })
  },
})
