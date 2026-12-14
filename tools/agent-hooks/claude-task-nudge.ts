// Claude Code PreToolUse hook (Write|Edit|MultiEdit). Warn-only: never blocks, always exits 0.
import { taskNudge } from "./lib.ts"

try {
  const input = JSON.parse(await Bun.stdin.text())
  const path: string | undefined = input?.tool_input?.file_path
  const warning = path ? taskNudge(path) : undefined
  if (warning)
    console.log(
      JSON.stringify({
        systemMessage: warning,
        hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: warning },
      }),
    )
} catch {
  // A hook must never break the session.
}
