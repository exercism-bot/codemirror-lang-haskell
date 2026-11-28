// The grammar tests prove the tree is right. These prove the things a tree is
// for: that the highlighter attaches tags to it, that the indenter knows where
// a block sits, and that a block folds. A styleTags entry naming a node that
// does not exist is the classic silent failure here, so it is worth a test that
// looks at the classes rather than at the tree.

import {test} from "node:test"
import assert from "node:assert"
import {haskell, haskellLanguage} from "../dist/index.js"
import {highlightTree, tagHighlighter, tags as t} from "@lezer/highlight"
import {EditorState} from "@codemirror/state"
import {getIndentation, foldable, ensureSyntaxTree} from "@codemirror/language"

const probe = tagHighlighter([
  {tag: t.moduleKeyword, class: "moduleKeyword"},
  {tag: t.definitionKeyword, class: "definitionKeyword"},
  {tag: t.controlKeyword, class: "controlKeyword"},
  {tag: t.keyword, class: "keyword"},
  {tag: t.string, class: "string"},
  {tag: t.character, class: "character"},
  {tag: t.number, class: "number"},
  {tag: t.atom, class: "atom"},
  {tag: t.lineComment, class: "comment"},
  {tag: t.blockComment, class: "comment"},
  {tag: t.docComment, class: "docComment"},
  {tag: t.meta, class: "meta"},
  {tag: t.namespace, class: "namespace"},
  {tag: t.definition(t.function(t.variableName)), class: "functionDefinition"},
  {tag: t.definition(t.propertyName), class: "propertyDefinition"},
  {tag: t.definition(t.className), class: "constructorDefinition"},
  {tag: t.definition(t.variableName), class: "definition"},
  {tag: t.function(t.variableName), class: "functionName"},
  {tag: t.className, class: "className"},
  {tag: t.typeName, class: "typeName"},
  {tag: t.propertyName, class: "propertyName"},
  {tag: t.variableName, class: "variableName"},
  {tag: t.typeOperator, class: "typeOperator"},
  {tag: t.definitionOperator, class: "define"},
  {tag: t.operator, class: "operator"},
  {tag: t.separator, class: "separator"},
  {tag: t.paren, class: "paren"},
  {tag: t.squareBracket, class: "squareBracket"},
  {tag: t.brace, class: "brace"}
])

function classesFor(code: string) {
  const tree = haskellLanguage.parser.parse(code)
  const found: Array<[string, string]> = []
  highlightTree(tree, probe, (from, to, classes) => found.push([code.slice(from, to), classes]))
  return found
}

function has(code: string, text: string, cls: string) {
  const found = classesFor(code)
  const hit = found.find(([slice]) => slice === text)
  assert.ok(hit, `nothing highlighted for ${JSON.stringify(text)} in ${JSON.stringify(code)}`)
  assert.ok(
    hit![1].split(" ").includes(cls),
    `${JSON.stringify(text)} got ${hit![1]}, expected to include ${cls}`
  )
}

test("keywords, literals and comments carry tags", () => {
  has("module M where\nx = 1", "module", "moduleKeyword")
  has("import Data.List", "import", "moduleKeyword")
  has("data Shape = Circle", "data", "definitionKeyword")
  has("f = case x of\n  _ -> 1", "case", "controlKeyword")
  has("f = do\n  run", "do", "controlKeyword")
  has("import qualified Data.Map", "qualified", "keyword")
  has('s = "hi"', '"hi"', "string")
  has("c = 'a'", "'a'", "character")
  has("n = 42", "42", "number")
  has("f _ = 1", "_", "atom")
  has("-- a note\nx = 1", "-- a note", "comment")
  has("{- outer {- inner -} still -}\nx = 1", "{- outer {- inner -} still -}", "comment")
  has("-- | what it does\nx = 1", "-- | what it does", "docComment")
  has("{-# INLINE x #-}\nx = 1", "{-# INLINE x #-}", "meta")
})

test("a name is tagged by what is being declared", () => {
  has("area r = r", "area", "functionDefinition")
  has("area :: Double", "area", "definition")
  has("data P = P { width :: Double }", "width", "propertyDefinition")
  has("data T where\n  MkT :: T", "MkT", "constructorDefinition")
})

test("a name is tagged by what is being said about it", () => {
  has("module Sample.Test where\nx = 1", "Sample.Test", "namespace")
  has("import qualified Data.Map as M\nx = M.empty", "M.", "namespace")
  has("f = Just 1", "Just", "className")
  has("f :: Maybe Int\nf = Nothing", "Maybe", "typeName")
  has("f :: Maybe a\nf = Nothing", "a", "typeName")
  has("f = P { width = 1 }", "width", "propertyName")
  has("f x = x", "x", "variableName")
})

test("the name an application calls is tagged as a function", () => {
  has("f = map show xs", "map", "functionName")
  has("f = map show xs", "show", "variableName")
  has("f = M.lookup k m", "lookup", "functionName")
  has("f = Just x", "Just", "className")
})

test("operators are tagged by what they do", () => {
  has("x = 1", "=", "define")
  has("f = do\n  a <- run", "<-", "define")
  has("f :: Int", "::", "typeOperator")
  has("f :: Int -> Int", "->", "typeOperator")
  has("f :: Show a => a", "=>", "typeOperator")
  has("f = a + b", "+", "operator")
  has("f = a : b", ":", "operator")
  has("f = a `div` b", "div", "operator")
})

// A new state parses for a few milliseconds and then stops, which on a busy
// machine leaves the tree unfinished. This finishes the parse, and the empty
// transaction hands the finished tree to the state.
function parsedState(code: string) {
  const state = EditorState.create({doc: code, extensions: [haskell()]})
  ensureSyntaxTree(state, code.length, 5000)
  return state.update({}).state
}

function indentAt(code: string, pos: number) {
  const state = parsedState(code)
  return getIndentation(state, pos)
}

test("a block indents to the column its items stand on", () => {
  const code = "main = do\n  putStrLn one\n\n"
  assert.equal(indentAt(code, code.length - 1), 2)
})

test("a fresh block indents by one unit", () => {
  const code = "main = do\n\n"
  assert.equal(indentAt(code, code.length - 1), 2)
})

test("a where block indents to its own declarations", () => {
  const code = "f = go\n  where\n      go = 1\n\n"
  assert.equal(indentAt(code, code.length - 1), 6)
})

test("a block folds", () => {
  const code = "main = do\n  run\n  stop\n"
  const state = parsedState(code)
  const range = foldable(state, 0, code.indexOf("\n"))
  assert.ok(range, "the body of a do block should be foldable")
})
