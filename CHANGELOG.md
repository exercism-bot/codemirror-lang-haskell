## 0.2.0 (2026-08-13)

### From 81.41% to 97.51% of published Haskell

The first release was measured against six libraries. Six libraries turned out
to be a narrow sample. Against a corpus of 51365 files from 297 projects, the
same grammar read 81.41% of a 12000-file sample with no error node, and eleven
changes took it to 97.51%. Over all 51365 files the figure is 97.49%.

**`ImportQualifiedPost` was most of the gap.**
`import Arkham.Act.Cards qualified as Cards` stood at 1099 sites in 301 of 3000
files sampled. GHC 8.10 put the word behind the module name so that a list of
imports lines up on the names, and a great deal of the Haskell published since
is written that way. One optional word in the import rule was worth nine points
on its own. The quoted package name of `PackageImports` came with it.

**Quasi quotes are read.** `[sql| ... |]` holds somebody else's language, so
there is nothing for a Haskell parser to do with it but read to the `|]` and
hand the run over as one token. The lettered Template Haskell quotations
`[e| |]`, `[p| |]`, `[t| |]` and `[d| |]` hold Haskell of a kind their letter
names, and each is parsed as that kind. The typed `[|| ||]` is read as well.

The reason the first release left all of these out was that `[t| Int64 |]` and
the list comprehension `[t|t<-ts]` are written alike, and which is meant depends
on whether `TemplateHaskell` is on. The bracket that closes the run says it
instead: a quotation ends on `|]` and a comprehension on `]`, and the tokenizer
reads ahead to see which comes first.

**`RecordWildCards`.** `Foo {username = v, ..}` writes the `..` behind the
fields somebody named, which the record rule did not allow.

**`BlockArguments`.** `for_ xs \x -> ...` and `flip runBuilder mempty do ...`
pass a block as an argument with no `$` in front of it. An application that ends
on a block reaches as far right as the block does, so it ends the operator chain
it stands in.

**`UnicodeSyntax`.** 564 files in the corpus write `∷`, `→`, `⇒`, `←` or `∀`.
Each spelling is specialized to the same node as the ASCII one, so the tree says
`::` whichever character the file used. The set of five was checked against
`grammar/lexeme.js` in tree-sitter-haskell, which has the same list plus the
linear arrow `⊸`.

**The smaller ones.** A closed type family's `where` holds equations rather
than declarations, so `type family F a where F [e] = e` reads its right hand
side as a type. A binding carries its own signature: `let i :: Int = ...`. An
unboxed literal keeps its hash, which is what `1#` and `42##` are made of. A
`foreign import` names its calling convention in capitals, because
`WINDOWS_CCONV` is a macro the Win32 packages define. A pattern signature names
several synonyms at once. A semicolon somebody wrote may stand where there is
nothing to separate, which is how the older GHC sources lay out a braced `do`.

### New nodes

`QuasiQuote` covers a quasi quoter's name and its body. `QuoteOpen`,
`TypeQuoteOpen`, `DeclarationQuoteOpen` and `TypedQuoteOpen` open the four
Template Haskell quotations, and `||]` closes the typed one. `TypeEquation` is
one equation of a closed type family. The old `[|` node is gone; `QuoteOpen`
stands where it did.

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
