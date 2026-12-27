import { expect, test } from "bun:test"
import { announcement, firstParagraph, questionReading, wholeReply } from "./text.ts"

// READ-003. The full clean-up cases are in packages/opencode/index.test.ts until that package moves here.
test("Markdown reads as prose", () => {
  const reply = "## Result\n\nThe **build** passed, see [the log](https://e.com/l).\n\n```sh\nx\n```\n\n- one\n- two"
  expect(firstParagraph(reply)).toBe("The build passed, see the log.")
  expect(wholeReply(reply)).toBe("Result.\nThe build passed, see the log.\none. two")
})

// READ-025, READ-017
test("questions and announcements", () => {
  expect(questionReading("Which?", [{ label: "Fast (Recommended)", description: "Less checking" }, { label: "Slow" }])).toBe(
    "Which?\nRecommended: Fast. Less checking.",
  )
  expect(announcement("Fix it.")).toBe("Fix it has a question.")
})
