// What the daemon's `/settings` answers (settingsView in packages/core/src/commands.ts).
export type Settings = {
  mode: string
  interrupt: string
  finishParagraph: boolean
  voice: string
  speed: number
  // Empty and 0 mean "Same as primary".
  secondaryVoice: string
  secondarySpeed: number
  openOnly: boolean
  announceQuestions: boolean
  streaming: boolean
  replyButton: boolean
  answerButton: boolean
  voices: string[]
  speeds: number[]
  voicesDir: string
}

declare module 'claude-code' {
  interface PluginState {
    'agent-aloud': {
      // Whether a speaker's reading plays, by the speaker's key.
      playing: StateFamily<boolean>
      // The key that plays, to take its mark away after a reload.
      playingKey: string
      // When the user last used this tab (READ-037); outlives a reload.
      usedAt: number
      // Which speakers are shown here (SET-018).
      speakers: { reply: boolean; answer: boolean }
      // What the settings pane shows.
      settings: Settings
    }
  }
}
