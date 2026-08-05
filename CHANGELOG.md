## 0.1.1 (2026-08-06)

The repository link, which npm renders as a link and a browser cannot follow
with `git+` in front of it.

## 0.1.0 (2026-07-31)

### First release

Haskell language support: a Lezer grammar covering Haskell 2010 and the
extensions GHC 9 turns on for ordinary code, plus highlighting, folding,
indentation and completion.

CodeMirror has never shipped Haskell, and no Lezer grammar for it existed
anywhere. What an editor could fall back on was the CodeMirror 5 stream mode,
which colours a token at a time and knows nothing about the shape of what it is
reading.

The layout rule is the whole of the difficulty. Indentation opens and closes
blocks, a block also closes wherever the parser would otherwise fail, and a
block that opens no further right than the one around it is empty. None of that
can be written as a grammar, so an external tokenizer hands the parser the
braces and semicolons the report says are there.

The grammar was developed against 832 files of containers, text, aeson, lens,
xmonad and pandoc, of which 98.56% parse with no error node.
