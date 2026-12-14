// Lint-regel (#15, B-07): UI-teksten staan in apps/gezinsplan/src/i18n/nl-BE.json, niet in de JSX.
// Gemeld worden: JSX-tekst met letters, en letterlijke strings in tekstattributen of in een
// `title`/`label`-prop. Gebruik `t('sleutel')`.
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
    return {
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
        if ((v.type === 'Literal' && typeof v.value === 'string' && HEEFT_LETTERS.test(v.value)) ||
            (v.type === 'TemplateLiteral' && v.quasis.some((q) => HEEFT_LETTERS.test(q.value.raw)))) {
          context.report({ node: v, messageId: 'tekst' })
        }
      },
    }
  },
}
