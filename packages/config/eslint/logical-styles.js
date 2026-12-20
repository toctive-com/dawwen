// SPDX-License-Identifier: AGPL-3.0-only
/** @type {Record<string, string>} */
const LOGICAL = { Left: 'Start', Right: 'End' };
const PHYSICAL =
  /^(?:(?:margin|padding)(Left|Right)|border(?:Top|Bottom)?(Left|Right)(?:Width|Color|Style|Radius)?)$/;

/** @param {string} name */
function logicalName(name) {
  if (name === 'left') return 'start';
  if (name === 'right') return 'end';
  return PHYSICAL.test(name)
    ? name.replace(/Left|Right/, (side) => LOGICAL[side] ?? side)
    : undefined;
}

/**
 * "left" and "right" are also parts of rectangles, scroll positions and `hitSlop`.
 *
 * @param {any} object
 */
function isStyle(object) {
  if (object.properties.some((/** @type {any} */ { key }) => key?.name === 'position')) return true;
  for (let node = object.parent; node; node = node.parent) {
    if (node.type === 'JSXAttribute') return /style$/i.test(node.name.name);
    if (node.type === 'CallExpression') return node.callee.object?.name === 'StyleSheet';
  }
  return false;
}

/**
 * Styles must turn around in Arabic, so they say start and end instead of left and right.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
export const logicalStyles = {
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Styles that work from right to left' },
    messages: {
      name: 'Use "{{logical}}": "{{physical}}" stays on the same side in Arabic. If it must, disable this rule with a reason.',
      align:
        'Use sideOf() for the interface or contentStyle() for a text of the user: this stays on the same side in Arabic.',
    },
  },
  create(context) {
    return /** @type {import('eslint').Rule.RuleListener} */ ({
      /** @param {any} node */
      'ObjectExpression > Property'(node) {
        const physical = node.computed ? undefined : (node.key.name ?? node.key.value);
        if (typeof physical !== 'string') return;
        const logical = logicalName(physical);
        const isShort = physical === 'left' || physical === 'right';
        if (logical && (!isShort || isStyle(node.parent)))
          context.report({ node: node.key, messageId: 'name', data: { logical, physical } });
        if (physical === 'textAlign') checkAlign(node.value);
      },
    });

    /** @param {any} value */
    function checkAlign(value) {
      if (value.type === 'ConditionalExpression') {
        checkAlign(value.consequent);
        checkAlign(value.alternate);
      } else if (value.type === 'LogicalExpression') checkAlign(value.right);
      else if (/^TS(As|Satisfies|NonNull)Expression$/.test(value.type))
        checkAlign(value.expression);
      else if (value.value === 'left' || value.value === 'right') {
        context.report({ node: value, messageId: 'align' });
      }
    }
  },
};
