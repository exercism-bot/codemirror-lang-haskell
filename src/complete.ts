import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  ifNotIn,
  snippetCompletion as snip
} from "@codemirror/autocomplete"
import {syntaxTree} from "@codemirror/language"
import {Text} from "@codemirror/state"
import {NodeWeakMap, SyntaxNode} from "@lezer/common"

/// Snippets for the constructs people write most often in Haskell.
export const snippets: readonly Completion[] = [
  snip("${name} :: ${Type}\n${name} ${args} = ${}", {
    label: "fun",
    detail: "function with signature",
    type: "keyword"
  }),
  snip("${name} ${args}\n\t| ${condition} = ${}\n\t| otherwise = ${}", {
    label: "guard",
    detail: "function with guards",
    type: "keyword"
  }),
  snip("case ${expression} of\n\t${pattern} -> ${}", {
    label: "case",
    detail: "expression",
    type: "keyword"
  }),
  snip("if ${condition} then ${} else ${}", {
    label: "if",
    detail: "then else",
    type: "keyword"
  }),
  snip("let ${name} = ${value} in ${}", {
    label: "let",
    detail: "in",
    type: "keyword"
  }),
  snip("where\n\t${name} = ${}", {
    label: "where",
    detail: "block",
    type: "keyword"
  }),
  snip("do\n\t${}", {
    label: "do",
    detail: "block",
    type: "keyword"
  }),
  snip("\\${x} -> ${}", {
    label: "\\",
    detail: "lambda",
    type: "keyword"
  }),
  snip("[${expression} | ${x} <- ${list}]", {
    label: "[|]",
    detail: "list comprehension",
    type: "keyword"
  }),
  snip("foldr (\\${x} ${acc} -> ${}) ${initial} ${list}", {
    label: "foldr",
    detail: "fold with a lambda",
    type: "keyword"
  }),
  snip("data ${Name} = ${Constructor} deriving (Show, Eq)", {
    label: "data",
    detail: "type definition",
    type: "keyword"
  }),
  snip("data ${Name} = ${Name}\n\t{ ${field} :: ${Type}\n\t} deriving (Show, Eq)", {
    label: "data",
    detail: "record definition",
    type: "keyword"
  }),
  snip("newtype ${Name} = ${Name} ${Type} deriving (Show, Eq)", {
    label: "newtype",
    detail: "definition",
    type: "keyword"
  }),
  snip("type ${Name} = ${Type}", {
    label: "type",
    detail: "synonym",
    type: "keyword"
  }),
  snip("class ${Name} ${a} where\n\t${method} :: ${a} -> ${}", {
    label: "class",
    detail: "definition",
    type: "keyword"
  }),
  snip("instance ${Class} ${Type} where\n\t${method} = ${}", {
    label: "instance",
    detail: "definition",
    type: "keyword"
  }),
  snip("import qualified ${Data.Map} as ${M}", {
    label: "import",
    detail: "qualified",
    type: "keyword"
  }),
  snip("module ${Name} (${exports}) where\n\n${}", {
    label: "module",
    detail: "header",
    type: "keyword"
  })
]

// Every node here opens a scope: the names it binds are visible inside it and
// nowhere else. A `where` belongs to the binding or alternative it stands under,
// so it is read as part of that node's scope.
const ScopeNodes = new Set([
  "Module",
  "Bind",
  "LambdaExpression",
  "CaseAlternative",
  "DoExpression",
  "LetExpression",
  "ListExpression",
  "GuardedEquation"
])

type Def = (node: SyntaxNode, type: string) => void

// A pattern is written as an expression, so its variables are the unqualified
// `Variable` nodes in it. A record pattern `P {field = x}` names a field before
// its `=`, and that name binds nothing. A signature inside a pattern names
// types, and a lambda or block inside one binds its own names.
const notPattern = new Set([
  "Callee", "Type", "LambdaExpression", "CaseAlternative", "CaseExpression",
  "DoExpression", "LetExpression"
])

function patternVariables(node: SyntaxNode, def: Def) {
  if (node.name == "Variable") {
    const fieldName = node.parent?.name == "FieldBind" && !node.prevSibling && node.nextSibling
    if (!node.firstChild && !fieldName) def(node, "variable")
  } else if (!notPattern.has(node.name)) {
    for (let ch = node.firstChild; ch; ch = ch.nextSibling) patternVariables(ch, def)
  }
}

function isRhs(node: SyntaxNode) {
  return node.name == "=" || node.name == "->" || node.name == "GuardedEquation" ||
    node.name == "WhereBlock"
}

// `x <+> y = ...` defines an operator, and the operands are its parameters.
// `(a, b) = ...` binds `a` and `b` where the binding stands.
function definesOperator(lhs: SyntaxNode) {
  if (lhs.name != "OperatorExpression") return false
  for (let ch = lhs.firstChild; ch; ch = ch.nextSibling)
    if (ch.name == "Operator" || ch.name == "BacktickOperator") return true
  return false
}

// The name a type declaration introduces is the first constructor in its head,
// after any context. `class (Eq a) => Ord a` declares `Ord`.
function declaredType(type: SyntaxNode | null): SyntaxNode | null {
  if (!type) return null
  let found: SyntaxNode | null = null
  for (let ch = type.firstChild; ch; ch = ch.nextSibling) {
    if (ch.name == "=>") found = null
    else if (ch.name == "TypeConstructor" && !found) found = ch
  }
  return found
}

function gatherTypeDeclaration(node: SyntaxNode, def: Def) {
  const name = declaredType(node.getChild("Type"))
  if (name) def(name, node.name == "ClassDeclaration" ? "class" : "type")
  for (const con of node.getChildren("ConstructorDeclaration")) {
    const type = con.getChild("Type")
    const name = type?.getChild("TypeConstructor")
    if (name) def(name, "constant")
    for (const fields of type?.getChildren("RecordFields") ?? [])
      for (const field of fields.getChildren("FieldDeclaration"))
        for (const n of field.getChildren("DeclName")) def(n, "property")
  }
}

// What a node declares into the scope around it, when the walk over that scope
// meets it. Returning true stops the walk going into the node.
const gatherers: {[name: string]: (node: SyntaxNode, def: Def) => boolean} = {
  Bind(node, def) {
    const first = node.firstChild
    if (first?.name == "DeclName") {
      const hasParams = first.nextSibling && !isRhs(first.nextSibling)
      def(first, hasParams ? "function" : "variable")
    } else if (first && !definesOperator(first)) {
      patternVariables(first, def)
    }
    return true
  },
  TypeSignature(node, def) {
    const isFunction = !!node.getChild("Type")?.getChild("->")
    for (const n of node.getChildren("DeclName")) def(n, isFunction ? "function" : "variable")
    return true
  },
  DataDeclaration(node, def) {
    gatherTypeDeclaration(node, def)
    for (const block of node.getChildren("GadtSignature"))
      for (const n of block.getChildren("Constructor")) def(n, "constant")
    return true
  },
  NewtypeDeclaration(node, def) {
    gatherTypeDeclaration(node, def)
    return true
  },
  TypeSynonym(node, def) {
    gatherTypeDeclaration(node, def)
    return true
  },
  ClassDeclaration(node, def) {
    gatherTypeDeclaration(node, def)
    return false
  },
  BindStatement(node, def) {
    if (node.firstChild) patternVariables(node.firstChild, def)
    return false
  },
  ImportDeclaration(node, def) {
    const as = node.getChild("as")
    const alias = as?.nextSibling
    if (alias?.name == "ModuleName") def(alias, "namespace")
    return true
  },
  InstanceDeclaration() {
    return true
  }
}

// The names a scope node binds itself: a function's parameters, a lambda's
// arguments, the variables a `case` pattern or a generator binds.
function ownBindings(node: SyntaxNode, def: Def) {
  switch (node.name) {
    case "Bind": {
      const first = node.firstChild
      if (first?.name == "DeclName") {
        for (let ch = first.nextSibling; ch && !isRhs(ch); ch = ch.nextSibling)
          patternVariables(ch, def)
      } else if (first && definesOperator(first)) {
        patternVariables(first, def)
      }
      break
    }
    case "LambdaExpression":
      for (let ch = node.firstChild?.nextSibling; ch && ch.name != "->"; ch = ch.nextSibling)
        patternVariables(ch, def)
      break
    case "CaseAlternative":
      if (node.firstChild) patternVariables(node.firstChild, def)
      break
    case "ListExpression":
    case "GuardedEquation":
      for (let ch = node.firstChild; ch; ch = ch.nextSibling)
        if (ch.name == "<-" && ch.prevSibling) patternVariables(ch.prevSibling, def)
      break
  }
}

const cache = new NodeWeakMap<readonly Completion[]>()

function getScope(doc: Text, node: SyntaxNode): readonly Completion[] {
  const cached = cache.get(node)
  if (cached) return cached
  const completions: Completion[] = []
  const seen = new Set<string>()
  const def: Def = (n, type) => {
    const label = doc.sliceString(n.from, n.to)
    if (!label || seen.has(label)) return
    seen.add(label)
    completions.push({label, type})
  }
  ownBindings(node, def)
  const walk = (parent: SyntaxNode) => {
    for (let ch = parent.firstChild; ch; ch = ch.nextSibling) {
      const gather = gatherers[ch.name]
      if (gather && gather(ch, def)) continue
      if (!ScopeNodes.has(ch.name)) walk(ch)
    }
  }
  walk(node)
  cache.set(node, completions)
  return completions
}

const Identifier = /^[\w'\xa1-￿]*$/

const dontComplete = [
  "String",
  "Char",
  "Number",
  "LineComment",
  "BlockComment",
  "DocComment",
  "Pragma",
  "QuasiQuote",
  "Directive"
]

/// Completes the names declared in the file that are in scope at the cursor:
/// top-level functions, types and constructors, parameters, pattern variables,
/// and the bindings of `let`, `where` and `do`.
export const localCompletionSource: CompletionSource = (
  context: CompletionContext
): CompletionResult | null => {
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1)
  if (dontComplete.includes(inner.name)) return null
  const word = context.matchBefore(/[\w'\xa1-￿]+/)
  if (!word && !context.explicit) return null
  // `Map.l` asks for a name out of another module, which this file does not
  // declare.
  const before = context.state.sliceDoc(Math.max(0, (word?.from ?? context.pos) - 1), word?.from ?? context.pos)
  if (before == ".") return null
  let options: Completion[] = []
  for (let pos: SyntaxNode | null = inner; pos; pos = pos.parent)
    if (ScopeNodes.has(pos.name)) options = options.concat(getScope(context.state.doc, pos))
  return {
    options,
    from: word ? word.from : context.pos,
    validFor: Identifier
  }
}

/// Wraps a completion source so it says nothing in strings and comments.
export function outsideLiterals(source: CompletionSource): CompletionSource {
  return ifNotIn(dontComplete, source)
}
