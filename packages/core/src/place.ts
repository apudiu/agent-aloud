// Where the daemon listens. No imports, so a host's window bundle can carry it.

// By user ID rather than XDG_RUNTIME_DIR, so hosts started in different environments share one daemon.
export const speechDirFor = (uid: number, exists: (path: string) => boolean) =>
  exists(`/run/user/${uid}`) ? `/run/user/${uid}/agent-aloud` : `/tmp/agent-aloud-${uid}`

export const socketPath = (dir: string) => `${dir}/speech.sock`
