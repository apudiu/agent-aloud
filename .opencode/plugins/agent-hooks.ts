// OpenCode version of the agent hooks (session brief, task nudge, stop reminder), loaded for sessions in
// this repo. The checks live in tools/agent-hooks/lib.ts, shared with the Claude Code hooks.
import { ROOT, sessionBrief, stopReminder, taskNudge } from "../../tools/agent-hooks/lib.ts"

const BRIEF_KEY = "agent-hooks.brief"
const STOP_KEY = "agent-hooks.stop-reminder"
const EDIT_TOOLS = new Set(["edit", "write"])

const inRepo = (dir?: string) => !!dir && (dir === ROOT || dir.startsWith(`${ROOT}/`))

export default {
  id: "agent-aloud.agent-hooks",
  async setup(ctx: any) {
    // Every plugin instance sees every session's events, so act only on top-level sessions in this repo.
    const ownSession = async (sessionID: string) => {
      const response = await ctx.session.get({ sessionID })
      const session = response?.data ?? response
      return session && !session.parentID && inRepo(session.location?.directory)
    }

    // Task nudge: warn-only, appended to the edit's tool result so the model sees it.
    await ctx.tool.hook("execute.after", (event: any) => {
      if (event.status !== "completed" || !EDIT_TOOLS.has(event.tool)) return
      const path = event.input?.path ?? event.input?.filePath
      const warning = typeof path === "string" ? taskNudge(path) : undefined
      if (!warning) return
      const content = event.result?.content
      event.result = {
        ...event.result,
        content:
          typeof content === "string" || content === undefined
            ? `${content ?? ""}\n\n${warning}`.trim()
            : [...content, { type: "text", text: warning }],
      }
    })

    // Session brief: refreshed on every prompt, before its first model request. session.created isn't
    // used because this repo's location may load only after the session is created, missing the event.
    await ctx.session.hook("prompt", async (event: any) => {
      try {
        if (await ownSession(event.sessionID))
          await ctx.session.instructions.entry.put({ sessionID: event.sessionID, key: BRIEF_KEY, value: sessionBrief() })
      } catch {
        // A hook must never break the session.
      }
    })

    const controller = new AbortController()
    void (async () => {
      const events = ctx.event.subscribe({ types: ["session.execution.succeeded"], signal: controller.signal })
      for await (const event of events) {
        try {
          const { sessionID } = event.data
          // Stop reminder: shown to the model on its next turn; cleared once the task file is updated.
          if (!(await ownSession(sessionID))) continue
          const reminder = stopReminder()
          if (reminder) await ctx.session.instructions.entry.put({ sessionID, key: STOP_KEY, value: reminder })
          else await ctx.session.instructions.entry.remove({ sessionID, key: STOP_KEY }).catch(() => {})
        } catch {
          // A hook must never break the session.
        }
      }
    })().catch(() => {})

    return () => controller.abort()
  },
}
