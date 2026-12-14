// Desktop part: a session header button and palette commands. The button reads the last reply aloud
// (`/speak again`), shows an animated icon while that session's reply plays, and stops it when clicked again.
// "Read selection aloud" reads the selected text; it has no default keybind (set one in Settings > Shortcuts).
import { createEffect, createSignal, onMount } from "solid-js"
import { Schema } from "effect"
import { Command, Plugin, SettingsPage, Slot, Store } from "@opencode/plugin/gui"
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
  },
  i18n: {
    en: {
      replay: "Read last reply aloud",
      stop: "Stop reading",
      selection: "Read selection aloud",
      "selection.empty": "Select some text to read aloud first",
      "settings.title": "Speech",
      "settings.description": "Replies read aloud with Piper",
      "settings.mode": "Read aloud",
      "settings.mode.description": "What is read automatically in projects where /speak is on.",
      "settings.mode.first": "First paragraph of the final reply",
      "settings.mode.full": "Full final reply",
      "settings.mode.all": "Every message as it's written",
      "settings.interrupt": "Stop reading when",
      "settings.interrupt.description": "What cuts off a reading in progress. Otherwise new messages wait their turn.",
      "settings.interrupt.both": "A new message or your prompt",
      "settings.interrupt.model": "A new message from the model",
      "settings.interrupt.user": "You send a prompt",
      "settings.interrupt.never": "Never",
      "settings.finish": "Finish the paragraph first",
      "settings.finish.description":
        "When a new model message stops a reading, finish the current paragraph before switching. Off stops at once. Either way, the new message starts after half a second of silence.",
      "settings.speed": "Speed",
      "settings.speed.description": "Applies from the next reading. Above 2x, ffmpeg speeds the voice up further.",
      "settings.selection": "Speaker on text selection",
      "settings.selection.description": "Show a speaker button next to Quote when you select text in a session.",
      "settings.reply": "Speaker under replies",
      "settings.reply.description": "Show a speaker button next to the copy button under each reply.",
      "settings.openOnly": "Only the session you're viewing",
      "settings.openOnly.description":
        "Read replies automatically only for the session on screen. Sessions in other tabs stay silent. Turn off to also hear sessions used from the terminal UI.",
    },
  },
  setup(ctx) {
    const [state, setState] = createSignal<SpeakState>({ speaking: false })
    // The current project's .speak.jsonc overrides; they win over the switches on Settings > Speech.
    const [projectFile, setProjectFile] = createSignal<{ selectionButton?: boolean; replyButton?: boolean }>({})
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

    // Any reading counts, whichever session it came from, so the header button can always stop it.
    const reading = () => state().speaking
    const speak = (session: SessionLike) => session.server.client.rpc(Speak)

    ctx.client.rpc(Speak).events.on("changed", (event) => void setState(event.data as unknown as SpeakState), {
      signal: ctx.signal,
    })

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

    // Opening the palette moves focus to its input and collapses the page selection, so keep the
    // last non-empty one until the user deselects outside a text field.
    let lastSelection = ""
    document.addEventListener(
      "selectionchange",
      () => {
        const text = window.getSelection()?.toString().trim() ?? ""
        const editing = document.activeElement?.matches("input, textarea, [contenteditable]") ?? false
        if (text) lastSelection = text
        else if (!editing) lastSelection = ""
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
            const text = window.getSelection()?.toString().trim() || lastSelection
            if (!text) {
              ctx.toast.show({ title: ctx.t("selection.empty") })
              return
            }
            void speak(session).say({ text, sessionID: session.id }, location)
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
        else if (buttonText) void ctx.client.rpc(Speak).say({ text: buttonText, sessionID: session.id }, location)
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
    let readingPart: string | undefined
    const injected = new Set<HTMLButtonElement>()
    const partText = (part: Element) => {
      const copy = part.cloneNode(true) as HTMLElement
      copy.querySelectorAll("pre, table, button, [data-slot=text-part-copy-wrapper]").forEach((e) => e.remove())
      document.body.appendChild(copy)
      copy.style.cssText = "position:fixed;left:-99999px;top:0;white-space:normal"
      const text = copy.innerText
      copy.remove()
      return text
    }
    const paint = (el: HTMLButtonElement) => {
      const active = state().speaking && readingPart !== undefined && el.dataset.speakPart === readingPart
      el.innerHTML = active ? speaking : speaker
      el.querySelector("svg")?.setAttribute("style", "display:block;width:16px;height:16px")
      el.setAttribute("aria-label", active ? ctx.t("stop") : ctx.t("replay"))
      el.title = el.getAttribute("aria-label")!
    }
    const removeInjected = () => {
      for (const el of injected) el.remove()
      injected.clear()
    }
    const inject = () => {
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
        el.dataset.speakButton = ""
        el.dataset.speakPart = part.getAttribute("data-timeline-part-id") ?? ""
        el.addEventListener("mousedown", (event) => event.preventDefault())
        el.addEventListener("click", () => {
          const session = ctx.sessions.current()
          if (!session) return
          const location = { location: { directory: session.directory } }
          if (state().speaking && readingPart === el.dataset.speakPart) {
            void ctx.client.rpc(Speak).stop({}, location)
            return
          }
          readingPart = el.dataset.speakPart
          void ctx.client.rpc(Speak).say({ text: partText(part), sessionID: session.id }, location)
        })
        // After the copy button's tooltip trigger, which wraps the button.
        const anchor = copyButton.closest("[data-slot=text-part-copy-wrapper] > *") ?? copyButton
        anchor.after(el)
        injected.add(el)
        paint(el)
      }
      for (const el of injected) if (!el.isConnected) injected.delete(el)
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
    createEffect(() => {
      if (replyOn()) inject()
      else removeInjected()
    })
    createEffect(() => {
      if (!state().speaking) readingPart = undefined
      for (const el of injected) paint(el)
    })
    ctx.signal.addEventListener("abort", () => {
      observer.disconnect()
      removeInjected()
    })

    // Settings has no session, so route to any open session's location, else the server's default.
    const anyLocation = () => {
      const directory = ctx.sessions.current()?.directory ?? (ctx.sessions.list()[0] as any)?.location?.directory
      return directory ? { location: { directory } } : undefined
    }

    // Tell the server which session this window is showing: on every change, every minute (it treats a
    // window silent for two minutes as closed), and an empty list when the window goes away. Sessions in
    // other tabs count as background and stay silent.
    const windowID = crypto.randomUUID()
    const report = (ids: string[]) =>
      void ctx.client
        .rpc(Speak)
        .openSessions({ window: windowID, ids }, anyLocation())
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
      report([])
    })
    window.addEventListener("beforeunload", () => report([]), { signal: ctx.signal })

    const SpeechSettings = () => {
      const [speed, setSpeed] = createSignal<string>()
      const [speeds, setSpeeds] = createSignal<number[]>([])
      const [openOnly, setOpenOnly] = createSignal(true)
      onMount(() =>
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
      type Interrupt = "both" | "model" | "user" | "never"
      const [interrupt, setInterrupt] = createSignal<Interrupt>()
      onMount(() =>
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
      const [finish, setFinish] = createSignal(true)
      onMount(() =>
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
      const [mode, setMode] = createSignal<"first" | "full" | "all">()
      onMount(() =>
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
      onMount(() =>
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
          { id: "speed", title: ctx.t("settings.speed"), keywords: "speech voice speak read aloud rate fast" },
          { id: "selection", title: ctx.t("settings.selection"), keywords: "speech speaker selection select quote" },
          { id: "reply", title: ctx.t("settings.reply"), keywords: "speech speaker reply response copy" },
          { id: "openOnly", title: ctx.t("settings.openOnly"), keywords: "speech open sessions background tabs" },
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
