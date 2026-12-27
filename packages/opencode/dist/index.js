// @bun
// index.ts
import { homedir as homedir2 } from "os";

// ../core/src/client.ts
import { spawn } from "child_process";
import { join as join2 } from "path";
import { fileURLToPath } from "url";

// ../core/src/protocol.ts
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, renameSync, rmSync, statSync } from "fs";
import { join } from "path";

// ../core/src/place.ts
var speechDirFor = (uid, exists) => exists(`/run/user/${uid}`) ? `/run/user/${uid}/agent-aloud` : `/tmp/agent-aloud-${uid}`;
var socketPath = (dir) => `${dir}/speech.sock`;

// ../core/src/protocol.ts
var VERSION = 8;
var PROTOCOL = 1;
var HEARTBEAT_MS = 20000;
var speechDir = () => speechDirFor(process.getuid(), existsSync);
function ensureDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 448 });
  if (!ours(dir))
    throw new Error(`${dir} must be a directory only its owner can use`);
}
function ours(dir) {
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  return !!stat && stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 63);
}
var LOG_CAP = 256 * 1024;
var logPath = (dir) => join(dir, "speech.log");
function log(dir, message) {
  try {
    if (!ours(dir))
      return;
    const path = logPath(dir);
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > LOG_CAP) {
      rmSync(`${path}.old`, { force: true });
      renameSync(path, `${path}.old`);
    }
    appendFileSync(path, `${new Date().toISOString()} ${message}
`);
  } catch {}
}

// ../core/src/client.ts
var START_MS = 3000;
var POLL_MS = 50;
var RESPAWN_MS = 500;
var REQUEST_MS = 2000;
var RECONNECT_MS = 2000;
function createClient(options) {
  const { id, onState, onStopped, onClosed, dir = speechDir(), bun = process.execPath, env = process.env } = options;
  const unix = socketPath(dir);
  let state = { speaking: false };
  let queue = [];
  let pumping = false;
  let connecting;
  let draining = false;
  let drops = 0;
  const closedQuestions = new Set;
  let stream;
  let reconnect;
  let stopping = Promise.resolve();
  let closed = false;
  const setState = (next) => {
    if (!next.speaking && !state.speaking)
      return;
    state = next;
    onState(next);
  };
  const request = async (path, body) => {
    if (!ours(dir))
      throw Object.assign(new Error(`${dir} is missing or not this user's`), { code: "ENOENT" });
    return fetch(`http://speech${path}`, {
      unix,
      signal: AbortSignal.timeout(REQUEST_MS),
      ...body && { method: "POST", body: JSON.stringify(body) }
    });
  };
  function lost(controller) {
    if (!controller || stream !== controller)
      return;
    stream = undefined;
    draining = false;
    controller.abort();
    setState({ speaking: false });
    if (closed)
      return;
    clearInterval(reconnect);
    reconnect = setInterval(() => {
      if (!connecting && !stream)
        connect(false);
    }, RECONNECT_MS);
    reconnect.unref?.();
  }
  function spawnDaemon() {
    ensureDir(dir);
    const daemon = [bun, "--no-env-file", "--config=/dev/null", fileURLToPath(new URL("./daemon.ts", import.meta.url)), dir];
    const child = spawn("setsid", ["-f", "flock", "-n", "-o", join2(dir, "lock"), ...daemon], {
      cwd: dir,
      stdio: "ignore",
      env: { ...env, BUN_BE_BUN: "1" }
    });
    child.on("error", (err) => log(dir, `[client] can't start the daemon: ${err.message}`));
  }
  async function listen() {
    const controller = new AbortController;
    let watchdog = setTimeout(() => controller.abort(), REQUEST_MS);
    let reader;
    let first;
    try {
      const response = await fetch(`http://speech/events?client=${encodeURIComponent(id)}`, {
        unix,
        signal: controller.signal,
        timeout: false
      });
      if (!response.ok || !response.body)
        throw new Error(`status ${response.status}`);
      reader = response.body.getReader();
      const chunk = await reader.read();
      if (chunk.done)
        throw new Error("no first line");
      first = chunk.value;
    } catch {
      clearTimeout(watchdog);
      controller.abort();
      return false;
    }
    if (closed) {
      clearTimeout(watchdog);
      controller.abort();
      return false;
    }
    stream = controller;
    draining = false;
    clearInterval(reconnect);
    (async () => {
      const decoder = new TextDecoder;
      let rest = "";
      const take = (chunk) => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => controller.abort(), HEARTBEAT_MS * 2.5);
        const lines = (rest + decoder.decode(chunk, { stream: true })).split(`
`);
        rest = lines.pop();
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.state)
            setState(event.state);
          if (event.stopped && event.stopped !== id) {
            dropPlays();
            onStopped();
          }
          if (event.closed && id.startsWith(event.closed)) {
            dropPlays();
            onClosed?.();
          }
        }
      };
      try {
        take(first);
        for (let chunk = await reader.read();!chunk.done; chunk = await reader.read())
          take(chunk.value);
      } catch (err) {
        if (!closed)
          log(dir, `[client] event stream: ${err.message}`);
      }
      clearTimeout(watchdog);
      lost(controller);
    })();
    return true;
  }
  function connect(start) {
    if (stream && (!draining || !start))
      return Promise.resolve(true);
    if (connecting)
      return connecting.then((ok) => ok || (start ? connect(true) : false));
    const attempt = async () => {
      let deadline = Date.now() + START_MS;
      let spawned = 0;
      while (!closed && Date.now() < deadline) {
        let hello;
        try {
          hello = await (await request("/hello")).json();
        } catch {}
        if (hello && hello.protocol === PROTOCOL && (hello.draining || hello.version < VERSION)) {
          if (!stream)
            await listen();
          drain();
          if (!start)
            return draining;
          if (!hello.draining)
            await request("/quit", { version: VERSION }).catch(() => {});
          deadline = Date.now() + START_MS;
        } else if (hello && hello.version < VERSION) {
          if (!start)
            return false;
          await request("/quit", { version: VERSION }).catch(() => {});
          deadline = Date.now() + START_MS;
        } else if (hello && hello.protocol !== PROTOCOL) {
          log(dir, `[client] the daemon speaks protocol ${hello.protocol}, not ${PROTOCOL}: update this host`);
          return false;
        } else if (hello) {
          if (!stream && await listen())
            return true;
        } else if (!start)
          return false;
        else if (Date.now() - spawned > RESPAWN_MS) {
          spawned = Date.now();
          try {
            spawnDaemon();
          } catch (err) {
            log(dir, `[client] ${err.message}`);
            return false;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      }
      if (!closed)
        log(dir, "[client] the daemon doesn't answer");
      return false;
    };
    const running = attempt().finally(() => connecting = undefined);
    connecting = running;
    return running;
  }
  const passOn = ({ body }) => {
    if (body.reading.continues)
      request("/play", body).catch(() => {});
  };
  function drain() {
    const known = draining;
    draining = !!stream;
    if (draining && !known) {
      for (const item of queue)
        if (item.path === "/play")
          passOn(item);
    }
  }
  async function pump() {
    if (pumping)
      return;
    pumping = true;
    try {
      while (queue.length && !closed) {
        const item = queue[0];
        if (item.path === "/play" && (!stream || draining)) {
          const ok = await connect(true);
          if (queue[0] !== item)
            continue;
          if (!ok) {
            queue.shift();
            continue;
          }
        }
        await stopping;
        if (queue[0] !== item)
          continue;
        queue.shift();
        await deliver(item);
      }
    } finally {
      pumping = false;
    }
  }
  async function deliver(item) {
    try {
      const { status } = await request(item.path, item.body);
      if (item.path !== "/play" || status < 300)
        return;
      if (status === 503) {
        drain();
        retry(item);
      } else
        log(dir, `[client] ${item.path} refused: ${status}`);
    } catch (err) {
      if (item.path !== "/play")
        return;
      const code = err.code;
      if ((code === "ConnectionRefused" || code === "FailedToOpenSocket" || code === "ENOENT") && item.tries++ < 1) {
        lost(stream);
        retry(item);
      } else
        log(dir, `[client] ${item.path} failed: ${code ?? err.message}`);
    }
  }
  function retry(item) {
    const { questionID } = item.body.reading;
    if (item.drops === drops && !(questionID && closedQuestions.has(questionID)))
      queue.unshift(item);
  }
  const add = (item) => {
    if (closed)
      return;
    queue.push(item);
    pump();
  };
  const play = (how, reading, finish) => {
    const item = { path: "/play", tries: 0, drops, body: { client: id, how, finish, reading } };
    if (draining)
      passOn(item);
    add(item);
  };
  const dropPlays = () => {
    drops++;
    queue = queue.filter((item) => item.path !== "/play");
  };
  return {
    get state() {
      return state;
    },
    start: () => void connect(true),
    say: (reading) => play("say", reading),
    enqueue: (reading) => play("enqueue", reading),
    cutIn: (reading, finish) => play("cutIn", reading, finish),
    stop(dropHeld) {
      dropPlays();
      const item = { path: "/stop", body: { client: id, dropHeld } };
      if (connecting)
        stopping = deliver(item);
      else
        add(item);
    },
    closeQuestion(questionID) {
      if (closedQuestions.size > 200)
        closedQuestions.clear();
      closedQuestions.add(questionID);
      queue = queue.filter((item) => item.path !== "/play" || item.body.reading.questionID !== questionID);
      add({ path: "/close-question", body: { id: questionID } });
    },
    close() {
      closed = true;
      queue = [];
      clearInterval(reconnect);
      stream?.abort();
    }
  };
}

// ../core/src/commands.ts
import { existsSync as existsSync3, writeFileSync as writeFileSync2 } from "fs";
import { join as join4 } from "path";

// ../core/src/settings.ts
import {
  chmodSync as chmodSync2,
  existsSync as existsSync2,
  linkSync,
  mkdirSync as mkdirSync2,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync as renameSync2,
  rmSync as rmSync2,
  statSync as statSync2,
  writeFileSync
} from "fs";
import { homedir } from "os";
import { dirname, join as join3 } from "path";

// ../../node_modules/.bun/jsonc-parser@3.3.1/node_modules/jsonc-parser/lib/esm/impl/scanner.js
function createScanner(text, ignoreTrivia = false) {
  const len = text.length;
  let pos = 0, value = "", tokenOffset = 0, token = 16, lineNumber = 0, lineStartOffset = 0, tokenLineStartOffset = 0, prevTokenLineStartOffset = 0, scanError = 0;
  function scanHexDigits(count, exact) {
    let digits = 0;
    let value = 0;
    while (digits < count || !exact) {
      let ch = text.charCodeAt(pos);
      if (ch >= 48 && ch <= 57) {
        value = value * 16 + ch - 48;
      } else if (ch >= 65 && ch <= 70) {
        value = value * 16 + ch - 65 + 10;
      } else if (ch >= 97 && ch <= 102) {
        value = value * 16 + ch - 97 + 10;
      } else {
        break;
      }
      pos++;
      digits++;
    }
    if (digits < count) {
      value = -1;
    }
    return value;
  }
  function setPosition(newPosition) {
    pos = newPosition;
    value = "";
    tokenOffset = 0;
    token = 16;
    scanError = 0;
  }
  function scanNumber() {
    let start = pos;
    if (text.charCodeAt(pos) === 48) {
      pos++;
    } else {
      pos++;
      while (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
      }
    }
    if (pos < text.length && text.charCodeAt(pos) === 46) {
      pos++;
      if (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
        while (pos < text.length && isDigit(text.charCodeAt(pos))) {
          pos++;
        }
      } else {
        scanError = 3;
        return text.substring(start, pos);
      }
    }
    let end = pos;
    if (pos < text.length && (text.charCodeAt(pos) === 69 || text.charCodeAt(pos) === 101)) {
      pos++;
      if (pos < text.length && text.charCodeAt(pos) === 43 || text.charCodeAt(pos) === 45) {
        pos++;
      }
      if (pos < text.length && isDigit(text.charCodeAt(pos))) {
        pos++;
        while (pos < text.length && isDigit(text.charCodeAt(pos))) {
          pos++;
        }
        end = pos;
      } else {
        scanError = 3;
      }
    }
    return text.substring(start, end);
  }
  function scanString() {
    let result = "", start = pos;
    while (true) {
      if (pos >= len) {
        result += text.substring(start, pos);
        scanError = 2;
        break;
      }
      const ch = text.charCodeAt(pos);
      if (ch === 34) {
        result += text.substring(start, pos);
        pos++;
        break;
      }
      if (ch === 92) {
        result += text.substring(start, pos);
        pos++;
        if (pos >= len) {
          scanError = 2;
          break;
        }
        const ch2 = text.charCodeAt(pos++);
        switch (ch2) {
          case 34:
            result += '"';
            break;
          case 92:
            result += "\\";
            break;
          case 47:
            result += "/";
            break;
          case 98:
            result += "\b";
            break;
          case 102:
            result += "\f";
            break;
          case 110:
            result += `
`;
            break;
          case 114:
            result += "\r";
            break;
          case 116:
            result += "\t";
            break;
          case 117:
            const ch3 = scanHexDigits(4, true);
            if (ch3 >= 0) {
              result += String.fromCharCode(ch3);
            } else {
              scanError = 4;
            }
            break;
          default:
            scanError = 5;
        }
        start = pos;
        continue;
      }
      if (ch >= 0 && ch <= 31) {
        if (isLineBreak(ch)) {
          result += text.substring(start, pos);
          scanError = 2;
          break;
        } else {
          scanError = 6;
        }
      }
      pos++;
    }
    return result;
  }
  function scanNext() {
    value = "";
    scanError = 0;
    tokenOffset = pos;
    lineStartOffset = lineNumber;
    prevTokenLineStartOffset = tokenLineStartOffset;
    if (pos >= len) {
      tokenOffset = len;
      return token = 17;
    }
    let code = text.charCodeAt(pos);
    if (isWhiteSpace(code)) {
      do {
        pos++;
        value += String.fromCharCode(code);
        code = text.charCodeAt(pos);
      } while (isWhiteSpace(code));
      return token = 15;
    }
    if (isLineBreak(code)) {
      pos++;
      value += String.fromCharCode(code);
      if (code === 13 && text.charCodeAt(pos) === 10) {
        pos++;
        value += `
`;
      }
      lineNumber++;
      tokenLineStartOffset = pos;
      return token = 14;
    }
    switch (code) {
      case 123:
        pos++;
        return token = 1;
      case 125:
        pos++;
        return token = 2;
      case 91:
        pos++;
        return token = 3;
      case 93:
        pos++;
        return token = 4;
      case 58:
        pos++;
        return token = 6;
      case 44:
        pos++;
        return token = 5;
      case 34:
        pos++;
        value = scanString();
        return token = 10;
      case 47:
        const start = pos - 1;
        if (text.charCodeAt(pos + 1) === 47) {
          pos += 2;
          while (pos < len) {
            if (isLineBreak(text.charCodeAt(pos))) {
              break;
            }
            pos++;
          }
          value = text.substring(start, pos);
          return token = 12;
        }
        if (text.charCodeAt(pos + 1) === 42) {
          pos += 2;
          const safeLength = len - 1;
          let commentClosed = false;
          while (pos < safeLength) {
            const ch = text.charCodeAt(pos);
            if (ch === 42 && text.charCodeAt(pos + 1) === 47) {
              pos += 2;
              commentClosed = true;
              break;
            }
            pos++;
            if (isLineBreak(ch)) {
              if (ch === 13 && text.charCodeAt(pos) === 10) {
                pos++;
              }
              lineNumber++;
              tokenLineStartOffset = pos;
            }
          }
          if (!commentClosed) {
            pos++;
            scanError = 1;
          }
          value = text.substring(start, pos);
          return token = 13;
        }
        value += String.fromCharCode(code);
        pos++;
        return token = 16;
      case 45:
        value += String.fromCharCode(code);
        pos++;
        if (pos === len || !isDigit(text.charCodeAt(pos))) {
          return token = 16;
        }
      case 48:
      case 49:
      case 50:
      case 51:
      case 52:
      case 53:
      case 54:
      case 55:
      case 56:
      case 57:
        value += scanNumber();
        return token = 11;
      default:
        while (pos < len && isUnknownContentCharacter(code)) {
          pos++;
          code = text.charCodeAt(pos);
        }
        if (tokenOffset !== pos) {
          value = text.substring(tokenOffset, pos);
          switch (value) {
            case "true":
              return token = 8;
            case "false":
              return token = 9;
            case "null":
              return token = 7;
          }
          return token = 16;
        }
        value += String.fromCharCode(code);
        pos++;
        return token = 16;
    }
  }
  function isUnknownContentCharacter(code) {
    if (isWhiteSpace(code) || isLineBreak(code)) {
      return false;
    }
    switch (code) {
      case 125:
      case 93:
      case 123:
      case 91:
      case 34:
      case 58:
      case 44:
      case 47:
        return false;
    }
    return true;
  }
  function scanNextNonTrivia() {
    let result;
    do {
      result = scanNext();
    } while (result >= 12 && result <= 15);
    return result;
  }
  return {
    setPosition,
    getPosition: () => pos,
    scan: ignoreTrivia ? scanNextNonTrivia : scanNext,
    getToken: () => token,
    getTokenValue: () => value,
    getTokenOffset: () => tokenOffset,
    getTokenLength: () => pos - tokenOffset,
    getTokenStartLine: () => lineStartOffset,
    getTokenStartCharacter: () => tokenOffset - prevTokenLineStartOffset,
    getTokenError: () => scanError
  };
}
function isWhiteSpace(ch) {
  return ch === 32 || ch === 9;
}
function isLineBreak(ch) {
  return ch === 10 || ch === 13;
}
function isDigit(ch) {
  return ch >= 48 && ch <= 57;
}
var CharacterCodes;
(function(CharacterCodes) {
  CharacterCodes[CharacterCodes["lineFeed"] = 10] = "lineFeed";
  CharacterCodes[CharacterCodes["carriageReturn"] = 13] = "carriageReturn";
  CharacterCodes[CharacterCodes["space"] = 32] = "space";
  CharacterCodes[CharacterCodes["_0"] = 48] = "_0";
  CharacterCodes[CharacterCodes["_1"] = 49] = "_1";
  CharacterCodes[CharacterCodes["_2"] = 50] = "_2";
  CharacterCodes[CharacterCodes["_3"] = 51] = "_3";
  CharacterCodes[CharacterCodes["_4"] = 52] = "_4";
  CharacterCodes[CharacterCodes["_5"] = 53] = "_5";
  CharacterCodes[CharacterCodes["_6"] = 54] = "_6";
  CharacterCodes[CharacterCodes["_7"] = 55] = "_7";
  CharacterCodes[CharacterCodes["_8"] = 56] = "_8";
  CharacterCodes[CharacterCodes["_9"] = 57] = "_9";
  CharacterCodes[CharacterCodes["a"] = 97] = "a";
  CharacterCodes[CharacterCodes["b"] = 98] = "b";
  CharacterCodes[CharacterCodes["c"] = 99] = "c";
  CharacterCodes[CharacterCodes["d"] = 100] = "d";
  CharacterCodes[CharacterCodes["e"] = 101] = "e";
  CharacterCodes[CharacterCodes["f"] = 102] = "f";
  CharacterCodes[CharacterCodes["g"] = 103] = "g";
  CharacterCodes[CharacterCodes["h"] = 104] = "h";
  CharacterCodes[CharacterCodes["i"] = 105] = "i";
  CharacterCodes[CharacterCodes["j"] = 106] = "j";
  CharacterCodes[CharacterCodes["k"] = 107] = "k";
  CharacterCodes[CharacterCodes["l"] = 108] = "l";
  CharacterCodes[CharacterCodes["m"] = 109] = "m";
  CharacterCodes[CharacterCodes["n"] = 110] = "n";
  CharacterCodes[CharacterCodes["o"] = 111] = "o";
  CharacterCodes[CharacterCodes["p"] = 112] = "p";
  CharacterCodes[CharacterCodes["q"] = 113] = "q";
  CharacterCodes[CharacterCodes["r"] = 114] = "r";
  CharacterCodes[CharacterCodes["s"] = 115] = "s";
  CharacterCodes[CharacterCodes["t"] = 116] = "t";
  CharacterCodes[CharacterCodes["u"] = 117] = "u";
  CharacterCodes[CharacterCodes["v"] = 118] = "v";
  CharacterCodes[CharacterCodes["w"] = 119] = "w";
  CharacterCodes[CharacterCodes["x"] = 120] = "x";
  CharacterCodes[CharacterCodes["y"] = 121] = "y";
  CharacterCodes[CharacterCodes["z"] = 122] = "z";
  CharacterCodes[CharacterCodes["A"] = 65] = "A";
  CharacterCodes[CharacterCodes["B"] = 66] = "B";
  CharacterCodes[CharacterCodes["C"] = 67] = "C";
  CharacterCodes[CharacterCodes["D"] = 68] = "D";
  CharacterCodes[CharacterCodes["E"] = 69] = "E";
  CharacterCodes[CharacterCodes["F"] = 70] = "F";
  CharacterCodes[CharacterCodes["G"] = 71] = "G";
  CharacterCodes[CharacterCodes["H"] = 72] = "H";
  CharacterCodes[CharacterCodes["I"] = 73] = "I";
  CharacterCodes[CharacterCodes["J"] = 74] = "J";
  CharacterCodes[CharacterCodes["K"] = 75] = "K";
  CharacterCodes[CharacterCodes["L"] = 76] = "L";
  CharacterCodes[CharacterCodes["M"] = 77] = "M";
  CharacterCodes[CharacterCodes["N"] = 78] = "N";
  CharacterCodes[CharacterCodes["O"] = 79] = "O";
  CharacterCodes[CharacterCodes["P"] = 80] = "P";
  CharacterCodes[CharacterCodes["Q"] = 81] = "Q";
  CharacterCodes[CharacterCodes["R"] = 82] = "R";
  CharacterCodes[CharacterCodes["S"] = 83] = "S";
  CharacterCodes[CharacterCodes["T"] = 84] = "T";
  CharacterCodes[CharacterCodes["U"] = 85] = "U";
  CharacterCodes[CharacterCodes["V"] = 86] = "V";
  CharacterCodes[CharacterCodes["W"] = 87] = "W";
  CharacterCodes[CharacterCodes["X"] = 88] = "X";
  CharacterCodes[CharacterCodes["Y"] = 89] = "Y";
  CharacterCodes[CharacterCodes["Z"] = 90] = "Z";
  CharacterCodes[CharacterCodes["asterisk"] = 42] = "asterisk";
  CharacterCodes[CharacterCodes["backslash"] = 92] = "backslash";
  CharacterCodes[CharacterCodes["closeBrace"] = 125] = "closeBrace";
  CharacterCodes[CharacterCodes["closeBracket"] = 93] = "closeBracket";
  CharacterCodes[CharacterCodes["colon"] = 58] = "colon";
  CharacterCodes[CharacterCodes["comma"] = 44] = "comma";
  CharacterCodes[CharacterCodes["dot"] = 46] = "dot";
  CharacterCodes[CharacterCodes["doubleQuote"] = 34] = "doubleQuote";
  CharacterCodes[CharacterCodes["minus"] = 45] = "minus";
  CharacterCodes[CharacterCodes["openBrace"] = 123] = "openBrace";
  CharacterCodes[CharacterCodes["openBracket"] = 91] = "openBracket";
  CharacterCodes[CharacterCodes["plus"] = 43] = "plus";
  CharacterCodes[CharacterCodes["slash"] = 47] = "slash";
  CharacterCodes[CharacterCodes["formFeed"] = 12] = "formFeed";
  CharacterCodes[CharacterCodes["tab"] = 9] = "tab";
})(CharacterCodes || (CharacterCodes = {}));

// ../../node_modules/.bun/jsonc-parser@3.3.1/node_modules/jsonc-parser/lib/esm/impl/string-intern.js
var cachedSpaces = new Array(20).fill(0).map((_, index) => {
  return " ".repeat(index);
});
var maxCachedValues = 200;
var cachedBreakLinesWithSpaces = {
  " ": {
    "\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `
` + " ".repeat(index);
    }),
    "\r": new Array(maxCachedValues).fill(0).map((_, index) => {
      return "\r" + " ".repeat(index);
    }),
    "\r\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `\r
` + " ".repeat(index);
    })
  },
  "\t": {
    "\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `
` + "\t".repeat(index);
    }),
    "\r": new Array(maxCachedValues).fill(0).map((_, index) => {
      return "\r" + "\t".repeat(index);
    }),
    "\r\n": new Array(maxCachedValues).fill(0).map((_, index) => {
      return `\r
` + "\t".repeat(index);
    })
  }
};

// ../../node_modules/.bun/jsonc-parser@3.3.1/node_modules/jsonc-parser/lib/esm/impl/parser.js
var ParseOptions;
(function(ParseOptions) {
  ParseOptions.DEFAULT = {
    allowTrailingComma: false
  };
})(ParseOptions || (ParseOptions = {}));
function parse(text, errors = [], options = ParseOptions.DEFAULT) {
  let currentProperty = null;
  let currentParent = [];
  const previousParents = [];
  function onValue(value) {
    if (Array.isArray(currentParent)) {
      currentParent.push(value);
    } else if (currentProperty !== null) {
      currentParent[currentProperty] = value;
    }
  }
  const visitor = {
    onObjectBegin: () => {
      const object = {};
      onValue(object);
      previousParents.push(currentParent);
      currentParent = object;
      currentProperty = null;
    },
    onObjectProperty: (name) => {
      currentProperty = name;
    },
    onObjectEnd: () => {
      currentParent = previousParents.pop();
    },
    onArrayBegin: () => {
      const array = [];
      onValue(array);
      previousParents.push(currentParent);
      currentParent = array;
      currentProperty = null;
    },
    onArrayEnd: () => {
      currentParent = previousParents.pop();
    },
    onLiteralValue: onValue,
    onError: (error, offset, length) => {
      errors.push({ error, offset, length });
    }
  };
  visit(text, visitor, options);
  return currentParent[0];
}
function visit(text, visitor, options = ParseOptions.DEFAULT) {
  const _scanner = createScanner(text, false);
  const _jsonPath = [];
  let suppressedCallbacks = 0;
  function toNoArgVisit(visitFunction) {
    return visitFunction ? () => suppressedCallbacks === 0 && visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter()) : () => true;
  }
  function toOneArgVisit(visitFunction) {
    return visitFunction ? (arg) => suppressedCallbacks === 0 && visitFunction(arg, _scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter()) : () => true;
  }
  function toOneArgVisitWithPath(visitFunction) {
    return visitFunction ? (arg) => suppressedCallbacks === 0 && visitFunction(arg, _scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter(), () => _jsonPath.slice()) : () => true;
  }
  function toBeginVisit(visitFunction) {
    return visitFunction ? () => {
      if (suppressedCallbacks > 0) {
        suppressedCallbacks++;
      } else {
        let cbReturn = visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter(), () => _jsonPath.slice());
        if (cbReturn === false) {
          suppressedCallbacks = 1;
        }
      }
    } : () => true;
  }
  function toEndVisit(visitFunction) {
    return visitFunction ? () => {
      if (suppressedCallbacks > 0) {
        suppressedCallbacks--;
      }
      if (suppressedCallbacks === 0) {
        visitFunction(_scanner.getTokenOffset(), _scanner.getTokenLength(), _scanner.getTokenStartLine(), _scanner.getTokenStartCharacter());
      }
    } : () => true;
  }
  const onObjectBegin = toBeginVisit(visitor.onObjectBegin), onObjectProperty = toOneArgVisitWithPath(visitor.onObjectProperty), onObjectEnd = toEndVisit(visitor.onObjectEnd), onArrayBegin = toBeginVisit(visitor.onArrayBegin), onArrayEnd = toEndVisit(visitor.onArrayEnd), onLiteralValue = toOneArgVisitWithPath(visitor.onLiteralValue), onSeparator = toOneArgVisit(visitor.onSeparator), onComment = toNoArgVisit(visitor.onComment), onError = toOneArgVisit(visitor.onError);
  const disallowComments = options && options.disallowComments;
  const allowTrailingComma = options && options.allowTrailingComma;
  function scanNext() {
    while (true) {
      const token = _scanner.scan();
      switch (_scanner.getTokenError()) {
        case 4:
          handleError(14);
          break;
        case 5:
          handleError(15);
          break;
        case 3:
          handleError(13);
          break;
        case 1:
          if (!disallowComments) {
            handleError(11);
          }
          break;
        case 2:
          handleError(12);
          break;
        case 6:
          handleError(16);
          break;
      }
      switch (token) {
        case 12:
        case 13:
          if (disallowComments) {
            handleError(10);
          } else {
            onComment();
          }
          break;
        case 16:
          handleError(1);
          break;
        case 15:
        case 14:
          break;
        default:
          return token;
      }
    }
  }
  function handleError(error, skipUntilAfter = [], skipUntil = []) {
    onError(error);
    if (skipUntilAfter.length + skipUntil.length > 0) {
      let token = _scanner.getToken();
      while (token !== 17) {
        if (skipUntilAfter.indexOf(token) !== -1) {
          scanNext();
          break;
        } else if (skipUntil.indexOf(token) !== -1) {
          break;
        }
        token = scanNext();
      }
    }
  }
  function parseString(isValue) {
    const value = _scanner.getTokenValue();
    if (isValue) {
      onLiteralValue(value);
    } else {
      onObjectProperty(value);
      _jsonPath.push(value);
    }
    scanNext();
    return true;
  }
  function parseLiteral() {
    switch (_scanner.getToken()) {
      case 11:
        const tokenValue = _scanner.getTokenValue();
        let value = Number(tokenValue);
        if (isNaN(value)) {
          handleError(2);
          value = 0;
        }
        onLiteralValue(value);
        break;
      case 7:
        onLiteralValue(null);
        break;
      case 8:
        onLiteralValue(true);
        break;
      case 9:
        onLiteralValue(false);
        break;
      default:
        return false;
    }
    scanNext();
    return true;
  }
  function parseProperty() {
    if (_scanner.getToken() !== 10) {
      handleError(3, [], [2, 5]);
      return false;
    }
    parseString(false);
    if (_scanner.getToken() === 6) {
      onSeparator(":");
      scanNext();
      if (!parseValue()) {
        handleError(4, [], [2, 5]);
      }
    } else {
      handleError(5, [], [2, 5]);
    }
    _jsonPath.pop();
    return true;
  }
  function parseObject() {
    onObjectBegin();
    scanNext();
    let needsComma = false;
    while (_scanner.getToken() !== 2 && _scanner.getToken() !== 17) {
      if (_scanner.getToken() === 5) {
        if (!needsComma) {
          handleError(4, [], []);
        }
        onSeparator(",");
        scanNext();
        if (_scanner.getToken() === 2 && allowTrailingComma) {
          break;
        }
      } else if (needsComma) {
        handleError(6, [], []);
      }
      if (!parseProperty()) {
        handleError(4, [], [2, 5]);
      }
      needsComma = true;
    }
    onObjectEnd();
    if (_scanner.getToken() !== 2) {
      handleError(7, [2], []);
    } else {
      scanNext();
    }
    return true;
  }
  function parseArray() {
    onArrayBegin();
    scanNext();
    let isFirstElement = true;
    let needsComma = false;
    while (_scanner.getToken() !== 4 && _scanner.getToken() !== 17) {
      if (_scanner.getToken() === 5) {
        if (!needsComma) {
          handleError(4, [], []);
        }
        onSeparator(",");
        scanNext();
        if (_scanner.getToken() === 4 && allowTrailingComma) {
          break;
        }
      } else if (needsComma) {
        handleError(6, [], []);
      }
      if (isFirstElement) {
        _jsonPath.push(0);
        isFirstElement = false;
      } else {
        _jsonPath[_jsonPath.length - 1]++;
      }
      if (!parseValue()) {
        handleError(4, [], [4, 5]);
      }
      needsComma = true;
    }
    onArrayEnd();
    if (!isFirstElement) {
      _jsonPath.pop();
    }
    if (_scanner.getToken() !== 4) {
      handleError(8, [4], []);
    } else {
      scanNext();
    }
    return true;
  }
  function parseValue() {
    switch (_scanner.getToken()) {
      case 3:
        return parseArray();
      case 1:
        return parseObject();
      case 10:
        return parseString(true);
      default:
        return parseLiteral();
    }
  }
  scanNext();
  if (_scanner.getToken() === 17) {
    if (options.allowEmptyContent) {
      return true;
    }
    handleError(4, [], []);
    return false;
  }
  if (!parseValue()) {
    handleError(4, [], []);
    return false;
  }
  if (_scanner.getToken() !== 17) {
    handleError(9, [], []);
  }
  return true;
}

// ../../node_modules/.bun/jsonc-parser@3.3.1/node_modules/jsonc-parser/lib/esm/main.js
var ScanError;
(function(ScanError) {
  ScanError[ScanError["None"] = 0] = "None";
  ScanError[ScanError["UnexpectedEndOfComment"] = 1] = "UnexpectedEndOfComment";
  ScanError[ScanError["UnexpectedEndOfString"] = 2] = "UnexpectedEndOfString";
  ScanError[ScanError["UnexpectedEndOfNumber"] = 3] = "UnexpectedEndOfNumber";
  ScanError[ScanError["InvalidUnicode"] = 4] = "InvalidUnicode";
  ScanError[ScanError["InvalidEscapeCharacter"] = 5] = "InvalidEscapeCharacter";
  ScanError[ScanError["InvalidCharacter"] = 6] = "InvalidCharacter";
})(ScanError || (ScanError = {}));
var SyntaxKind;
(function(SyntaxKind) {
  SyntaxKind[SyntaxKind["OpenBraceToken"] = 1] = "OpenBraceToken";
  SyntaxKind[SyntaxKind["CloseBraceToken"] = 2] = "CloseBraceToken";
  SyntaxKind[SyntaxKind["OpenBracketToken"] = 3] = "OpenBracketToken";
  SyntaxKind[SyntaxKind["CloseBracketToken"] = 4] = "CloseBracketToken";
  SyntaxKind[SyntaxKind["CommaToken"] = 5] = "CommaToken";
  SyntaxKind[SyntaxKind["ColonToken"] = 6] = "ColonToken";
  SyntaxKind[SyntaxKind["NullKeyword"] = 7] = "NullKeyword";
  SyntaxKind[SyntaxKind["TrueKeyword"] = 8] = "TrueKeyword";
  SyntaxKind[SyntaxKind["FalseKeyword"] = 9] = "FalseKeyword";
  SyntaxKind[SyntaxKind["StringLiteral"] = 10] = "StringLiteral";
  SyntaxKind[SyntaxKind["NumericLiteral"] = 11] = "NumericLiteral";
  SyntaxKind[SyntaxKind["LineCommentTrivia"] = 12] = "LineCommentTrivia";
  SyntaxKind[SyntaxKind["BlockCommentTrivia"] = 13] = "BlockCommentTrivia";
  SyntaxKind[SyntaxKind["LineBreakTrivia"] = 14] = "LineBreakTrivia";
  SyntaxKind[SyntaxKind["Trivia"] = 15] = "Trivia";
  SyntaxKind[SyntaxKind["Unknown"] = 16] = "Unknown";
  SyntaxKind[SyntaxKind["EOF"] = 17] = "EOF";
})(SyntaxKind || (SyntaxKind = {}));
var parse2 = parse;
var ParseErrorCode;
(function(ParseErrorCode) {
  ParseErrorCode[ParseErrorCode["InvalidSymbol"] = 1] = "InvalidSymbol";
  ParseErrorCode[ParseErrorCode["InvalidNumberFormat"] = 2] = "InvalidNumberFormat";
  ParseErrorCode[ParseErrorCode["PropertyNameExpected"] = 3] = "PropertyNameExpected";
  ParseErrorCode[ParseErrorCode["ValueExpected"] = 4] = "ValueExpected";
  ParseErrorCode[ParseErrorCode["ColonExpected"] = 5] = "ColonExpected";
  ParseErrorCode[ParseErrorCode["CommaExpected"] = 6] = "CommaExpected";
  ParseErrorCode[ParseErrorCode["CloseBraceExpected"] = 7] = "CloseBraceExpected";
  ParseErrorCode[ParseErrorCode["CloseBracketExpected"] = 8] = "CloseBracketExpected";
  ParseErrorCode[ParseErrorCode["EndOfFileExpected"] = 9] = "EndOfFileExpected";
  ParseErrorCode[ParseErrorCode["InvalidCommentToken"] = 10] = "InvalidCommentToken";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfComment"] = 11] = "UnexpectedEndOfComment";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfString"] = 12] = "UnexpectedEndOfString";
  ParseErrorCode[ParseErrorCode["UnexpectedEndOfNumber"] = 13] = "UnexpectedEndOfNumber";
  ParseErrorCode[ParseErrorCode["InvalidUnicode"] = 14] = "InvalidUnicode";
  ParseErrorCode[ParseErrorCode["InvalidEscapeCharacter"] = 15] = "InvalidEscapeCharacter";
  ParseErrorCode[ParseErrorCode["InvalidCharacter"] = 16] = "InvalidCharacter";
})(ParseErrorCode || (ParseErrorCode = {}));
function printParseErrorCode(code) {
  switch (code) {
    case 1:
      return "InvalidSymbol";
    case 2:
      return "InvalidNumberFormat";
    case 3:
      return "PropertyNameExpected";
    case 4:
      return "ValueExpected";
    case 5:
      return "ColonExpected";
    case 6:
      return "CommaExpected";
    case 7:
      return "CloseBraceExpected";
    case 8:
      return "CloseBracketExpected";
    case 9:
      return "EndOfFileExpected";
    case 10:
      return "InvalidCommentToken";
    case 11:
      return "UnexpectedEndOfComment";
    case 12:
      return "UnexpectedEndOfString";
    case 13:
      return "UnexpectedEndOfNumber";
    case 14:
      return "InvalidUnicode";
    case 15:
      return "InvalidEscapeCharacter";
    case 16:
      return "InvalidCharacter";
  }
  return "<unknown ParseErrorCode>";
}

// ../core/src/settings.ts
var settingsPath = () => join3(homedir(), ".config/agent-aloud/settings.json");
var oldSettingsPath = () => join3(homedir(), ".config/opencode/speak.json");
var MODES = ["first", "full", "all"];
var INTERRUPTS = ["both", "model", "user", "never"];
function defaults() {
  const piperHome = join3(homedir(), ".local/share/piper");
  return {
    voice: "en_US-amy-medium",
    piper: join3(piperHome, "venv/bin/piper"),
    voicesDir: join3(piperHome, "voices"),
    speed: 1.4,
    mode: "all",
    interrupt: "model",
    finishParagraph: false,
    openOnly: true,
    announceQuestions: true,
    streaming: true,
    projects: [],
    claudeCode: { replyButton: true, answerButton: true }
  };
}
var SPEEDS = new Map([
  [1, { lengthScale: 1 }],
  [1.1, { lengthScale: 0.87 }],
  [1.2, { lengthScale: 0.775 }],
  [1.3, { lengthScale: 0.7 }],
  [1.4, { lengthScale: 0.64 }],
  [1.5, { lengthScale: 0.595 }],
  [1.75, { lengthScale: 0.475 }],
  [2, { lengthScale: 0.39 }],
  [2.5, { lengthScale: 0.39, tempo: 1.25 }],
  [3, { lengthScale: 0.39, tempo: 1.5 }],
  [4, { lengthScale: 0.39, tempo: 2 }]
]);

class UnreadableSettings extends Error {
}
function readRaw(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if (err.code === "ENOENT")
      return;
    throw new UnreadableSettings(`${path}: ${err.message}`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new UnreadableSettings(`${path}: ${err.message}`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new UnreadableSettings(`${path}: not an object`);
  return raw;
}
function writeRaw(target, raw, create = false) {
  mkdirSync2(dirname(target), { recursive: true });
  const path = existsSync2(target) ? realpathSync(target) : target;
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(raw, null, 2) + `
`);
    if (existsSync2(path))
      chmodSync2(temporary, statSync2(path).mode & 511);
    if (!create)
      renameSync2(temporary, path);
    else
      try {
        linkSync(temporary, path);
      } catch (err) {
        if (err.code === "EEXIST")
          throw err;
        writeFileSync(path, readFileSync(temporary), { flag: "wx" });
      }
  } catch (err) {
    if (!create || err.code !== "EEXIST")
      throw err;
  } finally {
    rmSync2(temporary, { force: true });
  }
}
function loadRaw() {
  const raw = readRaw(settingsPath());
  if (raw)
    return raw;
  const old = readRaw(oldSettingsPath());
  if (!old)
    return {};
  writeRaw(settingsPath(), old, true);
  return readRaw(settingsPath()) ?? old;
}
function readConfig() {
  const base = defaults();
  let raw;
  try {
    raw = loadRaw();
  } catch (err) {
    console.error(`[speak] ${err.message}`);
    return base;
  }
  const config = { ...base, ...raw };
  for (const key of ["voice", "piper", "voicesDir"])
    if (typeof config[key] !== "string")
      config[key] = base[key];
  if (!SPEEDS.has(config.speed))
    config.speed = base.speed;
  if (!MODES.includes(config.mode))
    config.mode = base.mode;
  if (!INTERRUPTS.includes(config.interrupt))
    config.interrupt = base.interrupt;
  for (const key of ["finishParagraph", "openOnly", "announceQuestions", "streaming"])
    if (typeof config[key] !== "boolean")
      config[key] = base[key];
  const speakers = raw.claudeCode;
  config.claudeCode = {
    replyButton: speakers?.replyButton !== false,
    answerButton: speakers?.answerButton !== false
  };
  if (!Array.isArray(config.projects))
    config.projects = base.projects;
  if (typeof config.secondaryVoice !== "string" || !config.secondaryVoice)
    delete config.secondaryVoice;
  if (!SPEEDS.has(config.secondarySpeed))
    delete config.secondarySpeed;
  return config;
}
function saveConfig(changes) {
  writeRaw(settingsPath(), { ...loadRaw(), ...changes });
}
function setProject(project, on) {
  const saved = loadRaw().projects;
  const others = (Array.isArray(saved) ? saved : []).filter((path) => path !== project);
  saveConfig({ projects: on ? [...others, project] : others });
}
var PROJECT_FILE = ".speak.jsonc";
function readProject(root) {
  let text;
  try {
    text = readFileSync(join3(root, PROJECT_FILE), "utf8");
  } catch {
    return {};
  }
  const errors = [];
  const raw = parse2(text, errors, { allowTrailingComma: true });
  if (errors.length) {
    console.error(`[speak] ${root}/${PROJECT_FILE}: ${printParseErrorCode(errors[0].error)} at offset ${errors[0].offset}`);
    return {};
  }
  const settings = {};
  if (typeof raw?.enabled === "boolean")
    settings.enabled = raw.enabled;
  if (MODES.includes(raw?.mode))
    settings.mode = raw.mode;
  if (INTERRUPTS.includes(raw?.interrupt))
    settings.interrupt = raw.interrupt;
  if (typeof raw?.finishParagraph === "boolean")
    settings.finishParagraph = raw.finishParagraph;
  if (SPEEDS.has(raw?.speed))
    settings.speed = raw.speed;
  if (typeof raw?.voice === "string" && installed(raw.voice))
    settings.voice = raw.voice;
  if (raw?.secondaryVoice === "" || typeof raw?.secondaryVoice === "string" && installed(raw.secondaryVoice))
    settings.secondaryVoice = raw.secondaryVoice;
  if (SPEEDS.has(raw?.secondarySpeed))
    settings.secondarySpeed = raw.secondarySpeed;
  if (typeof raw?.selectionButton === "boolean")
    settings.selectionButton = raw.selectionButton;
  if (typeof raw?.replyButton === "boolean")
    settings.replyButton = raw.replyButton;
  if (typeof raw?.answerButton === "boolean")
    settings.answerButton = raw.answerButton;
  return settings;
}
function projectTemplate(values) {
  const speeds = [...SPEEDS.keys()].join(", ");
  const secondary = values.secondaryVoice ? `"secondaryVoice": ${JSON.stringify(values.secondaryVoice)},` : `// "secondaryVoice": "",`;
  const secondarySpeed = values.secondarySpeed ? `"secondarySpeed": ${values.secondarySpeed},` : `// "secondarySpeed": ${values.speed},`;
  return `// Read-aloud settings for this project (OpenCode "speak" plugin). Each key overrides the app's
// Settings > Speech value for this project only; leave a key out to use the app's value.
{
  // Read replies aloud automatically in this project (replaces \`/speak on|off\`).
  "enabled": ${values.enabled},

  // What is read automatically: "first" (first paragraph of the final reply),
  // "full" (the whole final reply) or "all" (every message as it's written).
  "mode": ${JSON.stringify(values.mode)},

  // What stops a reading in progress: "both" (a new model message or a prompt you send),
  // "model" (only a new model message), "user" (only a prompt you send) or "never"
  // (new messages wait until the current reading ends).
  "interrupt": ${JSON.stringify(values.interrupt)},

  // When a new model message stops a reading: true finishes the current paragraph first, false
  // stops at once. Either way the new message starts after 500 ms of silence.
  "finishParagraph": ${values.finishParagraph},

  // One of ${speeds}.
  "speed": ${values.speed},

  // A Piper voice already downloaded to ${readConfig().voicesDir.replace(homedir(), "~")}.
  "voice": ${JSON.stringify(values.voice)},

  // Another downloaded voice for the agent's progress updates, the messages it writes before using a
  // tool; "" reads them in "voice" too.
  ${secondary}

  // The updates' speed, one of the speeds above; left out, updates follow "speed".
  ${secondarySpeed}

  // Speaker button next to Quote on a text selection, next to Copy under each reply, and on each
  // answer of a question. Uncomment to override the app's switches for this project.
  // "selectionButton": true,
  // "replyButton": true,
  // "answerButton": true,
}
`;
}
function setSpeed(speed) {
  if (!SPEEDS.has(speed))
    return false;
  saveConfig({ speed });
  return true;
}
function setMode(mode) {
  if (!MODES.includes(mode))
    return false;
  saveConfig({ mode });
  return true;
}
function setInterrupt(interrupt) {
  if (!INTERRUPTS.includes(interrupt))
    return false;
  saveConfig({ interrupt });
  return true;
}
function resetConfig() {
  loadRaw();
  const { projects, piper, voicesDir } = readConfig();
  writeRaw(settingsPath(), { ...defaults(), projects, piper, voicesDir });
}
function voicePath(voice, dir = readConfig().voicesDir) {
  return join3(dir, `${voice}.onnx`);
}
function installed(voice, dir = readConfig().voicesDir) {
  const path = voicePath(voice, dir);
  return !!voice && !/[\\/]/.test(voice) && existsSync2(path) && existsSync2(`${path}.json`);
}
function installedVoices() {
  const dir = readConfig().voicesDir;
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".onnx")).map((name) => name.slice(0, -".onnx".length)).filter((voice) => installed(voice, dir)).sort();
  } catch {
    return [];
  }
}
function appVoice(config) {
  return installed(config.voice, config.voicesDir) ? config.voice : defaults().voice;
}
function secondaryOf(primary, file, app, dir = readConfig().voicesDir) {
  const voice = file ?? app;
  return voice && voice !== primary && installed(voice, dir) ? voice : undefined;
}

// ../core/src/text.ts
function proseBlocks(markdown) {
  return markdown.replace(/```[\s\S]*?(```|$)/g, `

`).split(/\n\s*\n/).map((block) => block.trim()).filter((b) => b && !b.startsWith("|") && !/^([-*_]\s*){3,}$/.test(b) && /[a-z]/i.test(b)).map((b) => ({ heading: /^#{1,6}\s/.test(b), text: speakable(b.replace(/^#{1,6}\s+/, "")) })).filter((b) => b.text);
}
function firstParagraph(markdown) {
  return proseBlocks(markdown).find((b) => !b.heading)?.text;
}
function wholeReply(markdown) {
  return proseBlocks(markdown).map((b) => b.heading && !/[.!?:]$/.test(b.text) ? `${b.text}.` : b.text).join(`
`);
}
function writtenSoFar(markdown) {
  if (!wholeReply(markdown).includes(`
`))
    return "";
  const last = [...markdown.matchAll(/\n\s*\n(?=\S)/g)].at(-1);
  return last ? wholeReply(markdown.slice(0, last.index)) : "";
}
var RECOMMENDED = /\s*\(recommended\)\s*$/i;
function questionReading(question, answers) {
  const text = wholeReply(question);
  if (!text)
    return;
  const sentence = (part) => part && !/[.!?]$/.test(part) ? `${part}.` : part;
  const marked = answers.filter((answer) => RECOMMENDED.test(answer.label)).map((answer) => {
    const label = speakable(answer.label.replace(RECOMMENDED, "")).replace(/[.!?:;,]+$/, "");
    return [sentence(label), sentence(speakable(answer.description ?? ""))].filter(Boolean).join(" ");
  }).filter(Boolean);
  return [text, ...marked.map((line, i) => i === 0 ? `Recommended: ${line}` : line)].join(`
`);
}
function announcement(title) {
  const name = typeof title === "string" ? speakable(title).replace(/[.!?:;,]+$/, "") : "";
  return name ? `${name} has a question.` : "A session has a question.";
}
function speakable(block) {
  return block.replace(/<[^>]+>/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "a link").replace(/`([^`]*)`/g, "$1").replace(/(\*\*|__|\*|_|~~)(\S[\s\S]*?\S|\S)\1/g, "$2").replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "").replace(/^>\s?/gm, "").split(`
`).map((line) => line.trim()).filter(Boolean).map((line, i, lines) => i < lines.length - 1 && !/[.!?:;,]$/.test(line) ? `${line}.` : line).join(" ").replace(/\s+/g, " ").trim();
}

// ../core/src/commands.ts
var UNREADABLE = "The settings file can't be read, so nothing was saved.";
var MODE_NAMES = {
  first: "Reading the first paragraph of the final reply.",
  full: "Reading the full final reply.",
  all: "Reading every message as it is written."
};
function effective({ project, root }) {
  const config = readConfig();
  const file = readProject(root);
  const speed = file.speed ?? config.speed;
  const secondarySpeed = file.secondarySpeed ?? config.secondarySpeed;
  const voice = file.voice ?? appVoice(config);
  const secondary = secondaryOf(voice, file.secondaryVoice, config.secondaryVoice, config.voicesDir);
  const interrupt = file.interrupt ?? config.interrupt;
  return {
    file,
    enabled: file.enabled ?? config.projects.includes(project),
    mode: file.mode ?? config.mode,
    interrupt,
    byModel: interrupt === "both" || interrupt === "model",
    byUser: interrupt === "both" || interrupt === "user",
    finishParagraph: file.finishParagraph ?? config.finishParagraph,
    openOnly: config.openOnly,
    announceQuestions: config.announceQuestions,
    streaming: config.streaming,
    sound: { voice, speed },
    secondary: secondary ? { voice: secondary, speed: secondarySpeed ?? speed } : undefined,
    secondarySpeed
  };
}
async function runCommand(args, place, host) {
  try {
    await run(args.trim().toLowerCase(), place, host);
  } catch (err) {
    if (!(err instanceof UnreadableSettings))
      throw err;
    host.say(UNREADABLE, effective(place).sound, false);
  }
}
async function run(arg, place, host) {
  const now = effective(place);
  const speak = (text) => host.say(text, effective(place).sound, false);
  const overridden = (what) => `Saved, but this project's speak file keeps ${what}.`;
  if (arg === "init") {
    const path = join4(place.root, PROJECT_FILE);
    if (existsSync3(path))
      return speak("This project already has a speak file.");
    const { enabled, mode, interrupt, finishParagraph, sound, secondary, secondarySpeed } = now;
    writeFileSync2(path, projectTemplate({
      enabled,
      mode,
      interrupt,
      finishParagraph,
      speed: sound.speed,
      voice: sound.voice,
      secondaryVoice: secondary?.voice,
      secondarySpeed
    }));
    speak("Created the speak file for this project.");
  } else if (arg === "mode") {
    speak(MODE_NAMES[now.mode]);
  } else if (arg.startsWith("mode ")) {
    const mode = arg.slice(5).trim();
    if (!setMode(mode))
      speak("Choose a mode of first, full or all.");
    else if (now.file.mode && now.file.mode !== mode)
      speak(overridden(`the mode ${now.file.mode}`));
    else
      speak(MODE_NAMES[mode]);
  } else if (arg === "speed") {
    speak(`Speed is ${now.sound.speed} times.`);
  } else if (arg.startsWith("speed ")) {
    const speed = Number(arg.slice(6).trim().replace(/x$/, ""));
    if (!setSpeed(speed))
      speak(`Choose a speed of ${[...SPEEDS.keys()].join(", ")} times.`);
    else if (now.file.speed && now.file.speed !== speed)
      speak(overridden(`${now.file.speed} times`));
    else
      speak(`Speed set to ${speed} times.`);
  } else if (arg === "again") {
    const text = wholeReply(await host.lastReply());
    host.say(text || "There is no reply to read yet.", now.sound, true);
  } else if (arg === "on" || arg === "off") {
    const on = arg === "on";
    setProject(place.project, on);
    if (now.file.enabled !== undefined && now.file.enabled !== on)
      speak(overridden(`speech ${now.file.enabled ? "on" : "off"}`));
    else
      speak(`Speech is ${arg} for this project.`);
  } else if (arg === "stop") {
    host.stop();
  } else if (arg === "reset") {
    resetConfig();
    host.onReset?.();
    speak(Object.keys(now.file).some((key) => key !== "enabled") ? "Settings are back to their defaults. This project's speak file still overrides some of them." : "Settings are back to their defaults.");
  } else {
    speak(now.enabled ? "Speech is on for this project." : "Speech is off for this project.");
  }
}

// ../../node_modules/.bun/@opencode+schema@2.5.1/node_modules/@opencode/schema/dist/rpc.js
function define(definition) {
  const reserved = Object.values(definition.methods).flatMap((method) => Object.keys(method.errors ?? {})).find((name) => name.startsWith("rpc."));
  if (reserved)
    throw new Error(`RPC error names starting with "rpc." are reserved: ${reserved}`);
  return definition;
}
// rpc.ts
var state = {
  type: "object",
  properties: { speaking: { type: "boolean" }, sessionID: { type: "string" }, key: { type: "string" } },
  required: ["speaking"],
  additionalProperties: false
};
var empty = { type: "object", additionalProperties: false };
var Speak = define({
  id: "speak",
  methods: {
    status: { input: empty, output: state },
    stop: { input: empty, output: empty },
    say: {
      input: {
        type: "object",
        properties: {
          text: { type: "string" },
          sessionID: { type: "string" },
          key: { type: "string" },
          partID: { type: "string" }
        },
        required: ["text"],
        additionalProperties: false
      },
      output: empty
    },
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
              additionalProperties: false
            }
          },
          sessionID: { type: "string" },
          key: { type: "string" },
          asked: { type: "boolean" }
        },
        required: ["question", "answers"],
        additionalProperties: false
      },
      output: empty
    },
    speed: {
      input: empty,
      output: {
        type: "object",
        properties: { speed: { type: "number" }, speeds: { type: "array", items: { type: "number" } } },
        required: ["speed", "speeds"],
        additionalProperties: false
      }
    },
    setSpeed: {
      input: {
        type: "object",
        properties: { speed: { type: "number" } },
        required: ["speed"],
        additionalProperties: false
      },
      output: empty
    },
    finishParagraph: {
      input: empty,
      output: {
        type: "object",
        properties: { finishParagraph: { type: "boolean" } },
        required: ["finishParagraph"],
        additionalProperties: false
      }
    },
    setFinishParagraph: {
      input: {
        type: "object",
        properties: { finishParagraph: { type: "boolean" } },
        required: ["finishParagraph"],
        additionalProperties: false
      },
      output: empty
    },
    interrupt: {
      input: empty,
      output: {
        type: "object",
        properties: { interrupt: { type: "string", enum: ["both", "model", "user", "never"] } },
        required: ["interrupt"],
        additionalProperties: false
      }
    },
    setInterrupt: {
      input: {
        type: "object",
        properties: { interrupt: { type: "string", enum: ["both", "model", "user", "never"] } },
        required: ["interrupt"],
        additionalProperties: false
      },
      output: empty
    },
    mode: {
      input: empty,
      output: {
        type: "object",
        properties: { mode: { type: "string", enum: ["first", "full", "all"] } },
        required: ["mode"],
        additionalProperties: false
      }
    },
    setMode: {
      input: {
        type: "object",
        properties: { mode: { type: "string", enum: ["first", "full", "all"] } },
        required: ["mode"],
        additionalProperties: false
      },
      output: empty
    },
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
          answerButton: { type: "boolean" }
        },
        additionalProperties: false
      }
    },
    voices: {
      input: empty,
      output: {
        type: "object",
        properties: { voices: { type: "array", items: { type: "string" } }, voicesDir: { type: "string" } },
        required: ["voices", "voicesDir"],
        additionalProperties: false
      }
    },
    voice: {
      input: empty,
      output: {
        type: "object",
        properties: { voice: { type: "string" } },
        required: ["voice"],
        additionalProperties: false
      }
    },
    setVoice: {
      input: {
        type: "object",
        properties: { voice: { type: "string" } },
        required: ["voice"],
        additionalProperties: false
      },
      output: empty
    },
    secondaryVoice: {
      input: empty,
      output: {
        type: "object",
        properties: { secondaryVoice: { type: "string" } },
        required: ["secondaryVoice"],
        additionalProperties: false
      }
    },
    setSecondaryVoice: {
      input: {
        type: "object",
        properties: { secondaryVoice: { type: "string" } },
        required: ["secondaryVoice"],
        additionalProperties: false
      },
      output: empty
    },
    secondarySpeed: {
      input: empty,
      output: {
        type: "object",
        properties: { secondarySpeed: { type: "number" } },
        required: ["secondarySpeed"],
        additionalProperties: false
      }
    },
    setSecondarySpeed: {
      input: {
        type: "object",
        properties: { secondarySpeed: { type: "number" } },
        required: ["secondarySpeed"],
        additionalProperties: false
      },
      output: empty
    },
    openSessions: {
      input: {
        type: "object",
        properties: {
          window: { type: "string" },
          ids: { type: "array", items: { type: "string" } },
          closed: { type: "boolean" }
        },
        required: ["window", "ids"],
        additionalProperties: false
      },
      output: empty
    },
    openOnly: {
      input: empty,
      output: {
        type: "object",
        properties: { openOnly: { type: "boolean" } },
        required: ["openOnly"],
        additionalProperties: false
      }
    },
    setOpenOnly: {
      input: {
        type: "object",
        properties: { openOnly: { type: "boolean" } },
        required: ["openOnly"],
        additionalProperties: false
      },
      output: empty
    },
    announceQuestions: {
      input: empty,
      output: {
        type: "object",
        properties: { announceQuestions: { type: "boolean" } },
        required: ["announceQuestions"],
        additionalProperties: false
      }
    },
    setAnnounceQuestions: {
      input: {
        type: "object",
        properties: { announceQuestions: { type: "boolean" } },
        required: ["announceQuestions"],
        additionalProperties: false
      },
      output: empty
    },
    streaming: {
      input: empty,
      output: {
        type: "object",
        properties: { streaming: { type: "boolean" } },
        required: ["streaming"],
        additionalProperties: false
      }
    },
    setStreaming: {
      input: {
        type: "object",
        properties: { streaming: { type: "boolean" } },
        required: ["streaming"],
        additionalProperties: false
      },
      output: empty
    }
  },
  events: {
    changed: { schema: state },
    reset: { schema: empty }
  }
});

// index.ts
var HOLD_MS = 3000;
var shared = globalThis.__agentAloud ??= {};
shared.windows ??= new Map;
shared.closedForms ??= new Set;
shared.openForms ??= new Map;
shared.steps ??= new Map;
shared.holdMs ??= HOLD_MS;
shared.written ??= new Map;
shared.streamed ??= new Map;
shared.stops ??= 0;
shared.seen ??= new Set;
shared.senders ??= new Set;
function stopOldPlayer() {
  const old = globalThis.__speakPlugin;
  if (!old || old.silenced)
    return;
  old.silenced = true;
  clearTimeout(old.gap);
  for (const step of old.steps?.values() ?? [])
    for (const held of step.held ?? [])
      clearTimeout(held.timer);
  const player = old.player;
  old.queue = [];
  old.player = old.current = old.gap = undefined;
  for (const child of player ?? [])
    child.kill();
  Object.defineProperty(old, "player", {
    get: () => {
      return;
    },
    set: (children) => children?.forEach((child) => child.kill())
  });
}
function speaker() {
  if (shared.speaker && shared.speakerVersion !== VERSION) {
    shared.speaker.close?.();
    shared.speaker = undefined;
  }
  shared.speakerVersion = VERSION;
  return shared.speaker ??= createClient({
    id: `opencode-${process.pid}-${crypto.randomUUID()}`,
    onState: (state) => send("changed", state),
    onStopped: () => {
      shared.stops++;
      dropHeld();
    },
    onClosed: () => {
      shared.stops++;
      shared.windows.clear();
      dropHeld();
    }
  });
}
var WINDOW_STALE_MS = 120000;
function hasWindow() {
  const now = Date.now();
  for (const [id, { at }] of shared.windows)
    if (now - at > WINDOW_STALE_MS)
      shared.windows.delete(id);
  return shared.windows.size > 0;
}
function isViewed(sessionID) {
  if (!hasWindow())
    return shared.prompted === sessionID;
  return [...shared.windows.values()].some(({ ids }) => ids.includes(sessionID));
}
function send(name, data) {
  for (const emit of shared.senders) {
    emit(name, data).catch(() => shared.senders.delete(emit));
    break;
  }
}
function stop(everywhere) {
  shared.stops++;
  speaker().stop(everywhere);
  if (everywhere)
    dropHeld();
}
function say(reading) {
  shared.stops++;
  speaker().say(reading);
}
function closeForm(formID) {
  if (shared.closedForms.size > 200)
    shared.closedForms.clear();
  shared.closedForms.add(formID);
  for (const [sessionID, id] of shared.openForms)
    if (id === formID)
      shared.openForms.delete(sessionID);
  speaker().closeQuestion(formID);
}
function kindOf(next) {
  if ("tool" in next)
    return next.tool === "question" ? "final" : "update";
  return next.finish === "tool-calls" ? "update" : "final";
}
function partKind(messages, partID) {
  const match = /^(.+):text:(\d+)$/.exec(partID);
  const message = match && messages.find((m) => m?.type === "assistant" && m.id === match[1]);
  if (!message)
    return "final";
  const content = Array.isArray(message.content) ? message.content : [];
  let texts = -1;
  const at = content.findIndex((part) => part?.type === "text" && ++texts === Number(match[2]));
  if (at < 0)
    return "final";
  const tool = content.slice(at + 1).find((part) => part?.type === "tool");
  return kindOf(tool ? { tool: String(tool.name) } : { finish: message.finish });
}
var KEEP_MS = 1e4;
var MAX_STEPS = 150;
function stepOf(messageID, sessionID) {
  let step = shared.steps.get(messageID);
  if (step)
    return step;
  const now = Date.now();
  for (const [id, old] of shared.steps)
    if (!old.held.length && old.done && now - old.done > KEEP_MS)
      shared.steps.delete(id);
  for (const [id, old] of shared.steps) {
    if (shared.steps.size < MAX_STEPS)
      break;
    if (!old.held.length)
      shared.steps.delete(id);
  }
  step = { sessionID, marks: new Map, held: [] };
  shared.steps.set(messageID, step);
  return step;
}
function toolAfter(step, ordinal) {
  const marks = [...step.marks.values()];
  let after = !marks.some((mark) => "text" in mark && mark.text === ordinal);
  for (const mark of marks) {
    if ("tool" in mark) {
      if (after)
        return mark.tool;
    } else if (mark.text === ordinal)
      after = true;
  }
  return;
}
function kindIn(step, ordinal) {
  const tool = toolAfter(step, ordinal);
  if (tool !== undefined)
    return kindOf({ tool });
  if (step.finish)
    return kindOf({ finish: step.finish });
  return step.closed ? "final" : undefined;
}
function settle(messageID) {
  const step = shared.steps.get(messageID);
  if (!step)
    return;
  for (const written of shared.written.values()) {
    if (written.messageID !== messageID || !written.reading || !written.isWhole || !written.secondary)
      continue;
    const kind = kindIn(step, written.ordinal);
    if (kind === "update") {
      written.reading.sound = written.secondary;
      speaker().enqueue({ ...written.reading, open: false, continues: true });
    }
    if (kind)
      written.secondary = undefined;
  }
  while (step.held.length) {
    const held = step.held[0];
    const kind = kindIn(step, held.ordinal) ?? (held.expired ? "final" : undefined);
    if (!kind)
      break;
    step.held.shift();
    clearTimeout(held.timer);
    held.play(kind === "update" ? { ...held.reading, sound: held.secondary } : held.reading);
  }
  if (step.finish || step.closed)
    step.done ??= Date.now();
}
function hold(messageID, ordinal, written, reading, secondary, play) {
  const step = stepOf(messageID, reading.sessionID);
  const wait = Math.max(0, written + shared.holdMs - Date.now());
  const held = {
    ordinal,
    reading,
    secondary,
    play,
    timer: setTimeout(() => {
      try {
        held.expired = true;
        settle(messageID);
      } catch (err) {
        console.error(`[speak] ${err.message}`);
      }
    }, wait)
  };
  step.held.push(held);
  settle(messageID);
}
var writtenKey = (messageID, ordinal) => `${messageID}:${ordinal}`;
function setWritten(key, written) {
  for (const [old, { isWhole }] of shared.written) {
    if (shared.written.size < 200)
      break;
    if (isWhole)
      shared.written.delete(old);
  }
  shared.written.set(key, written);
}
function continueReading(written, text, isWhole) {
  if (!written.reading || written.isWhole || !isWhole && text.length <= written.reading.text.length)
    return;
  if (text.length > written.reading.text.length)
    written.reading.text = text;
  written.isWhole = isWhole;
  speaker().enqueue({ ...written.reading, open: !isWhole, continues: true });
}
function endWriting(match) {
  for (const written of shared.written.values())
    if (match(written))
      continueReading(written, "", true);
}
function closeSession(sessionID) {
  for (const [id, step] of shared.steps)
    if (step.sessionID === sessionID) {
      step.closed = true;
      settle(id);
    }
}
function dropHeld(sessionID) {
  for (const step of shared.steps.values())
    if (!sessionID || step.sessionID === sessionID) {
      for (const held of step.held)
        clearTimeout(held.timer);
      step.held = [];
    }
}
function questionText(form) {
  if (form?.metadata?.kind !== "question")
    return;
  const field = form.fields?.[0];
  const answers = (Array.isArray(field?.options) ? field.options : []).map((option) => ({
    label: String(option?.label ?? ""),
    description: typeof option?.description === "string" ? option.description : undefined
  }));
  return questionReading(String(field?.description ?? ""), answers) ?? questionReading(String(field?.title ?? ""), answers);
}
function lastReplyText(messages) {
  for (let i = messages.length - 1;i >= 0; i--) {
    const message = messages[i];
    if (message.type === "user")
      break;
    if (message.type !== "assistant")
      continue;
    const text = (message.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(`

`).trim();
    if (text)
      return text;
  }
  return "";
}
var index_default = {
  id: "speak",
  async setup(ctx) {
    stopOldPlayer();
    speaker().start();
    const project = ctx.location.project?.canonical ?? ctx.location.directory;
    const root = ctx.location.project?.directory ?? ctx.location.directory;
    const effective2 = () => effective({ project, root });
    const getSession = async (sessionID) => {
      const response = await ctx.session.get({ sessionID });
      return response?.data ?? response;
    };
    const owns = (session) => {
      if (session.projectID && ctx.location.project?.id)
        return session.projectID === ctx.location.project.id;
      return session.location?.directory === ctx.location.directory;
    };
    const ownsSession = async (sessionID) => {
      const session = await getSession(sessionID);
      return !!session && !session.parentID && owns(session);
    };
    const topOf = async (session) => {
      for (let depth = 0;session?.parentID && depth < 10; depth++)
        session = await getSession(session.parentID);
      return session && !session.parentID ? session : undefined;
    };
    await ctx.command.transform((editor) => {
      editor.add({
        name: "speak",
        description: "Read replies aloud in this project: on, off, again, stop, status, speed <1-4>, mode first|full|all, init, reset",
        execute: async ({ sessionID, prompt }) => {
          await runCommand(String(prompt?.text ?? ""), { project, root }, {
            say: (text, sound, reply) => say({ text, sound, ...reply ? { sessionID } : {} }),
            stop: () => stop(true),
            lastReply: async () => {
              const messages = await ctx.session.context({ sessionID });
              return lastReplyText(messages?.data ?? messages);
            },
            onReset: () => send("reset", {})
          });
        }
      });
    });
    const saving = (save) => async (input) => {
      try {
        return await save(input);
      } catch (err) {
        if (!(err instanceof UnreadableSettings))
          throw err;
        say({ text: UNREADABLE, sound: effective2().sound });
        return {};
      }
    };
    const rpc = await ctx.rpc.register(Speak, {
      status: async () => speaker().state,
      stop: async () => {
        stop(true);
        return {};
      },
      say: async (input) => {
        const { text, sessionID, key, partID } = input;
        const lines = text.split(/\n\s*\n|\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
        if (!lines.length)
          return {};
        const { sound, secondary } = effective2();
        let voice = sound;
        if (secondary && sessionID && partID && /:text:\d+$/.test(partID)) {
          const stops = shared.stops;
          try {
            const messages = await ctx.session.context({ sessionID });
            if (partKind(messages?.data ?? messages ?? [], partID) === "update")
              voice = secondary;
          } catch {}
          if (shared.stops !== stops)
            return {};
        }
        say({ text: lines.join(`
`), sound: voice, sessionID, key });
        return {};
      },
      question: async (input) => {
        const { question, answers, sessionID, key, asked } = input;
        if (!asked && !effective2().enabled)
          return {};
        const text = questionReading(question, answers);
        const formID = sessionID ? shared.openForms.get(sessionID) : undefined;
        if (text)
          say({ text, sound: effective2().sound, sessionID, key, questionID: asked ? undefined : formID });
        return {};
      },
      project: async () => readProject(root),
      speed: async () => ({ speed: readConfig().speed, speeds: [...SPEEDS.keys()] }),
      setSpeed: saving(async (input) => {
        setSpeed(input.speed);
        return {};
      }),
      openSessions: async (input) => {
        const { window, ids, closed } = input;
        if (closed)
          shared.windows.delete(window);
        else
          shared.windows.set(window, { ids, at: Date.now() });
        return {};
      },
      voices: async () => ({ voices: installedVoices(), voicesDir: readConfig().voicesDir.replace(homedir2(), "~") }),
      voice: async () => ({ voice: appVoice(readConfig()) }),
      setVoice: saving(async (input) => {
        const { voice } = input;
        if (installed(voice))
          saveConfig({ voice });
        return {};
      }),
      secondaryVoice: async () => {
        const config = readConfig();
        const voice = secondaryOf(appVoice(config), undefined, config.secondaryVoice, config.voicesDir);
        return { secondaryVoice: voice ?? "" };
      },
      setSecondaryVoice: saving(async (input) => {
        const { secondaryVoice } = input;
        if (secondaryVoice === "")
          saveConfig({ secondaryVoice: undefined });
        else if (installed(secondaryVoice))
          saveConfig({ secondaryVoice });
        return {};
      }),
      secondarySpeed: async () => ({ secondarySpeed: readConfig().secondarySpeed ?? 0 }),
      setSecondarySpeed: saving(async (input) => {
        const { secondarySpeed } = input;
        if (secondarySpeed === 0)
          saveConfig({ secondarySpeed: undefined });
        else if (SPEEDS.has(secondarySpeed))
          saveConfig({ secondarySpeed });
        return {};
      }),
      openOnly: async () => ({ openOnly: readConfig().openOnly }),
      setOpenOnly: saving(async (input) => {
        saveConfig({ openOnly: input.openOnly === true });
        return {};
      }),
      announceQuestions: async () => ({ announceQuestions: readConfig().announceQuestions }),
      setAnnounceQuestions: saving(async (input) => {
        const announceQuestions = input.announceQuestions === true;
        saveConfig({ announceQuestions });
        return {};
      }),
      streaming: async () => ({ streaming: readConfig().streaming }),
      setStreaming: saving(async (input) => {
        saveConfig({ streaming: input.streaming === true });
        return {};
      }),
      finishParagraph: async () => ({ finishParagraph: readConfig().finishParagraph }),
      setFinishParagraph: saving(async (input) => {
        saveConfig({ finishParagraph: input.finishParagraph === true });
        return {};
      }),
      interrupt: async () => ({ interrupt: readConfig().interrupt }),
      setInterrupt: saving(async (input) => {
        setInterrupt(input.interrupt);
        return {};
      }),
      mode: async () => ({ mode: readConfig().mode }),
      setMode: saving(async (input) => {
        setMode(input.mode);
        return {};
      })
    });
    const emit = (name, data) => rpc.events.emit(name, data);
    shared.senders.add(emit);
    const controller = new AbortController;
    (async () => {
      const events = ctx.event.subscribe({
        types: [
          "session.execution.started",
          "session.execution.succeeded",
          "session.execution.failed",
          "session.execution.interrupted",
          "session.text.started",
          "session.text.delta",
          "session.text.ended",
          "session.tool.input.started",
          "session.step.ended",
          "session.step.failed",
          "form.created",
          "form.replied",
          "form.cancelled"
        ],
        signal: controller.signal
      });
      const drafts = new Map;
      for await (const event of events) {
        const received = Date.now();
        try {
          if (event.type === "form.replied" || event.type === "form.cancelled") {
            closeForm(event.data.id);
            continue;
          }
          const data = event.data;
          const key = writtenKey(data.assistantMessageID, data.ordinal);
          if (event.type === "session.text.started")
            drafts.set(key, { sessionID: data.sessionID, text: "", paragraphs: 1 });
          if (event.type === "session.text.delta") {
            const draft = drafts.get(key);
            if (!draft)
              continue;
            draft.text += data.delta;
            const paragraphs = draft.text.split(/\n\s*\n/);
            if (paragraphs.length <= draft.paragraphs || !/[a-z]/i.test(paragraphs.at(-1)))
              continue;
            draft.paragraphs = paragraphs.length;
            const text = writtenSoFar(draft.text);
            const begun = shared.written.get(key);
            if (begun)
              continueReading(begun, text, false);
            if (begun || !text)
              continue;
            const { sessionID, assistantMessageID: messageID } = data;
            const now = effective2();
            if (!now.enabled || now.mode !== "all" || !now.streaming)
              continue;
            if (now.openOnly && !isViewed(sessionID))
              continue;
            if (!await ownsSession(sessionID) || shared.written.has(key))
              continue;
            for (const [id, step] of shared.steps)
              if (step.sessionID === sessionID && step.held.length) {
                for (const held of step.held)
                  held.expired = true;
                settle(id);
              }
            endWriting((written) => written.sessionID === sessionID);
            const reading = { text, sound: now.sound, sessionID, stream: key, open: true };
            setWritten(key, { sessionID, messageID, ordinal: data.ordinal, reading, isWhole: false, secondary: now.secondary });
            if (now.byModel)
              speaker().cutIn({ ...reading }, now.finishParagraph);
            else
              speaker().enqueue({ ...reading });
            continue;
          }
          if (event.type === "session.text.ended") {
            drafts.delete(key);
            const begun = shared.written.get(key);
            if (begun?.reading)
              continueReading(begun, wholeReply(data.text), true);
            else
              setWritten(key, { sessionID: data.sessionID, messageID: data.assistantMessageID, ordinal: data.ordinal, isWhole: true });
            if (shared.streamed.size > 500)
              shared.streamed.clear();
            if (wholeReply(data.text))
              shared.streamed.set(data.sessionID, !!begun?.reading);
            if (begun?.reading) {
              settle(data.assistantMessageID);
              continue;
            }
          }
          if (event.type === "session.text.started" || event.type === "session.tool.input.started") {
            const mark = event.type === "session.text.started" ? { text: data.ordinal } : { tool: String(data.name) };
            stepOf(data.assistantMessageID, data.sessionID).marks.set(event.id, mark);
            settle(data.assistantMessageID);
            continue;
          }
          if (event.type === "session.step.ended" || event.type === "session.step.failed") {
            const step = shared.steps.get(data.assistantMessageID);
            if (step && event.type === "session.step.ended")
              step.finish = data.finish;
            else if (step)
              step.closed = true;
            endWriting((written) => written.messageID === data.assistantMessageID);
            settle(data.assistantMessageID);
            continue;
          }
          if (event.type !== "session.execution.started" && event.type.startsWith("session.execution.")) {
            endWriting((written) => written.sessionID === data.sessionID);
            closeSession(data.sessionID);
            for (const [key, { sessionID }] of drafts)
              if (sessionID === data.sessionID)
                drafts.delete(key);
            if (event.type !== "session.execution.succeeded")
              continue;
          }
          if (event.type === "session.execution.started" && !hasWindow() && await ownsSession(data.sessionID))
            shared.prompted = data.sessionID;
          const { enabled, mode, byModel, byUser, finishParagraph, openOnly, announceQuestions, sound, secondary } = effective2();
          if (!enabled)
            continue;
          const read = (reading) => byModel ? speaker().cutIn(reading, finishParagraph) : speaker().enqueue(reading);
          if (event.type === "form.created") {
            const form = event.data.form;
            const question = questionText(form);
            if (!question || shared.closedForms.has(form.id))
              continue;
            const session = await getSession(form.sessionID);
            const top = session && await topOf(session);
            if (!top || !owns(top) || shared.seen.has(event.id))
              continue;
            shared.seen.add(event.id);
            if (shared.seen.size > 500)
              shared.seen.clear();
            if (shared.closedForms.has(form.id))
              continue;
            shared.openForms.set(form.sessionID, form.id);
            shared.openForms.set(top.id, form.id);
            if (!session.parentID && (!openOnly || isViewed(top.id)))
              read({ text: question, sound, sessionID: top.id, questionID: form.id });
            else if (announceQuestions)
              speaker().enqueue({ text: announcement(top.title), sound, sessionID: top.id, questionID: form.id });
            continue;
          }
          if (event.type === "session.text.ended" && mode !== "all")
            continue;
          if (event.type === "session.execution.succeeded" && mode === "all")
            continue;
          const { sessionID } = event.data;
          if (openOnly && !isViewed(sessionID))
            continue;
          if (!await ownsSession(sessionID))
            continue;
          if (shared.seen.has(event.id))
            continue;
          shared.seen.add(event.id);
          if (shared.seen.size > 500)
            shared.seen.clear();
          if (event.type === "session.execution.started") {
            if (byUser) {
              stop(false);
              dropHeld(sessionID);
            }
            continue;
          }
          if (event.type === "session.text.ended") {
            const text = wholeReply(data.text);
            if (!text)
              continue;
            const reading = { text, sound, sessionID };
            if (secondary && data.assistantMessageID)
              hold(data.assistantMessageID, data.ordinal, received, reading, secondary, read);
            else
              read(reading);
            continue;
          }
          if (shared.streamed.get(sessionID))
            continue;
          const messages = await ctx.session.context({ sessionID });
          const reply = lastReplyText(messages?.data ?? messages);
          const text = mode === "full" ? wholeReply(reply) : firstParagraph(reply);
          if (text)
            read({ text, sound, sessionID });
        } catch (err) {
          console.error(`[speak] ${err.message}`);
        }
      }
    })().catch((err) => {
      if (!controller.signal.aborted)
        console.error(`[speak] event stream ended: ${err.message}`);
    });
    return () => {
      controller.abort();
      shared.senders.delete(emit);
      rpc.dispose();
    };
  }
};
export {
  index_default as default,
  kindOf,
  partKind,
  questionText
};
