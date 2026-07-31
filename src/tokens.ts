import {ContextTracker, ExternalTokenizer, InputStream, Stack} from "@lezer/lr"
import {
  LineComment,
  BlockComment,
  DocComment,
  Pragma,
  Directive,
  blockOpen,
  blockEnd,
  blockSep,
  braceOpen,
  braceEnd,
  Qualifier,
  OperatorQualifier,
  DeclName,
  strictPrefix,
  closeParen,
  closeBracket,
  closeBrace,
  comma,
  _in,
  then,
  _else,
  of,
  where,
  quoteEnd,
  module as moduleKeyword
} from "./parser.terms.js"

const enum Ch {
  EOF = -1,
  Tab = 9,
  Newline = 10,
  VerticalTab = 11,
  FormFeed = 12,
  Return = 13,
  Space = 32,
  Bang = 33,
  Quote = 34,
  Hash = 35,
  Dollar = 36,
  Percent = 37,
  Ampersand = 38,
  Apostrophe = 39,
  ParenL = 40,
  ParenR = 41,
  Star = 42,
  Plus = 43,
  Comma = 44,
  Minus = 45,
  Dot = 46,
  Slash = 47,
  Zero = 48,
  Nine = 57,
  Colon = 58,
  Semicolon = 59,
  Less = 60,
  Equals = 61,
  Greater = 62,
  Question = 63,
  At = 64,
  UpperA = 65,
  UpperZ = 90,
  BracketL = 91,
  Backslash = 92,
  BracketR = 93,
  Caret = 94,
  Underscore = 95,
  Backtick = 96,
  LowerA = 97,
  LowerZ = 122,
  BraceL = 123,
  Pipe = 124,
  BraceR = 125,
  Tilde = 126,
  Latin1 = 161,
  ArrowsFrom = 0x2190,
  OperatorsTo = 0x22ff,
  LettersAgain = 0x2460
}

// How far back a line is read to find its indentation. Lezer does not track
// lookbehind past a few characters, so a line indented further than this is
// read as a continuation rather than as the start of anything, which is the
// harmless answer.
const maxIndentation = 400

function isSpace(ch: number) {
  return (
    ch == Ch.Space ||
    ch == Ch.Tab ||
    ch == Ch.Newline ||
    ch == Ch.Return ||
    ch == Ch.FormFeed ||
    ch == Ch.VerticalTab
  )
}

function isDigit(ch: number) {
  return ch >= Ch.Zero && ch <= Ch.Nine
}

function isUpper(ch: number) {
  return ch >= Ch.UpperA && ch <= Ch.UpperZ
}

// Everything above Latin-1 that the grammar does not read as an operator counts
// as a lowercase letter, which is close enough to Haskell's own rule to lex the
// identifiers people write and cheap enough to ask about every character.
function isLower(ch: number) {
  return (
    (ch >= Ch.LowerA && ch <= Ch.LowerZ) ||
    ch == Ch.Underscore ||
    (ch >= Ch.Latin1 && ch < Ch.ArrowsFrom) ||
    ch >= Ch.LettersAgain
  )
}

function isIdentifierStart(ch: number) {
  return isLower(ch) || isUpper(ch)
}

function isIdentifierChar(ch: number) {
  return isIdentifierStart(ch) || isDigit(ch) || ch == Ch.Apostrophe
}

function isSymbol(ch: number) {
  switch (ch) {
    case Ch.Bang:
    case Ch.Hash:
    case Ch.Dollar:
    case Ch.Percent:
    case Ch.Ampersand:
    case Ch.Star:
    case Ch.Plus:
    case Ch.Dot:
    case Ch.Slash:
    case Ch.Less:
    case Ch.Equals:
    case Ch.Greater:
    case Ch.Question:
    case Ch.At:
    case Ch.Backslash:
    case Ch.Caret:
    case Ch.Pipe:
    case Ch.Minus:
    case Ch.Tilde:
    case Ch.Colon:
      return true
    default:
      return ch >= Ch.ArrowsFrom && ch <= Ch.OperatorsTo
  }
}

// The word that starts `offset` characters ahead, or "" where no word stands.
function wordAt(input: InputStream, offset: number) {
  let word = ""
  for (let pos = offset; isIdentifierChar(input.peek(pos)); pos++) {
    word += String.fromCharCode(input.peek(pos))
  }
  return word
}

// A line the C preprocessor owns. Several libraries still run their sources
// through it, and a `#if` in the middle of a module is a line Haskell never
// sees. It only counts at the left margin, which is where the preprocessor
// insists on it, so `x # y` further in is left alone.
function startsDirective(input: InputStream, offset = 0) {
  if (input.peek(offset) != Ch.Hash) return false
  const before = input.peek(offset - 1)
  return before == Ch.EOF || before == Ch.Newline || before == Ch.Return
}

function startsSkipped(input: InputStream, offset = 0) {
  return startsComment(input, offset) || startsDirective(input, offset)
}

function startsComment(input: InputStream, offset = 0) {
  const next = input.peek(offset)
  if (next == Ch.BraceL) return input.peek(offset + 1) == Ch.Minus
  if (next != Ch.Minus || input.peek(offset + 1) != Ch.Minus) return false
  let pos = offset + 2
  while (input.peek(pos) == Ch.Minus) pos++
  const after = input.peek(pos)
  return !isSymbol(after)
}

// ── Comments ──────────────────────────────────────────────────────────────────

/// Haskell's block comments nest, so `{- {- -} -}` is one comment rather than
/// two, and counting that is why comments are read here rather than by a token
/// rule. Two other things ride along. `{-# ... #-}` is a pragma, which is how a
/// file asks for a language extension and how a function asks to be inlined,
/// and Haddock's `-- |`, `-- ^`, `{-| ... -}` and `{-^ ... -}` are the
/// documentation that ends up on Hackage. A highlighter wants all three in
/// different colours.
///
/// A line comment is two or more dashes that no symbol character follows, which
/// is what keeps `-->` and `--|` operators rather than comments.
export const comments = new ExternalTokenizer((input: InputStream) => {
  if (startsDirective(input)) {
    let pos = 0
    for (;;) {
      const ch = input.peek(pos)
      if (ch == Ch.EOF) break
      if (ch == Ch.Newline && input.peek(pos - 1) != Ch.Backslash) break
      pos++
    }
    input.acceptToken(Directive, pos)
    return
  }

  if (input.next == Ch.Minus) {
    if (!startsComment(input)) return
    let pos = 2
    while (input.peek(pos) == Ch.Minus) pos++
    let doc = false
    for (let scan = pos; ; scan++) {
      const ch = input.peek(scan)
      if (ch == Ch.Space || ch == Ch.Tab) continue
      doc = ch == Ch.Pipe || ch == Ch.Caret
      break
    }
    while (input.peek(pos) != Ch.Newline && input.peek(pos) != Ch.EOF) pos++
    input.acceptToken(doc ? DocComment : LineComment, pos)
    return
  }

  if (input.next != Ch.BraceL || input.peek(1) != Ch.Minus) return
  const marker = input.peek(2)
  const pragma = marker == Ch.Hash
  const doc = marker == Ch.Pipe || marker == Ch.Caret

  let depth = 0
  for (let pos = 0; ; pos++) {
    const ch = input.peek(pos)
    if (ch == Ch.EOF) {
      input.acceptToken(pragma ? Pragma : doc ? DocComment : BlockComment, pos)
      return
    }
    if (ch == Ch.BraceL && input.peek(pos + 1) == Ch.Minus) {
      depth++
      pos++
    } else if (ch == Ch.Minus && input.peek(pos + 1) == Ch.BraceR) {
      depth--
      pos++
      if (!depth) {
        input.acceptToken(pragma ? Pragma : doc ? DocComment : BlockComment, pos + 1)
        return
      }
    }
  }
})

// ── Layout ────────────────────────────────────────────────────────────────────

/// One open block: the column its items line up on, and whether somebody wrote
/// the brace themselves. An explicit block has no column, because nothing about
/// it is decided by indentation.
class Layout {
  readonly hash: number

  constructor(
    readonly parent: Layout | null,
    readonly column: number,
    readonly explicit: boolean
  ) {
    this.hash = (parent ? parent.hash * 31 : 0) + column * 2 + (explicit ? 1 : 0)
  }
}

// Nothing is open yet, and a block may open at any column, including the first.
const noLayout = new Layout(null, -1, false)

// The column a position stands in, and whether anything but whitespace stands
// in front of it on its line. Tabs advance to the next multiple of eight, which
// is what the report says and what every Haskell file that mixes them assumes.
function lineInfo(input: InputStream) {
  const before: number[] = []
  for (let offset = -1; offset > -maxIndentation; offset--) {
    const ch = input.peek(offset)
    if (ch == Ch.EOF || ch == Ch.Newline || ch == Ch.Return) break
    before.push(ch)
  }
  let column = 0,
    firstOnLine = true
  for (let pos = before.length - 1; pos >= 0; pos--) {
    const ch = before[pos]
    if (ch == Ch.Tab) column += 8 - (column % 8)
    else column++
    if (!isSpace(ch)) firstOnLine = false
  }
  return {column, firstOnLine}
}

function columnAt(input: InputStream) {
  return lineInfo(input).column
}

// The report closes an implicit block wherever the parser would otherwise fail,
// which is what ends the block in `let x = 1 in x` although nothing is indented
// differently. The parser is the only thing that knows, so it is asked: these
// are the tokens that stand behind a block often enough to be worth asking
// about.
function closesBlock(input: InputStream, stack: Stack) {
  switch (input.next) {
    case Ch.ParenR:
      return !stack.canShift(closeParen)
    case Ch.BracketR:
      return !stack.canShift(closeBracket)
    case Ch.BraceR:
      return !stack.canShift(closeBrace)
    case Ch.Comma:
      return !stack.canShift(comma)
    case Ch.Pipe:
      return input.peek(1) == Ch.BracketR && !stack.canShift(quoteEnd)
  }
  if (!isIdentifierStart(input.next)) return false
  switch (wordAt(input, 0)) {
    case "in":
      return !stack.canShift(_in)
    case "then":
      return !stack.canShift(then)
    case "else":
      return !stack.canShift(_else)
    case "of":
      return !stack.canShift(of)
    case "where":
      return !stack.canShift(where)
    default:
      return false
  }
}

/// The braces and semicolons Haskell does not write. A block opens at the
/// column of the first token after `where`, `do`, `let` or `of`, an item
/// starts wherever a line begins at exactly that column, and the block ends at
/// the first token to the left of it, or where the parser would fail, or at the
/// end of the file.
///
/// The tokens carry no text, so a `where` block ends where the reader can see
/// that it ends rather than at a brace nobody wrote. Where somebody did write
/// the braces, they are read as the same two tokens, which is what lets one
/// rule in the grammar serve both. A semicolon needs no help: it is written
/// down, so the grammar can ask for it itself.
///
/// A block whose first token stands no further right than the block around it
/// is empty, and closes where it opened. That is the rule that lets a `where`
/// with nothing under it be followed by a declaration at the left margin.
export const layout = new ExternalTokenizer(
  (input: InputStream, stack: Stack) => {
    const cx: Layout = stack.context
    const implicit = cx.parent != null && !cx.explicit

    if (input.next == Ch.EOF) {
      if (stack.canShift(blockOpen)) input.acceptToken(blockOpen)
      else if (implicit && stack.canShift(blockEnd)) input.acceptToken(blockEnd)
      return
    }

    // Whitespace and comments are skipped by the grammar. Layout is decided in
    // front of the tokens that are left.
    if (isSpace(input.next) || startsSkipped(input)) return

    if (input.next == Ch.BraceR && cx.explicit && stack.canShift(braceEnd)) {
      input.advance()
      input.acceptToken(braceEnd)
      return
    }

    if (input.next == Ch.BraceL && stack.canShift(braceOpen)) {
      input.advance()
      input.acceptToken(braceOpen)
      return
    }

    // The body of a module may open at the first token of the file, which is
    // also where its header may stand. The header wins where there is one.
    if (stack.canShift(blockOpen)) {
      if (stack.canShift(moduleKeyword) && wordAt(input, 0) == "module") return
      input.acceptToken(blockOpen)
      return
    }

    if (!implicit) return

    // A block that opened no further right than the one around it holds
    // nothing at all.
    if (cx.column <= (cx.parent as Layout).column && stack.canShift(blockEnd)) {
      input.acceptToken(blockEnd)
      return
    }

    if (closesBlock(input, stack) && stack.canShift(blockEnd)) {
      input.acceptToken(blockEnd)
      return
    }

    const {column, firstOnLine} = lineInfo(input)
    if (!firstOnLine) return
    // Nothing in any block starts with `where`, so a `where` standing where an
    // item would stand belongs to whatever the block is inside of. That is what
    // lets a `where` follow the alternatives of a `case` at their own column.
    const closing = column < cx.column || (column == cx.column && wordAt(input, 0) == "where")
    if (closing && stack.canShift(blockEnd)) input.acceptToken(blockEnd)
    else if (column == cx.column && stack.canShift(blockSep)) input.acceptToken(blockSep)
  },
  {contextual: true}
)

/// The stack of open blocks. A block remembers the column it opened on, which
/// is read off the line the opening token stands on, and the tokenizer above
/// compares every line against the top of the stack.
export const trackLayout = new ContextTracker<Layout>({
  start: noLayout,
  shift(context, term, stack, input) {
    if (term == blockOpen) return new Layout(context, columnAt(input), false)
    if (term == braceOpen) return new Layout(context, -1, true)
    if (term == blockEnd || term == braceEnd) return context.parent ?? context
    return context
  },
  hash: context => context.hash
})

// ── Names ─────────────────────────────────────────────────────────────────────

/// The module a name is being read out of. `Data.Map.insert` is one name in
/// three parts, and the dots in it are not the composition operator, so the
/// module part is read here and handed over as a token of its own. What follows
/// it is lexed as any other name would be, which is what keeps `M.map`, `M.Map`
/// and `M.!` one rule each rather than three.
export const qualifiers = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (!isUpper(input.next)) return
  let pos = 0,
    end = 0,
    operator = false
  for (;;) {
    if (!isUpper(input.peek(pos))) break
    while (isIdentifierChar(input.peek(pos))) pos++
    if (input.peek(pos) != Ch.Dot) break
    const after = input.peek(pos + 1)
    if (!isIdentifierStart(after) && !isSymbol(after)) break
    pos++
    end = pos
    operator = isSymbol(after)
  }
  if (!end) return
  // Whether an operator or a name follows is decided here rather than by the
  // parser: `f M.x` applies a function and `f M.+ y` does not, and one token of
  // lookahead is not enough to tell them apart after the fact.
  const term = operator ? OperatorQualifier : Qualifier
  if (stack.canShift(term)) input.acceptToken(term, end)
})

const reserved = new Set([
  "case",
  "class",
  "data",
  "default",
  "deriving",
  "do",
  "else",
  "foreign",
  "if",
  "import",
  "in",
  "infix",
  "infixl",
  "infixr",
  "instance",
  "let",
  "module",
  "newtype",
  "of",
  "then",
  "type",
  "where",
  "_"
])

/// The name a declaration is declaring. `f x = x` declares `f`, and so does
/// `f :: Int -> Int`, but `xs !! n = ...` declares the operator between the two
/// names and neither of them. Which it is depends on what stands after the
/// name, and an LR parser cannot hold both readings open long enough to find
/// out, so the tokenizer looks ahead one token and decides.
///
/// An operator behind the name means the name is not the one being declared,
/// with four exceptions: `::` opens a signature, `=` and `|` open a body, and a
/// `!` or `~` written against its argument is a pattern rather than an operator.
/// A backtick means somebody is declaring an infix function. Everything else,
/// including another name, a literal, a bracket and a comma, leaves the name in
/// front of it a declaration.
export const declNames = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (!isLower(input.next) || !stack.canShift(DeclName)) return
  let pos = 0
  while (isIdentifierChar(input.peek(pos))) pos++
  while (input.peek(pos) == Ch.Hash) pos++
  if (reserved.has(wordAt(input, 0))) return

  let scan = pos
  for (;;) {
    if (isSpace(input.peek(scan))) {
      scan++
    } else if (startsComment(input, scan)) {
      while (input.peek(scan) != Ch.Newline && input.peek(scan) != Ch.EOF) scan++
    } else {
      break
    }
  }

  const next = input.peek(scan)
  if (next == Ch.Backtick) return
  // `pattern` declares a pattern synonym when a constructor follows it, and so
  // it does when an operator stands behind the name after it, which is how an
  // infix synonym is written. Anywhere else it is a name like any other, and
  // parsers are full of variables called `pattern`.
  if (wordAt(input, 0) == "pattern") {
    if (isUpper(next) || next == Ch.ParenL) return
    let ahead = scan
    while (isIdentifierChar(input.peek(ahead))) ahead++
    while (isSpace(input.peek(ahead))) ahead++
    const behind = input.peek(ahead)
    if (isSymbol(behind) && behind != Ch.Equals && behind != Ch.Pipe) return
  }
  if ((next == Ch.Bang || next == Ch.Tilde) && !isSymbol(input.peek(scan + 1))) {
    // A `!` or `~` written against its argument marks the pattern rather than
    // the name in front of it, and `a ~~> b = ...` declares the operator.
    if (isSpace(input.peek(scan + 1))) return
  } else if (isSymbol(next)) {
    const second = input.peek(scan + 1),
      third = input.peek(scan + 2)
    const signature = next == Ch.Colon && second == Ch.Colon && !isSymbol(third)
    const body = (next == Ch.Equals || next == Ch.Pipe) && !isSymbol(second)
    if (!signature && !body) return
  }
  input.acceptToken(DeclName, pos)
})

/// The `!` that makes a pattern strict and the `~` that makes it lazy. Both
/// characters spell operators as well, and GHC tells the two apart by the
/// whitespace around them: written against what follows it and with space in
/// front of it, the character marks a pattern, and written with space on both
/// sides it is the operator between two expressions. `m ! k` looks a map up and
/// `f !x` takes a strict argument.
export const patternMarks = new ExternalTokenizer((input: InputStream, stack: Stack) => {
  if (input.next != Ch.Bang && input.next != Ch.Tilde) return
  if (!stack.canShift(strictPrefix)) return
  const before = input.peek(-1)
  const opensBefore =
    before == Ch.EOF ||
    isSpace(before) ||
    before == Ch.ParenL ||
    before == Ch.BracketL ||
    before == Ch.BraceL ||
    before == Ch.Comma ||
    before == Ch.Semicolon
  if (!opensBefore) return
  const after = input.peek(1)
  if (after == Ch.EOF || isSpace(after) || isSymbol(after)) return
  // `(!)` is the operator itself rather than a mark on the bracket behind it.
  if (
    after == Ch.ParenR ||
    after == Ch.BracketR ||
    after == Ch.BraceR ||
    after == Ch.Comma
  )
    return
  input.acceptToken(strictPrefix, 1)
})
