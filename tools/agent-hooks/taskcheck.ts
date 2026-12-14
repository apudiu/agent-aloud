// Task and PRD lint. Task findings are warnings; PRD ID registry findings are errors (exit 1).
// Usage: bun tools/agent-hooks/taskcheck.ts
import { nextTaskId, prdErrors, taskWarnings, uncommittedWarnings } from "./lib.ts"

const warnings = [...taskWarnings(), ...uncommittedWarnings()]
const errors = prdErrors()
for (const warning of warnings) console.log(`warning: ${warning}`)
for (const error of errors) console.log(`error: ${error}`)
if (!warnings.length && !errors.length) console.log("taskcheck: clean")
console.log(`next free task ID: ${nextTaskId()}`)
process.exitCode = errors.length ? 1 : 0
