import {parser} from "./parser.js"
import {
  LRLanguage,
  LanguageSupport,
  foldNodeProp,
  indentService,
  syntaxTree
} from "@codemirror/language"
import {styleTags, tags as t} from "@lezer/highlight"
import {completeFromList, CompletionSource} from "@codemirror/autocomplete"
import {localCompletionSource, outsideLiterals, snippets} from "./complete.js"
import {SyntaxNode} from "@lezer/common"
import {EditorState} from "@codemirror/state"

// The body of a block is everything below the line it opens on. Folding it
// leaves the `where`, the `do` or the head of the declaration in view, which is
// the line that says what was folded away.
function foldBody(node: SyntaxNode, state: EditorState) {
  const line = state.doc.lineAt(node.from)
  return node.to > line.to ? {from: line.to, to: node.to} : null
}

// Nothing in the tree says where the line somebody is typing belongs, because
// a block ends at the last token in it and the new line is past that. So the
// line above is read instead: a line that opens a block is followed by one
// indented under it, and every other line is followed by one at its own
// indentation. That is the rule people follow by hand.
const opensBlock = /(^|[^\w'])(do|mdo|where|of|let)$/
const continuesLine = /(=|->|<-|=>|\$|\||,|\(|\[|\{|`|::|\bif|\bthen|\belse|\bcase)$/
const wantsIndent = /^\s*(where|then|else)\b/

const indentHaskell = indentService.of((context, pos) => {
  const inside = syntaxTree(context.state).resolveInner(pos, -1).name
  if (inside == "BlockComment" || inside == "DocComment" || inside == "Pragma") return null

  let line = context.lineAt(pos, -1)
  while (!/\S/.test(line.text) && line.from > 0) line = context.lineAt(line.from - 1, -1)
  if (!/\S/.test(line.text)) return 0

  const code = line.text.replace(/\s*--(\s.*|-*)$/, "").trimEnd()
  const base = context.lineIndent(line.from)
  if (opensBlock.test(code) || continuesLine.test(code)) return base + context.unit
  if (wantsIndent.test(context.state.doc.sliceString(pos, pos + 20))) return base + context.unit
  return base
})

export const haskellLanguage = LRLanguage.define({
  name: "haskell",
  parser: parser.configure({
    props: [
      foldNodeProp.add({
        "WhereBlock DoExpression CaseExpression LetExpression LetStatement": foldBody,
        "DataDeclaration ClassDeclaration InstanceDeclaration Bind": foldBody,
        "BlockComment DocComment": foldBody
      }),
      styleTags({
        "module import": t.moduleKeyword,
        "data newtype type class instance deriving foreign default": t.definitionKeyword,
        "where let in of": t.definitionKeyword,
        "case if then else do": t.controlKeyword,
        "infix infixl infixr": t.keyword,
        "qualified as hiding family stock anyclass via pattern export mdo forall":
          t.keyword,
        Number: t.number,
        String: t.string,
        Char: t.character,
        Wildcard: t.atom,
        LineComment: t.lineComment,
        BlockComment: t.blockComment,
        DocComment: t.docComment,
        Pragma: t.meta,
        QuasiQuote: t.special(t.string),
        "DeclarationQuoteOpen QuoteOpen TypedQuoteOpen TypeQuoteOpen |] ||]": t.meta,
        Qualifier: t.namespace,
        OperatorQualifier: t.namespace,
        ModuleName: t.namespace,
        "ModuleName/Qualifier": t.namespace,
        DeclName: t.definition(t.variableName),
        "Bind/DeclName": t.definition(t.function(t.variableName)),
        "FieldDeclaration/DeclName": t.definition(t.propertyName),
        "GadtSignature/Constructor": t.definition(t.className),
        "FieldBind/Variable": t.propertyName,
        "Callee/Variable": t.function(t.variableName),
        Variable: t.variableName,
        Constructor: t.className,
        TypeConstructor: t.typeName,
        TypeVariable: t.typeName,
        "Operator ConstructorOperator BacktickOperator": t.operator,
        "TypeOperator TypeConstructorOperator": t.typeOperator,
        "= <-": t.definitionOperator,
        ":: -> =>": t.typeOperator,
        '| .. @ ~ "!" \\': t.operator,
        "'": t.meta,
        "''": t.meta,
        "` ; ,": t.separator,
        "( )": t.paren,
        "[ ]": t.squareBracket,
        "{ }": t.brace
      })
    ]
  }),
  languageData: {
    commentTokens: {line: "--", block: {open: "{-", close: "-}"}},
    closeBrackets: {brackets: ["(", "[", "{", '"']},
    indentOnInput: /^\s*(where|in|then|else|of|deriving)$/
  }
})

const keywords = (
  "module import qualified as hiding where let in do case of if then else " +
  "data newtype type class instance deriving foreign infix infixl infixr " +
  "default forall family pattern stock anyclass via mdo"
)
  .split(" ")
  .map(label => ({label, type: "keyword"}))

// The Prelude is in scope in every file that does not say otherwise, so its
// names are the ones worth proposing without reading the imports.
const preludeValues = [
  "abs", "all", "and", "any", "appendFile", "asTypeOf", "break", "ceiling", "compare",
  "concat", "concatMap", "const", "curry", "cycle", "div", "divMod", "drop", "dropWhile",
  "either", "elem", "error", "errorWithoutStackTrace", "even", "exp", "filter", "flip",
  "floor", "fmap", "foldl", "foldMap", "foldr", "fromEnum", "fromInteger", "fromIntegral",
  "fromRational", "fst", "gcd", "getContents", "getLine", "head", "id", "init", "interact",
  "ioError", "iterate", "last", "lcm", "length", "lines", "log", "lookup", "map", "mapM",
  "mapM_", "max", "maximum", "maybe", "min", "minimum", "mod", "negate", "not", "notElem",
  "null", "odd", "or", "otherwise", "print", "product", "properFraction", "putStr",
  "putStrLn", "quot", "quotRem", "read", "readFile", "readLn", "realToFrac", "recip",
  "rem", "repeat", "replicate", "return", "reverse", "round", "scanl", "scanl1", "scanr",
  "scanr1", "seq", "sequence", "sequenceA", "sequence_", "show", "showString", "signum",
  "snd", "span", "splitAt", "sqrt", "subtract", "sum", "tail", "take", "takeWhile",
  "toEnum", "toInteger", "toRational", "traverse", "truncate", "uncurry", "undefined",
  "unlines", "until", "unwords", "unzip", "unzip3", "words", "writeFile", "zip", "zip3",
  "zipWith", "zipWith3"
].map(label => ({label, type: "function"}))

const preludeTypes = [
  "Bool", "Bounded", "Char", "Double", "Either", "Enum", "Eq", "Float", "Floating",
  "Foldable", "Fractional", "Functor", "IO", "IOError", "Int", "Integer", "Integral",
  "Maybe", "Monad", "MonadFail", "Monoid", "Num", "Ord", "Ordering", "Rational", "Read",
  "Real", "RealFloat", "RealFrac", "Semigroup", "Show", "String", "Traversable", "Word"
].map(label => ({label, type: "type"}))

const constructors = [
  "True", "False", "Nothing", "Just", "Left", "Right", "LT", "EQ", "GT"
].map(label => ({label, type: "constant"}))

/// Autocompletion for Haskell's keywords, the snippets, and the names the
/// Prelude puts in scope whether a file imports anything or not. It offers
/// nothing inside strings and comments.
export const haskellCompletion: CompletionSource = outsideLiterals(completeFromList([
  ...snippets,
  ...keywords,
  ...preludeValues,
  ...preludeTypes,
  ...constructors
]))

/// Haskell language support, with completion for keywords, snippets, Prelude
/// names and the names declared in the file.
export function haskell() {
  return new LanguageSupport(haskellLanguage, [
    indentHaskell,
    haskellLanguage.data.of({autocomplete: haskellCompletion}),
    haskellLanguage.data.of({autocomplete: localCompletionSource})
  ])
}

export {parser, localCompletionSource, snippets}
