// Scans the lines the staged diff adds for what must never be committed (AGENTS.md → Never), so the full
// diff needn't be read. Exit 1 on a finding. Usage: bun tools/agent-hooks/stagedcheck.ts
import { stagedCheck } from "./lib.ts"

const findings = stagedCheck()
for (const finding of findings) console.log(`leak: ${finding}`)
if (!findings.length) console.log("stagedcheck: clean")
process.exitCode = findings.length ? 1 : 0
