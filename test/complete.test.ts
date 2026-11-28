// These tests put the cursor at the `‸` in each snippet of code and ask every
// completion source the language provides what it would offer there.

import {test} from "node:test"
import assert from "node:assert"
import {haskell, snippets} from "../dist/index.js"
import {EditorState} from "@codemirror/state"
import {ensureSyntaxTree} from "@codemirror/language"
import {CompletionContext} from "@codemirror/autocomplete"
import type {CompletionResult, CompletionSource} from "@codemirror/autocomplete"

async function labelsAt(code: string, explicit = false) {
  const pos = code.indexOf("‸")
  const doc = code.slice(0, pos) + code.slice(pos + 1)
  // A new state parses for a few milliseconds and then stops, which on a busy
  // machine leaves the tree unfinished. This finishes the parse, and the empty
  // transaction hands the finished tree to the state.
  const created = EditorState.create({doc, extensions: [haskell()]})
  ensureSyntaxTree(created, doc.length, 5000)
  const state = created.update({}).state
  const context = new CompletionContext(state, pos, explicit)
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos)
  const labels: string[] = []
  for (const source of sources) {
    const result = (await source(context)) as CompletionResult | null
    if (result) for (const option of result.options) labels.push(option.label)
  }
  return labels
}

async function offers(code: string, ...names: string[]) {
  const labels = await labelsAt(code)
  for (const name of names)
    assert.ok(labels.includes(name), `expected ${name} at the cursor in ${JSON.stringify(code)}`)
}

async function withholds(code: string, ...names: string[]) {
  const labels = await labelsAt(code)
  for (const name of names)
    assert.ok(!labels.includes(name), `did not expect ${name} at the cursor in ${JSON.stringify(code)}`)
}

test("keywords, Prelude names and snippets are offered", async () => {
  await offers("main = ma‸", "map", "mapM_", "maybe")
  await offers("f :: Ma‸", "Maybe")
  await offers("f = c‸", "case", "fun", "class")
})

test("top-level functions and values are offered everywhere", async () => {
  await offers("double x = x * 2\n\nmain = print (dou‸)", "double")
  await offers("main = print limit\n\nlimit = 10\nx = li‸", "limit")
  await offers("isEven :: Int -> Bool\nisEven = even\nf = is‸", "isEven")
})

test("a parameter is offered in its own equation only", async () => {
  await offers("area width height = wid‸", "width", "height")
  await withholds("area width height = width * height\nother = wid‸", "width", "height")
})

test("pattern variables are offered", async () => {
  await offers("sumList (first:rest) = fir‸", "first", "rest")
  await offers("f all@(Just inner) = inn‸", "all", "inner")
  await offers("f (Point px py) = p‸", "px", "py")
})

test("a where block is in scope across the whole binding", async () => {
  await offers(
    "score n\n  | n > cutoff = bon‸\n  | otherwise = 0\n  where\n    cutoff = 10\n    bonus = 5",
    "cutoff",
    "bonus"
  )
  await withholds("f x = 1\n  where\n    helper = 2\ng = hel‸", "helper")
})

test("do bindings and let statements are offered inside the do block", async () => {
  await offers("main = do\n  line <- getLine\n  let trimmed = line\n  putStrLn tri‸", "line", "trimmed")
})

test("lambda, case, let and comprehension bindings are offered in their bodies", async () => {
  await offers("f = map (\\item -> ite‸) xs", "item")
  await withholds("f = map (\\item -> item) xs\ng = ite‸", "item")
  await offers("f m = case m of\n  Just value -> val‸\n  Nothing -> 0", "value")
  await withholds("f m = case m of\n  Just value -> value\n  Nothing -> val‸", "value")
  await offers("f = let total = 3 in tot‸", "total")
  await offers("squares = [square * 2 | square <- [1..10], sq‸]", "square")
})

test("pattern guards bind names in their own equation", async () => {
  await offers("f k m\n  | Just found <- lookup k m = fou‸\n  | otherwise = 0", "found")
})

test("types, constructors, fields and classes are offered", async () => {
  const code = "data Shape = Circle Double | Square Double\n" +
    "data Point = Point { xCoord :: Double }\n" +
    "newtype Name = Name String\n" +
    "type Grid = [[Int]]\n" +
    "class Container f where\n  empty :: f a\n"
  await offers(code + "area :: S‸", "Shape")
  await offers(code + "area :: P‸", "Point")
  await offers(code + "area :: N‸", "Name")
  await offers(code + "area :: G‸", "Grid")
  await offers(code + "area :: C‸", "Container")
  await offers(code + "x = Ci‸", "Circle", "Square")
  await offers(code + "x = xC‸", "xCoord")
  await offers(code + "x = em‸", "empty")
})

test("an import alias is offered", async () => {
  await offers("import qualified Data.Map as Map\nx = Ma‸", "Map")
})

test("nothing is offered in strings and comments", async () => {
  const code = "double x = x * 2\n"
  assert.deepEqual(await labelsAt(code + 'main = putStrLn "dou‸"'), [])
  assert.deepEqual(await labelsAt(code + "-- dou‸"), [])
  assert.deepEqual(await labelsAt(code + "{- dou‸ -}"), [])
})

test("a qualified name gets no local names", async () => {
  await withholds("double x = x\nf = Map.dou‸", "double")
})

test("a snippet inserts its template with the fields filled by their names", () => {
  const insert = (label: string, detail?: string) => {
    const snippet = snippets.find(s => s.label == label && (!detail || s.detail == detail))!
    let state = EditorState.create({doc: ""})
    const view = {state, dispatch(tr: any) { this.state = tr.state }}
    ;(snippet.apply as Function)(view, snippet, 0, 0)
    return view.state.doc.toString()
  }
  assert.equal(insert("\\"), "\\x -> ")
  assert.equal(insert("fun"), "name :: Type\nname args = ")
  assert.equal(insert("case"), "case expression of\n  pattern -> ")
})
