// Contract between the server part (which owns playback) and the desktop button.
import { Rpc } from "@opencode/plugin/rpc"

const state = {
  type: "object",
  properties: { speaking: { type: "boolean" }, sessionID: { type: "string" }, key: { type: "string" } },
  required: ["speaking"],
  additionalProperties: false,
} as const

const empty = { type: "object", additionalProperties: false } as const

export interface SpeakState {
  speaking: boolean
  // The session whose reply is playing; absent for confirmations without one.
  sessionID?: string
  // The `key` the reading was asked for with, so the speaker button that started it pulses.
  key?: string
}

export const Speak = Rpc.define({
  id: "speak",
  methods: {
    status: { input: empty, output: state },
    stop: { input: empty, output: empty },
    // Speaks text the user picked, such as a selection in the timeline. `key` comes back in the state;
    // `partID` names the reply part it comes from, so an update keeps its voice.
    say: {
      input: {
        type: "object",
        properties: {
          text: { type: "string" },
          sessionID: { type: "string" },
          key: { type: "string" },
          partID: { type: "string" },
        },
        required: ["text"],
        additionalProperties: false,
      },
      output: empty,
    },
    // A question shown in the desktop app's question box, with all its answers: one the user moved
    // to (read where automatic reading is on), or one the question speaker asked for (`asked`).
    question: {
      input: {
        type: "object",
        properties: {
          question: { type: "string" },
          answers: {
            type: "array",
            items: {
              type: "object",
              properties: { label: { type: "string" }, description: { type: "string" } },
              required: ["label"],
              additionalProperties: false,
            },
          },
          sessionID: { type: "string" },
          key: { type: "string" },
          asked: { type: "boolean" },
        },
        required: ["question", "answers"],
        additionalProperties: false,
      },
      output: empty,
    },
    // The chosen speed preset and the presets on offer, for the Settings page.
    speed: {
      input: empty,
      output: {
        type: "object",
        properties: { speed: { type: "number" }, speeds: { type: "array", items: { type: "number" } } },
        required: ["speed", "speeds"],
        additionalProperties: false,
      },
    },
    setSpeed: {
      input: {
        type: "object",
        properties: { speed: { type: "number" } },
        required: ["speed"],
        additionalProperties: false,
      },
      output: empty,
    },
    // When a new model message cuts in: finish the current paragraph first, or stop at once.
    finishParagraph: {
      input: empty,
      output: {
        type: "object",
        properties: { finishParagraph: { type: "boolean" } },
        required: ["finishParagraph"],
        additionalProperties: false,
      },
    },
    setFinishParagraph: {
      input: {
        type: "object",
        properties: { finishParagraph: { type: "boolean" } },
        required: ["finishParagraph"],
        additionalProperties: false,
      },
      output: empty,
    },
    // What stops a reading in progress: "both", "model" message, "user" prompt, or "never".
    interrupt: {
      input: empty,
      output: {
        type: "object",
        properties: { interrupt: { type: "string", enum: ["both", "model", "user", "never"] } },
        required: ["interrupt"],
        additionalProperties: false,
      },
    },
    setInterrupt: {
      input: {
        type: "object",
        properties: { interrupt: { type: "string", enum: ["both", "model", "user", "never"] } },
        required: ["interrupt"],
        additionalProperties: false,
      },
      output: empty,
    },
    // What is read automatically: "first" paragraph, "full" final reply, or "all" messages live.
    mode: {
      input: empty,
      output: {
        type: "object",
        properties: { mode: { type: "string", enum: ["first", "full", "all"] } },
        required: ["mode"],
        additionalProperties: false,
      },
    },
    setMode: {
      input: {
        type: "object",
        properties: { mode: { type: "string", enum: ["first", "full", "all"] } },
        required: ["mode"],
        additionalProperties: false,
      },
      output: empty,
    },
    // This project's .speak.jsonc overrides (valid keys only), so the speaker buttons can follow them.
    project: {
      input: empty,
      output: {
        type: "object",
        properties: {
          enabled: { type: "boolean" },
          mode: { type: "string", enum: ["first", "full", "all"] },
          interrupt: { type: "string", enum: ["both", "model", "user", "never"] },
          finishParagraph: { type: "boolean" },
          speed: { type: "number" },
          voice: { type: "string" },
          secondaryVoice: { type: "string" },
          secondarySpeed: { type: "number" },
          selectionButton: { type: "boolean" },
          replyButton: { type: "boolean" },
          answerButton: { type: "boolean" },
        },
        additionalProperties: false,
      },
    },
    // The voices installed in the voices folder (shown with ~), for the Speech page.
    voices: {
      input: empty,
      output: {
        type: "object",
        properties: { voices: { type: "array", items: { type: "string" } }, voicesDir: { type: "string" } },
        required: ["voices", "voicesDir"],
        additionalProperties: false,
      },
    },
    // The primary voice (READ-012); only installed voices are saved.
    voice: {
      input: empty,
      output: {
        type: "object",
        properties: { voice: { type: "string" } },
        required: ["voice"],
        additionalProperties: false,
      },
    },
    setVoice: {
      input: {
        type: "object",
        properties: { voice: { type: "string" } },
        required: ["voice"],
        additionalProperties: false,
      },
      output: empty,
    },
    // The voice for updates (READ-026); "" means the same as primary.
    secondaryVoice: {
      input: empty,
      output: {
        type: "object",
        properties: { secondaryVoice: { type: "string" } },
        required: ["secondaryVoice"],
        additionalProperties: false,
      },
    },
    setSecondaryVoice: {
      input: {
        type: "object",
        properties: { secondaryVoice: { type: "string" } },
        required: ["secondaryVoice"],
        additionalProperties: false,
      },
      output: empty,
    },
    // The updates' speed preset (READ-031); 0 means the same as the primary speed.
    secondarySpeed: {
      input: empty,
      output: {
        type: "object",
        properties: { secondarySpeed: { type: "number" } },
        required: ["secondarySpeed"],
        additionalProperties: false,
      },
    },
    setSecondarySpeed: {
      input: {
        type: "object",
        properties: { secondarySpeed: { type: "number" } },
        required: ["secondarySpeed"],
        additionalProperties: false,
      },
      output: empty,
    },
    // Each desktop window reports the sessions it has open, so automatic reading can skip background ones.
    openSessions: {
      input: {
        type: "object",
        properties: {
          window: { type: "string" },
          ids: { type: "array", items: { type: "string" } },
          closed: { type: "boolean" },
        },
        required: ["window", "ids"],
        additionalProperties: false,
      },
      output: empty,
    },
    openOnly: {
      input: empty,
      output: {
        type: "object",
        properties: { openOnly: { type: "boolean" } },
        required: ["openOnly"],
        additionalProperties: false,
      },
    },
    setOpenOnly: {
      input: {
        type: "object",
        properties: { openOnly: { type: "boolean" } },
        required: ["openOnly"],
        additionalProperties: false,
      },
      output: empty,
    },
    // Say "<session> has a question." for questions in sessions that aren't read automatically.
    announceQuestions: {
      input: empty,
      output: {
        type: "object",
        properties: { announceQuestions: { type: "boolean" } },
        required: ["announceQuestions"],
        additionalProperties: false,
      },
    },
    setAnnounceQuestions: {
      input: {
        type: "object",
        properties: { announceQuestions: { type: "boolean" } },
        required: ["announceQuestions"],
        additionalProperties: false,
      },
      output: empty,
    },
    // Read a message while it is written (READ-042).
    streaming: {
      input: empty,
      output: {
        type: "object",
        properties: { streaming: { type: "boolean" } },
        required: ["streaming"],
        additionalProperties: false,
      },
    },
    setStreaming: {
      input: {
        type: "object",
        properties: { streaming: { type: "boolean" } },
        required: ["streaming"],
        additionalProperties: false,
      },
      output: empty,
    },
  },
  events: {
    changed: { schema: state },
    // `/speak reset` ran: the desktop app switches its speaker buttons back on and reloads the Settings page.
    reset: { schema: empty },
  },
})
