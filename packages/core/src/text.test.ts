import { expect, test } from "bun:test"
import { announcement, firstParagraph, questionReading, wholeReply, writtenSoFar } from "./text.ts"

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

// READ-042
test("a message in writing: every paragraph as it will be once whole, and none before a second begins", () => {
  const whole = "## Title\n\nOne\nline.\n\n```sh\necho a\n\necho b\n```\n\n| a | b |\n|---|---|\n\n- two\n- three\n\n---\n\nFour ```x``` five.\n\n````md\n```\n\nin\n```\n````\n\nLast."
  const paragraphs = wholeReply(whole).split("\n")
  let before = 0
  for (let end = 1; end <= whole.length; end++) {
    const now = writtenSoFar(whole.slice(0, end)).split("\n").filter(Boolean)
    expect(now).toEqual(paragraphs.slice(0, now.length))
    expect(now.length).toBeGreaterThanOrEqual(before)
    before = now.length
  }
  expect(before).toBe(paragraphs.length - 1)
  // Neither code nor a table makes a second paragraph.
  expect(writtenSoFar("Running this:\n\n```sh\nls\n\nls")).toBe("")
  expect(writtenSoFar("The result:\n\n| a |")).toBe("")
  expect(writtenSoFar("One.\n\nT")).toBe("One.")
})
