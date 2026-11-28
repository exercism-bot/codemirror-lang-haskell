# @exercism/codemirror-lang-haskell

This is Exercism's fork of
[@codincod/codemirror-lang-haskell](https://codeberg.org/reeven/codemirror-lang-haskell),
written by CodinCod. Exercism uses it in the Haskell editor on
[exercism.org](https://exercism.org). Our changes live on the `exercism` branch,
and `master` follows upstream.

The fork adds three things:

- The name an application calls sits in a `Callee` node, so `map` in `map show xs`
  is highlighted as a function.
- Completion offers the names declared in the file that are in scope at the
  cursor. That covers top-level functions, types, constructors, record fields,
  class methods and import aliases, and also parameters, pattern variables, and
  the bindings of `where`, `let`, `do`, `case`, lambdas, guards and list
  comprehensions.
- Completion offers snippets for functions, guards, `case`, `if`, `let`,
  `where`, `do`, lambdas, list comprehensions, `data`, `newtype`, `type`,
  `class`, `instance`, imports and the module header. It offers nothing inside
  strings and comments.

The rest of this README is upstream's.

This package implements Haskell language support for the
[CodeMirror](https://codemirror.net/) code editor, using a
[Lezer](https://lezer.codemirror.net/) grammar written for this package.

CodeMirror has never shipped Haskell. What a CodeMirror 6 editor can fall back
on is the stream mode from CodeMirror 5, which colours keywords and literals a
token at a time and knows nothing about the shape of what it is reading. No
Lezer grammar for Haskell existed anywhere before this one.

Written in part for [CodinCod](https://codincod.com/), a competitive coding
platform, where it colours the editor people solve puzzles in.

This code is released under an
[MIT license](https://codeberg.org/reeven/codemirror-lang-haskell/src/branch/master/LICENSE).

## Usage

```javascript
import {EditorView, basicSetup} from "codemirror"
import {haskell} from "@exercism/codemirror-lang-haskell"

const view = new EditorView({
  parent: document.body,
  doc: `module Main where

import Data.List (sort)

main :: IO ()
main = do
  input <- getContents
  mapM_ print (sort (map read (lines input) :: [Int]))
`,
  extensions: [basicSetup, haskell()]
})
```

## Coverage

Haskell 2010, and the extensions GHC 9 turns on for ordinary code: bang
patterns, lambda case, multi-way if, GADTs, standalone and strategy deriving,
type families, functional dependencies, pattern synonyms, view patterns, tuple
sections, `BlockArguments`, `ImportQualifiedPost`, `MagicHash`, `PackageImports`,
`RecordWildCards`, `UnicodeSyntax`, the arrow `proc` notation, quasi quotes, and
the Template Haskell quotations and splices written `[| |]`, `[e| |]`, `[p| |]`,
`[t| |]`, `[d| |]`, `[|| ||]`, `''Name` and `$( )`.

Measured against 51365 files of Haskell that somebody else wrote, drawn from
297 projects and from Hackage, 97.49% parse with no error node. The largest
groups in it:

| | files | clean |
| --- | --- | --- |
| [amazonka](https://github.com/brendanhay/amazonka) | 498 | 100.00% |
| [wire-server](https://github.com/wireapp/wire-server) | 486 | 99.79% |
| [plutus](https://github.com/IntersectMBO/plutus) | 491 | 98.37% |
| Hackage releases | 15481 | 97.85% |
| [clash-compiler](https://github.com/clash-lang/clash-compiler) | 467 | 97.22% |
| [haskell-language-server](https://github.com/haskell/haskell-language-server) | 449 | 96.88% |
| [ghc](https://gitlab.haskell.org/ghc/ghc) | 495 | 93.94% |
| | **51365** | **97.49%** |

The first release was measured against six libraries, and against a 12000-file
sample of this corpus it read 81.41%. Reading those failures is what the 0.2.0
changelog entry is.

The corpus does not ship with this package. It belongs to the projects in it and
carries their licences, so `npm run measure` takes the path to your own copy of
it.

## What a tokenizer has to settle

Most of Haskell can be written down as a grammar. Seven things cannot, and
they are the whole of `tokens.ts`.

**Indentation opens and closes blocks.** A `where`, a `do`, a `let` or an `of`
opens a block at the column of the token after it, a line beginning at exactly
that column starts a new item, and the first token to the left of it ends the
block. Almost no Haskell writes the braces and semicolons the report says are
there, so the tokenizer puts them back: it hands the parser a `blockOpen`, a
`blockSep` and a `blockEnd` with no text in them, standing where the
indentation put them. Where somebody did write the braces, they are read as the
same two tokens, which is what lets one rule in the grammar serve both.

**A block also closes where the parser would fail.** `let x = 1 in x` keeps the
`in` on the same line and nothing is indented differently, so no column says
the block is over. The report closes an implicit block wherever the parser
would otherwise fail, and the only thing that knows is the parser, so the
tokenizer asks it: before `in`, `then`, `else`, `of`, `where`, a closing
bracket or a comma, it checks whether the parser could shift that token, and
ends the block where it could not.

**A block that opens too far left is empty.** A `where` with nothing under it,
followed by a declaration at the left margin, opens a block and closes it in
the same place. That is the rule that keeps the declaration below it a
declaration rather than an error.

**Block comments nest.** `{- {- -} -}` is one comment rather than two, which no
regular token can count. Two things ride along with them: `{-# ... #-}` is a
pragma rather than a comment, and Haddock's `-- |`, `-- ^`, `{-| ... -}` and
`{-^ ... -}` are documentation rather than either, so a highlighter can give
all three different colours. A line comment is two or more dashes that no
symbol character follows, which is what keeps `-->` an operator.

**A name may carry its module.** `Data.Map.insert` is one name in three parts,
and the dots in it are not the composition operator. The tokenizer reads the
module part off the front and hands it over as a token of its own, so it can be
coloured as the namespace it is, and so `M.map`, `M.Map` and `M.!` need one
rule each rather than three. Which of the three follows is decided there as
well: `f M.x` applies a function and `f M.+ y` does not, and one token of
lookahead is not enough to tell them apart afterwards.

**A bracket and a bar open a quotation or a comprehension.** `[t| Int64 |]` is
Template Haskell and `[t|t<-ts]` is a list comprehension, and which is meant
depends on whether `TemplateHaskell` is on, which is written in a pragma or in
the file that builds the package. The bracket that closes the run says it
instead: a quotation ends on `|]` and a comprehension on `]`, so the tokenizer
reads ahead, counting the brackets it passes, and sees which comes first.

**Whitespace says what `!` and `~` mean.** `m ! k` looks something up and
`f !x = ...` takes a strict argument, and the difference is the space. GHC
decides it that way and so does this: a `!` or a `~` with space in front of it
and none behind it marks a pattern, and everywhere else it is an operator.

**A name being declared looks like any other name.** `f x = x` declares `f`,
and `xs !! n = ...` declares the operator and neither name around it. Which one
it is depends on what stands after the name, and an LR parser cannot hold both
readings open long enough to find out, so the tokenizer looks one token ahead
and decides, the same way it does for Odin. An operator behind the name means
the name is not the one being declared, and `::`, `∷`, `=` and `|` are what say
otherwise: the first two open a signature and the others open a body.

## What the tree does not say

**Patterns are expressions.** Haskell writes them with the same syntax, and the
difference between `Just x` in a `case` and `Just x` in an argument is which
side of the equals sign it stands on. Reading them as one thing accepts a few
programs GHC rejects and refuses none that it accepts, which is the trade every
highlighting grammar makes.

**Types are their own small grammar.** That is the opposite decision, and it is
made for the highlighter: a name in a type is a type name, and the only way to
say so is for the tree to know it is in a type. Types are read as a flat run of
elements rather than as a tree of arrows, because nothing that reads this tree
cares how `a -> b -> c` associates.

**An operator chain is flat as well.** Haskell resolves fixity after parsing,
with `infixl` declarations the parser may never have read, so `a + b * c` is
one run of three operands rather than a tree. A run that begins or ends on its
operator is a section, a negation, or `(+)` on its own, and all three are the
same shape here.

**A lambda ends where its chain ends.** `\x -> a + b` reads the whole of
`a + b` as the body, which is what Haskell means, and it is why a lambda, a
`let` and an `if` stand at the end of an operator chain and nowhere else in
one. A `do` and a `case` end on a block instead, and the block says where they
end, so a chain may carry on after those.

## What is left out

**A quasi quoter's body.** `[sql| ... |]` holds somebody else's language, so
the whole run from the bracket to the `|]` arrives as one `QuasiQuote` token and
nothing inside it is read. A grammar that reads SQL is a grammar for SQL.

**The C preprocessor.** `#if`, `#else` and `#endif` lines are skipped the way
comments are, which is right for a file that turns one feature on and wrong for
a file that writes a declaration twice. Both branches reach the parser, and one
of them is usually the error.
