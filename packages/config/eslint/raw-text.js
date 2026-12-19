// SPDX-License-Identifier: AGPL-3.0-only
const LETTERS = /\p{L}/u;
const TEXT_PROPS =
  /^(title|label|placeholder|alt|children|aria-label|accessibility(Label|Hint|Value))$/;
/** Screen titles, which are options of the router. */
const TEXT_OPTIONS = /^(title|headerTitle|headerBackTitle|tabBarLabel)$/;

/**
 * Text that a user can see or hear must come from the catalogs. Symbols such as "·" may stay in the code.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
export const rawText = {
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Interface text comes from the catalogs' },
    messages: { raw: 'Put this text in packages/i18n/catalogs and use t().' },
  },
  create(context) {
    /**
     * Reports the texts that can be the value of an expression, but not those inside calls or comparisons.
     *
     * @param {any} node
     */
    function check(node) {
      switch (node?.type) {
        case 'JSXText':
        case 'Literal':
          if (typeof node.value === 'string' && LETTERS.test(node.value)) {
            context.report({ node, messageId: 'raw' });
          }
          break;
        case 'TemplateLiteral':
          if (node.quasis.some((/** @type {any} */ part) => LETTERS.test(part.value.raw))) {
            context.report({ node, messageId: 'raw' });
          }
          break;
        case 'JSXExpressionContainer':
        case 'TSAsExpression':
        case 'TSNonNullExpression':
          check(node.expression);
          break;
        case 'ConditionalExpression':
          check(node.consequent);
          check(node.alternate);
          break;
        case 'LogicalExpression':
          if (node.operator !== '&&') check(node.left);
          check(node.right);
          break;
        case 'BinaryExpression':
          if (node.operator === '+') {
            check(node.left);
            check(node.right);
          }
          break;
        case 'ArrayExpression':
          node.elements.forEach(check);
          break;
      }
    }

    return /** @type {import('eslint').Rule.RuleListener} */ ({
      /** @param {any} node */
      JSXElement: (node) => node.children.forEach(check),
      /** @param {any} node */
      JSXFragment: (node) => node.children.forEach(check),
      /** @param {any} node */
      JSXAttribute(node) {
        if (TEXT_PROPS.test(node.name.name)) check(node.value);
      },
      /** @param {any} node */
      Property(node) {
        if (TEXT_OPTIONS.test(node.key.name)) check(node.value);
      },
      /** @param {any} node */
      CallExpression(node) {
        if (node.callee.object?.name === 'Alert') node.arguments.forEach(check);
      },
    });
  },
};
