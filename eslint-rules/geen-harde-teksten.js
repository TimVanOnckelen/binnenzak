// Lint-regel (#15, B-07): UI-teksten staan in apps/gezinsplan/src/i18n/nl-BE.json, niet in de JSX.
// Gemeld worden: JSX-tekst met letters, en letterlijke strings in tekstattributen of in een
// `title`/`label`-prop. Ook letterlijke teksten in een ternary, in `a && 'tekst'`, in `{'tekst'}`
// en in een variabele die in JSX gebruikt wordt (#83). Gebruik `t('sleutel')`.
const ATTRIBUTEN = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'title', 'placeholder', 'alt', 'label'])
const PROPS = new Set(['label', 'title', 'placeholder', 'text', 'message'])
const AANROEPEN = new Set(['notify', 'confirmDiscard', 'confirm', 'alert', 'setToast', 'showNotice'])
const HEEFT_LETTERS = /\p{L}{2,}/u

export default {
  meta: { type: 'problem', schema: [], messages: {
    tekst: 'Hardgecodeerde UI-tekst. Zet de tekst in nl-BE.json en gebruik t(\'sleutel\') (B-07).',
  } },
  create(context) {
    const letterlijk = (v) =>
      (v.type === 'Literal' && typeof v.value === 'string' && HEEFT_LETTERS.test(v.value)) ||
      (v.type === 'TemplateLiteral' && v.quasis.some((q) => HEEFT_LETTERS.test(q.value.raw)))
    // Zoekt (door ternaries, `&&`/`||`/`??` en variabelen heen) naar een letterlijke tekst met letters.
    const bevatTekst = (v, scope, gezien = new Set()) => {
      if (!v) return null
      if (letterlijk(v)) return v
      if (v.type === 'ConditionalExpression') return bevatTekst(v.consequent, scope, gezien) || bevatTekst(v.alternate, scope, gezien)
      if (v.type === 'LogicalExpression') return bevatTekst(v.left, scope, gezien) || bevatTekst(v.right, scope, gezien)
      if (v.type === 'TSAsExpression' || v.type === 'TSNonNullExpression') return bevatTekst(v.expression, scope, gezien)
      if (v.type === 'Identifier' && scope) {
        let s = scope
        let variabele
        while (s && !variabele) { variabele = s.set.get(v.name); s = s.upper }
        if (!variabele || gezien.has(variabele) || variabele.defs.length !== 1) return null
        gezien.add(variabele)
        const def = variabele.defs[0]
        if (def.type === 'Variable' && def.node.id.type === 'Identifier') return bevatTekst(def.node.init, variabele.scope, gezien)
      }
      return null
    }
    const meld = (node) => context.report({ node, messageId: 'tekst' })
    return {
      JSXExpressionContainer(node) {
        // Attributen met een eigen controle (hieronder) worden daar behandeld.
        if (node.parent.type === 'JSXAttribute') return
        const scope = context.sourceCode.getScope(node)
        const gevonden = bevatTekst(node.expression, scope)
        if (gevonden) meld(node.expression)
      },
      Property(node) {
        const naam = node.key.type === 'Identifier' ? node.key.name : node.key.value
        if (PROPS.has(naam) && letterlijk(node.value)) context.report({ node: node.value, messageId: 'tekst' })
      },
      CallExpression(node) {
        const c = node.callee
        const naam = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && c.property.type === 'Identifier' ? c.property.name : ''
        if (AANROEPEN.has(naam) && node.arguments[0] && letterlijk(node.arguments[0])) {
          context.report({ node: node.arguments[0], messageId: 'tekst' })
        }
      },
      JSXText(node) {
        if (HEEFT_LETTERS.test(node.value)) context.report({ node, messageId: 'tekst' })
      },
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || !ATTRIBUTEN.has(node.name.name) || !node.value) return
        let v = node.value
        if (v.type === 'JSXExpressionContainer') v = v.expression
        if (bevatTekst(v, context.sourceCode.getScope(node))) meld(v)
      },
    }
  },
}
