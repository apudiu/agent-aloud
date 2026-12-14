// Claude Code Stop hook. Warn-only: shows a reminder, never blocks the stop.
import { stopReminder } from "./lib.ts"

try {
  const input = JSON.parse(await Bun.stdin.text())
  const reminder = input?.stop_hook_active ? undefined : stopReminder()
  if (reminder) console.log(JSON.stringify({ systemMessage: reminder }))
} catch {
  // A hook must never break the session.
}
