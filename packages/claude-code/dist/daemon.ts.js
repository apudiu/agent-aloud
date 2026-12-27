// @bun
// ../core/src/daemon.ts
import { existsSync as existsSync4, readFileSync as readFileSync3, rmSync as rmSync3 } from "fs";

// ../core/src/player.ts
import { spawn as spawnProcess } from "child_process";
import { closeSync, openSync, readFileSync as readFileSync2, statSync as statSync2 } from "fs";

// ../core/src/settings.ts
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "fs";
import { homedir } from "os";
import { dirname, join } from "path";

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
var settingsPath = () => join(homedir(), ".config/agent-aloud/settings.json");
var oldSettingsPath = () => join(homedir(), ".config/opencode/speak.json");
var MODES = ["first", "full", "all"];
var INTERRUPTS = ["both", "model", "user", "never"];
function defaults() {
  const piperHome = join(homedir(), ".local/share/piper");
  return {
    voice: "en_US-amy-medium",
    piper: join(piperHome, "venv/bin/piper"),
    voicesDir: join(piperHome, "voices"),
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
  mkdirSync(dirname(target), { recursive: true });
  const path = existsSync(target) ? realpathSync(target) : target;
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(raw, null, 2) + `
`);
    if (existsSync(path))
      chmodSync(temporary, statSync(path).mode & 511);
    if (!create)
      renameSync(temporary, path);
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
    rmSync(temporary, { force: true });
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
    text = readFileSync(join(root, PROJECT_FILE), "utf8");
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
  return join(dir, `${voice}.onnx`);
}
function installed(voice, dir = readConfig().voicesDir) {
  const path = voicePath(voice, dir);
  return !!voice && !/[\\/]/.test(voice) && existsSync(path) && existsSync(`${path}.json`);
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
function sampleRate(voice) {
  try {
    return JSON.parse(readFileSync(`${voicePath(voice)}.json`, "utf8")).audio.sample_rate ?? 22050;
  } catch {
    return 22050;
  }
}

// ../core/src/player.ts
var SWITCH_GAP_MS = 500;
var KILL_AFTER_MS = 1000;
var WAIT_MS = 5 * 60000;
var paragraphsOf = (text) => text.split(`
`).filter((line) => line.trim());
function freeVoice(voiceLock) {
  try {
    closeSync(openSync(voiceLock, "a"));
    const inode = String(statSync2(voiceLock).ino);
    for (const line of readFileSync2("/proc/locks", "utf8").split(`
`)) {
      const [, kind, , , pid, file] = line.trim().split(/\s+/);
      if (kind !== "FLOCK" || file?.split(":")[2] !== inode)
        continue;
      const command = (id) => readFileSync2(`/proc/${id}/cmdline`, "utf8");
      const parent = /^PPid:\s*(\d+)/m.exec(readFileSync2(`/proc/${pid}/status`, "utf8"))[1];
      if (command(pid).includes("pw-play") && !command(parent).includes("daemon.ts"))
        process.kill(Number(pid), "SIGKILL");
    }
  } catch {}
}
function createPlayer(onState, { voiceLock, spawn = spawnProcess, waitMs = WAIT_MS } = {}) {
  let state = { speaking: false };
  let processes;
  let current;
  let queue = [];
  let gap;
  let gapItem;
  let switching = false;
  let isCut = false;
  let waiting;
  const streams = new Set;
  const closedQuestions = new Set;
  const alive = new Set;
  const setState = (next) => {
    state = next;
    onState(next);
  };
  function end(child) {
    child.kill();
    const timer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
    timer.unref?.();
    child.once("exit", () => clearTimeout(timer));
  }
  const start = (command, args, stdio) => {
    const child = spawn(command, args, { stdio });
    alive.add(child);
    child.once("exit", () => alive.delete(child));
    return child;
  };
  const kill = () => {
    for (const child of processes ?? [])
      end(child);
  };
  const occupied = () => current !== undefined || gap !== undefined;
  function stop() {
    if (voiceLock)
      freeVoice(voiceLock);
    queue = [];
    clearTimeout(gap);
    gap = gapItem = undefined;
    switching = false;
    stopWaiting();
    const playing = processes;
    processes = undefined;
    current = undefined;
    for (const child of playing ?? [])
      end(child);
    if (state.speaking)
      setState({ speaking: false });
  }
  function begin(reading) {
    const paragraphs = paragraphsOf(reading.text);
    if (!paragraphs.length || reading.questionID && closedQuestions.has(reading.questionID))
      return next();
    current = { ...reading, paragraphs, index: 0 };
    isCut = false;
    const started = { speaking: true };
    if (reading.sessionID)
      started.sessionID = reading.sessionID;
    if (reading.key)
      started.key = reading.key;
    setState(started);
    playParagraph(current);
  }
  function next() {
    current = undefined;
    const item = queue.shift();
    const pause = switching;
    switching = false;
    if (!item) {
      if (state.speaking)
        setState({ speaking: false });
      return;
    }
    if (!pause)
      return begin(item);
    gapItem = item;
    gap = setTimeout(() => {
      gap = gapItem = undefined;
      begin(item);
    }, SWITCH_GAP_MS);
  }
  function stopWaiting() {
    clearTimeout(waiting);
    waiting = undefined;
  }
  function playOrWait(reading) {
    if (reading.index < reading.paragraphs.length)
      return playParagraph(reading);
    if (!reading.open)
      return next();
    waiting = setTimeout(() => {
      waiting = undefined;
      next();
    }, waitMs);
  }
  function cutOff(reading, finish) {
    reading.paragraphs = reading.paragraphs.slice(0, reading.index + 1);
    reading.open = false;
    isCut = true;
    if (waiting) {
      stopWaiting();
      next();
    } else if (!finish)
      kill();
  }
  const find = (stream) => [current, gapItem, ...queue].find((item) => item?.stream === stream && !(item === current && isCut));
  function join(more) {
    if (!more.stream)
      return false;
    const reading = find(more.stream);
    if (!reading) {
      if (more.continues || streams.has(more.stream))
        return true;
      if (streams.size > 500)
        streams.clear();
      streams.add(more.stream);
      return false;
    }
    if (!more.open)
      reading.sound = more.sound;
    if (!reading.open)
      return true;
    reading.open = more.open;
    if (more.text.length > reading.text.length)
      reading.text = more.text;
    if (more.key)
      reading.key = more.key;
    if (reading !== current)
      return true;
    current.paragraphs = paragraphsOf(reading.text);
    if (reading.key !== state.key)
      setState({ ...state, key: reading.key });
    if (waiting) {
      stopWaiting();
      playOrWait(current);
    }
    return true;
  }
  function endOpen(match) {
    for (const reading of [current, gapItem, ...queue])
      if (reading?.open && match(reading))
        join({ ...reading, open: false });
  }
  const endOlder = ({ stream, client, sessionID }) => endOpen((old) => !!stream && old.client === client && old.sessionID === sessionID);
  function playParagraph(reading) {
    const before = new Set(alive);
    try {
      startParagraph(reading);
    } catch (err) {
      console.error(`[speak] can't play: ${err.message}`);
      processes = undefined;
      for (const child of alive)
        if (!before.has(child))
          end(child);
      if (current === reading)
        next();
    }
  }
  function startParagraph(reading) {
    if (voiceLock)
      freeVoice(voiceLock);
    const { voice, speed } = reading.sound;
    const rate = String(sampleRate(voice));
    const { lengthScale, tempo } = SPEEDS.get(speed) ?? SPEEDS.get(1);
    const args = ["--model", voicePath(voice), "--length-scale", String(lengthScale), "--output-raw"];
    const piper = start(readConfig().piper, args, ["pipe", "pipe", "ignore"]);
    const output = ["pw-play", "--raw", "--rate", rate, "--channels", "1", "--format", "s16", "-"];
    const [program, ...rest] = voiceLock ? ["flock", "--no-fork", voiceLock, ...output] : output;
    const play = start(program, rest, ["pipe", "ignore", "ignore"]);
    const raw = ["-f", "s16le", "-ar", rate, "-ac", "1"];
    const stretch = tempo ? start("ffmpeg", ["-loglevel", "error", ...raw, "-i", "-", "-filter:a", `atempo=${tempo}`, ...raw, "-"], [
      "pipe",
      "pipe",
      "ignore"
    ]) : undefined;
    const all = stretch ? [piper, stretch, play] : [piper, play];
    processes = all;
    let ended = false;
    const advance = () => {
      if (ended)
        return;
      ended = true;
      if (processes !== all)
        return;
      processes = undefined;
      if (current !== reading)
        return;
      reading.index++;
      playOrWait(reading);
    };
    for (const [name, child] of [["piper", piper], ["pw-play", play]])
      child.on("exit", (code) => {
        if (code && !child.killed)
          console.error(`[speak] ${name} ended with code ${code}`);
      });
    play.on("exit", advance);
    for (const [name, child] of [["piper", piper], ["ffmpeg", stretch], ["pw-play", play]])
      child?.on("error", (err) => {
        alive.delete(child);
        console.error(`[speak] ${name} failed: ${err.message}`);
        for (const other of all)
          if (other !== child)
            end(other);
        advance();
      });
    for (const child of all)
      child.stdin?.on("error", () => {});
    if (stretch) {
      piper.stdout.pipe(stretch.stdin);
      stretch.stdout.pipe(play.stdin);
    } else
      piper.stdout.pipe(play.stdin);
    piper.stdin.end(reading.paragraphs[reading.index]);
  }
  function drop(match) {
    queue = queue.filter((reading) => !match(reading));
    if (gapItem && match(gapItem)) {
      clearTimeout(gap);
      gap = gapItem = undefined;
      return next();
    }
    if (!current || !match(current))
      return;
    cutOff(current, false);
  }
  return {
    get state() {
      return state;
    },
    get busy() {
      return occupied();
    },
    say(reading) {
      stop();
      begin(reading);
    },
    enqueue(reading) {
      if (join(reading))
        return;
      endOlder(reading);
      if (occupied())
        queue.push(reading);
      else
        begin(reading);
    },
    cutIn(reading, finish) {
      if (join(reading))
        return;
      endOlder(reading);
      if (!occupied())
        return begin(reading);
      queue.push(reading);
      if (switching || !current)
        return;
      switching = true;
      cutOff(current, finish);
    },
    stop,
    knows: (stream) => streams.has(stream),
    reads: (stream) => !!find(stream),
    closeQuestion(questionID) {
      if (closedQuestions.size > 200)
        closedQuestions.clear();
      closedQuestions.add(questionID);
      drop((reading) => reading.questionID === questionID);
    },
    dropClient(gone) {
      drop((reading) => reading.client !== undefined && gone(reading.client));
    },
    shutdown() {
      stopWaiting();
      queue = [];
      clearTimeout(gap);
      processes = current = gap = gapItem = undefined;
      for (const child of alive)
        child.kill("SIGKILL");
    }
  };
}

// ../core/src/protocol.ts
import { appendFileSync, chmodSync as chmodSync2, existsSync as existsSync2, lstatSync, mkdirSync as mkdirSync2, renameSync as renameSync2, rmSync as rmSync2, statSync as statSync3 } from "fs";
import { homedir as homedir2 } from "os";
import { join as join2 } from "path";

// ../core/src/place.ts
var speechDirFor = (uid, exists) => exists(`/run/user/${uid}`) ? `/run/user/${uid}/agent-aloud` : `/tmp/agent-aloud-${uid}`;
var socketPath = (dir) => `${dir}/speech.sock`;

// ../core/src/protocol.ts
var VERSION = 8;
var PROTOCOL = 1;
var HEARTBEAT_MS = 20000;
var speechDir = () => speechDirFor(process.getuid(), existsSync2);
function ensureDir(dir) {
  mkdirSync2(dir, { recursive: true, mode: 448 });
  if (!ours(dir))
    throw new Error(`${dir} must be a directory only its owner can use`);
}
function ours(dir) {
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  return !!stat && stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 63);
}
function voiceLockPath() {
  const dir = join2(homedir2(), ".local/state/agent-aloud");
  mkdirSync2(dir, { recursive: true, mode: 448 });
  chmodSync2(dir, 448);
  return join2(dir, "voice.lock");
}
var LOG_CAP = 256 * 1024;
var logPath = (dir) => join2(dir, "speech.log");
function log(dir, message) {
  try {
    if (!ours(dir))
      return;
    const path = logPath(dir);
    if ((statSync3(path, { throwIfNoEntry: false })?.size ?? 0) > LOG_CAP) {
      rmSync2(`${path}.old`, { force: true });
      renameSync2(path, `${path}.old`);
    }
    appendFileSync(path, `${new Date().toISOString()} ${message}
`);
  } catch {}
}

// ../core/src/commands.ts
import { existsSync as existsSync3, writeFileSync as writeFileSync2 } from "fs";
import { homedir as homedir3 } from "os";
import { join as join3 } from "path";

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
function speakers({ root }) {
  const { claudeCode } = readConfig();
  const file = readProject(root);
  return {
    reply: file.replyButton ?? claudeCode.replyButton,
    answer: file.answerButton ?? claudeCode.answerButton
  };
}
function settingsView() {
  const config = readConfig();
  const voice = appVoice(config);
  return {
    mode: config.mode,
    interrupt: config.interrupt,
    finishParagraph: config.finishParagraph,
    voice,
    speed: config.speed,
    secondaryVoice: secondaryOf(voice, undefined, config.secondaryVoice, config.voicesDir) ?? "",
    secondarySpeed: config.secondarySpeed ?? 0,
    openOnly: config.openOnly,
    announceQuestions: config.announceQuestions,
    streaming: config.streaming,
    ...config.claudeCode,
    voices: installedVoices(),
    speeds: [...SPEEDS.keys()],
    voicesDir: config.voicesDir.replace(homedir3(), "~")
  };
}
function changeSetting(key, value) {
  if (key === "mode")
    setMode(String(value));
  else if (key === "interrupt")
    setInterrupt(String(value));
  else if (key === "speed")
    setSpeed(Number(value));
  else if (key === "secondarySpeed" && value === 0)
    saveConfig({ secondarySpeed: undefined });
  else if (key === "secondarySpeed" && SPEEDS.has(value))
    saveConfig({ secondarySpeed: value });
  else if (key === "secondaryVoice" && value === "")
    saveConfig({ secondaryVoice: undefined });
  else if ((key === "voice" || key === "secondaryVoice") && installed(String(value)))
    saveConfig({ [key]: String(value) });
  else if (typeof value !== "boolean")
    return;
  else if (key === "finishParagraph" || key === "openOnly" || key === "announceQuestions" || key === "streaming")
    saveConfig({ [key]: value });
  else if (key === "replyButton" || key === "answerButton")
    saveConfig({ claudeCode: { ...readConfig().claudeCode, [key]: value } });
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
    const path = join3(place.root, PROJECT_FILE);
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

// ../core/src/session.ts
import { basename } from "path";
var HOLD_MS = 3000;
var makesReading = ({ type }) => ["text", "writing", "turn-end", "question", "read", "read-question", "speak"].includes(type);
var questionKey = (id) => `question:${id}`;
function createSessions(player, stopEverywhere, holdMs = HOLD_MS) {
  const held = new Map;
  const streams = new Map;
  let current = { at: 0 };
  function drop(client) {
    for (const { timer } of held.get(client) ?? [])
      clearTimeout(timer);
    held.delete(client);
  }
  function settle(client, update) {
    const waiting = held.get(client) ?? [];
    drop(client);
    for (const { reading, secondary, play } of waiting)
      play(update ? { ...reading, sound: secondary } : reading);
  }
  function hold(client, reading, secondary, play) {
    const waiting = held.get(client) ?? [];
    held.set(client, waiting);
    const item = {
      reading,
      secondary,
      play,
      timer: setTimeout(() => {
        for (const old of waiting.splice(0, waiting.indexOf(item) + 1)) {
          clearTimeout(old.timer);
          old.play(old.reading);
        }
        if (!waiting.length && held.get(client) === waiting)
          held.delete(client);
      }, holdMs)
    };
    waiting.push(item);
  }
  const writing = (client) => {
    const stream = streams.get(client);
    return stream?.isWritten ? undefined : stream;
  };
  const isSame = ({ reading }, text) => `${text}
`.startsWith(`${reading.text}
`) || `${reading.text}
`.startsWith(`${text}
`);
  function pass(stream, text, more) {
    if (text.length > stream.reading.text.length)
      stream.reading.text = text;
    stream.isWritten = !more.open;
    player.enqueue({ ...stream.reading, ...more });
  }
  function endStream(client) {
    const stream = writing(client);
    if (stream)
      pass(stream, "", { open: false });
  }
  async function handle({ client, session, event }) {
    if (event.type === "question-closed")
      return player.closeQuestion(event.id);
    if (event.type === "active") {
      if (event.at >= current.at)
        current = { client, at: event.at };
      return;
    }
    if (event.type === "left") {
      drop(client);
      return player.dropClient((id) => id === client);
    }
    const now = effective(session);
    const { sound, secondary } = now;
    const base = { sessionID: session.id, client };
    if (event.type === "speak")
      return runCommand(event.args, session, {
        say: (text, sound, reply) => player.say({ text, sound, client, ...reply ? { sessionID: session.id } : {} }),
        stop: () => stopEverywhere(client),
        lastReply: () => event.lastReply
      });
    if (event.type === "set") {
      try {
        changeSetting(event.key, event.value);
      } catch (err) {
        if (!(err instanceof UnreadableSettings))
          throw err;
        player.say({ text: UNREADABLE, sound, client });
      }
      return;
    }
    if (event.type === "read") {
      const text = wholeReply(event.text);
      if (text)
        player.say({ ...base, text, key: event.id, sound: event.update && secondary || sound });
      return;
    }
    if (event.type === "read-question") {
      const text = questionReading(event.question, event.answers);
      if (text)
        player.say({ ...base, text, sound, key: questionKey(event.id), questionID: event.id });
      return;
    }
    if (event.type === "tool") {
      if (event.isNext)
        endStream(client);
      const stream = streams.get(client);
      if (stream?.secondary && !event.asks) {
        stream.reading.sound = stream.secondary;
        if (stream.isWritten)
          player.enqueue({ ...stream.reading, open: false });
      }
      if (stream)
        stream.secondary = undefined;
      return settle(client, !event.asks);
    }
    if (event.type === "turn-end") {
      settle(client, false);
      endStream(client);
      const last = streams.get(client)?.reading.text;
      streams.delete(client);
      if (last && wholeReply(event.answer).endsWith(last))
        return;
    }
    if (event.type === "text" || event.type === "writing") {
      const stream = writing(client);
      const isWhole = event.type === "text";
      const text = isWhole ? wholeReply(event.text) : writtenSoFar(event.text);
      if (stream && text && isSame(stream, text))
        return pass(stream, text, isWhole ? { open: false, key: event.id } : { open: true });
      if (event.begun || !text)
        return;
      if (stream && !player.reads(stream.reading.stream)) {
        stream.reading.text = text;
        stream.isWritten = isWhole;
        return;
      }
      endStream(client);
      streams.delete(client);
    }
    if (!now.enabled)
      return;
    const viewed = !now.openOnly || current.client === client;
    const read = (reading) => now.byModel ? player.cutIn(reading, now.finishParagraph) : player.enqueue(reading);
    if (event.type === "question") {
      const reading = { ...base, sound, key: questionKey(event.id), questionID: event.id };
      const text = viewed && !event.subagent && questionReading(event.question, event.answers);
      if (text)
        read({ ...reading, text });
      else if ((!viewed || event.subagent) && now.announceQuestions)
        player.enqueue({ ...reading, text: announcement(session.title || basename(session.project)) });
      return;
    }
    if (!viewed)
      return;
    if (event.type === "prompt") {
      if (!now.byUser)
        return;
      player.stop();
      drop(client);
    } else if (event.type === "writing") {
      if (now.mode !== "all" || !now.streaming)
        return;
      settle(client, false);
      const stream = { reading: { ...base, text: writtenSoFar(event.text), sound, stream: `${client}:${event.id}`, open: true }, isWritten: false, secondary };
      streams.set(client, stream);
      read({ ...stream.reading });
    } else if (event.type === "text") {
      const text = now.mode === "all" && wholeReply(event.text);
      if (!text)
        return;
      const reading = { ...base, text, sound, key: event.id };
      if (secondary)
        hold(client, reading, secondary, read);
      else
        read(reading);
    } else if (event.type === "turn-end" && event.ok && now.mode !== "all") {
      const text = now.mode === "full" ? wholeReply(event.answer) : firstParagraph(event.answer);
      if (text)
        read({ ...base, text, sound, ...event.id ? { key: event.id } : {} });
    }
  }
  return {
    handle,
    get busy() {
      return held.size > 0;
    },
    isStreaming: (client) => !!writing(client),
    continues({ client, event }) {
      if (event.type === "turn-end")
        endStream(client);
      return (event.type === "text" || event.type === "writing") && !!writing(client);
    },
    dropHeld() {
      for (const client of [...held.keys()])
        drop(client);
    },
    dropClient(client) {
      drop(client);
      streams.delete(client);
      if (current.client === client)
        current = { at: current.at };
    }
  };
}
var string = (value, max) => typeof value === "string" && value.length <= max;
var path = (value) => string(value, 4096) && value.startsWith("/");
function parseReport(raw) {
  const { client, session, event } = raw ?? {};
  if (!string(client, 200) || !client || !string(session?.id, 200) || !session.id)
    return;
  if (!path(session.project) || !path(session.root))
    return;
  if (session.title !== undefined && !string(session.title, 1000))
    return;
  const known = (extra) => ({
    client,
    session: { id: session.id, project: session.project, root: session.root, title: session.title },
    event: extra
  });
  const id = string(event?.id, 200) && event.id ? event.id : undefined;
  const text = (value) => string(value, 1e6);
  const answers = () => Array.isArray(event.answers) && event.answers.length <= 100 ? event.answers.map((answer) => ({
    label: String(answer?.label ?? "").slice(0, 1e4),
    description: string(answer?.description, 1e4) ? answer.description : undefined
  })) : undefined;
  switch (event?.type) {
    case "active":
      return Number.isFinite(event.at) ? known({ type: "active", at: Math.min(event.at, Date.now()) }) : undefined;
    case "left":
      return known({ type: "left" });
    case "set":
      return string(event.key, 100) ? known({ type: "set", key: event.key, value: event.value }) : undefined;
    case "prompt":
      return known({ type: "prompt" });
    case "text":
    case "writing":
      return id && text(event.text) ? known({ type: event.type, id, text: event.text, begun: event.begun === true }) : undefined;
    case "tool":
      return known({ type: "tool", asks: event.asks === true, isNext: event.isNext === true });
    case "turn-end":
      return text(event.answer) ? known({ type: "turn-end", ok: event.ok === true, id, answer: event.answer }) : undefined;
    case "question":
    case "read-question": {
      const list = answers();
      if (!id || !list || !text(event.question))
        return;
      const asked = { id, question: event.question, answers: list };
      return known(event.type === "question" ? { type: "question", ...asked, subagent: event.subagent === true } : { type: "read-question", ...asked });
    }
    case "question-closed":
      return id ? known({ type: "question-closed", id }) : undefined;
    case "read":
      return id && text(event.text) ? known({ type: "read", id, text: event.text, update: event.update === true }) : undefined;
    case "speak":
      return string(event.args, 1000) && text(event.lastReply) ? known({ type: "speak", args: event.args, lastReply: event.lastReply }) : undefined;
  }
  return;
}

// ../core/src/daemon.ts
var CLIENT_GONE_MS = 5000;
var GONE_CHECK_MS = 50;
var IDLE_EXIT_MS = 10 * 60000;
var dir = process.argv[2] ?? speechDir();
delete process.env.BUN_BE_BUN;
var runtime = `/run/user/${process.getuid()}`;
if (!process.env.XDG_RUNTIME_DIR && existsSync4(runtime))
  process.env.XDG_RUNTIME_DIR = runtime;
ensureDir(dir);
console.error = (message) => log(dir, String(message));
for (const event of ["uncaughtException", "unhandledRejection"])
  process.on(event, (err) => log(dir, `[daemon] ${err?.stack ?? err}`));
var streams = new Set;
var gone = new Map;
var draining = false;
var idleSince = Date.now();
var broadcast = (event) => {
  for (const stream of streams)
    stream.send(event);
};
var player = createPlayer((state) => {
  broadcast({ state });
  queueMicrotask(exitIfDrained);
}, { voiceLock: voiceLockPath() });
function stop(client, dropHeld) {
  player.stop();
  if (dropHeld) {
    sessions.dropHeld();
    broadcast({ stopped: client });
  }
  exitIfDrained();
}
var sessions = createSessions(player, (client) => stop(client, true));
var busy = () => player.busy || sessions.busy;
function exit() {
  draining = true;
  player.shutdown();
  process.exit(0);
}
function exitIfDrained() {
  if (draining && !busy())
    setTimeout(() => !busy() && exit(), 20);
}
var text = (value, max) => typeof value === "string" && !!value && value.length <= max;
function parseReading(raw, client) {
  const { voice, speed } = raw?.sound ?? {};
  if (!text(raw?.text, 1e6) || !text(voice, 200) || /[\\/]/.test(voice) || !SPEEDS.has(speed))
    return;
  const reading = { text: raw.text, sound: { voice, speed }, client };
  for (const key of ["sessionID", "key", "questionID"]) {
    if (raw[key] === undefined)
      continue;
    if (!text(raw[key], 1e4))
      return;
    reading[key] = raw[key];
  }
  if (raw.stream !== undefined) {
    if (!text(raw.stream, 200))
      return;
    Object.assign(reading, { stream: raw.stream, open: raw.open === true, continues: raw.continues === true });
  }
  return reading;
}
function running(pid) {
  try {
    return !/^\d+ \(.*\) [ZX]/s.test(readFileSync3(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}
function awaitReturn(client, pid) {
  const since = Date.now();
  const check = () => {
    if (Date.now() - since < CLIENT_GONE_MS && (!pid || running(pid)))
      return void gone.set(client, setTimeout(check, pid ? GONE_CHECK_MS : CLIENT_GONE_MS));
    gone.delete(client);
    sessions.dropClient(client);
    player.dropClient((id) => id === client);
    exitIfDrained();
  };
  clearTimeout(gone.get(client));
  check();
}
function events(client, clients, pid) {
  clearTimeout(gone.get(client));
  gone.delete(client);
  const encoder = new TextEncoder;
  let stream;
  let beat;
  const close = () => {
    clearInterval(beat);
    if (!streams.delete(stream))
      return;
    idleSince = Date.now();
    if ([...streams].some((other) => other.client === client))
      return;
    if (clients) {
      broadcast({ closed: clients });
      player.dropClient((id) => id.startsWith(clients));
      return;
    }
    awaitReturn(client, pid);
  };
  const body = new ReadableStream({
    start(controller) {
      stream = {
        client,
        send(event) {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + `
`));
          } catch {
            close();
          }
        }
      };
      streams.add(stream);
      stream.send({ state: player.state });
      beat = setInterval(() => stream.send({}), HEARTBEAT_MS);
    },
    cancel: () => close()
  });
  return new Response(body);
}
var refuse = (status) => new Response(null, { status });
async function handle(request) {
  const url = new URL(request.url);
  if (request.method === "GET") {
    if (url.pathname === "/settings")
      return Response.json(settingsView());
    if (url.pathname === "/hello")
      return Response.json({ protocol: PROTOCOL, version: VERSION, draining });
    const client = url.searchParams.get("client");
    const clients = url.searchParams.get("clients") ?? undefined;
    const pid = Number(url.searchParams.get("pid")) || undefined;
    if (url.pathname === "/events" && text(client, 200))
      return events(client, clients, pid);
    return refuse(404);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return refuse(400);
  }
  switch (url.pathname) {
    case "/play": {
      if (draining && !player.knows(body?.reading?.stream))
        return refuse(503);
      if (!text(body?.client, 200))
        return refuse(400);
      const reading = parseReading(body.reading, body.client);
      const how = body.how;
      if (!reading || !["say", "enqueue", "cutIn"].includes(how))
        return refuse(400);
      if (how === "cutIn")
        player.cutIn(reading, body.finish === true);
      else
        player[how](reading);
      return refuse(204);
    }
    case "/stop":
      if (!text(body?.client, 200))
        return refuse(400);
      stop(body.client, body.dropHeld === true);
      return refuse(204);
    case "/session": {
      const report = parseReport(body);
      if (!report)
        return refuse(400);
      if (draining && makesReading(report.event) && !sessions.continues(report))
        return refuse(503);
      await sessions.handle(report);
      exitIfDrained();
      return Response.json({ ...speakers(report.session), begun: sessions.isStreaming(report.client) });
    }
    case "/close-question":
      if (!text(body?.id, 1e4))
        return refuse(400);
      player.closeQuestion(body.id);
      return refuse(204);
    case "/quit":
      if (!(body?.version > VERSION))
        return refuse(409);
      draining = true;
      queueMicrotask(exitIfDrained);
      return refuse(204);
  }
  return refuse(404);
}
rmSync3(socketPath(dir), { force: true });
Bun.serve({ unix: socketPath(dir), idleTimeout: 0, fetch: handle });
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, exit);
setInterval(() => {
  if (busy() || streams.size)
    idleSince = Date.now();
  else if (Date.now() - idleSince > IDLE_EXIT_MS)
    exit();
}, 30000);
