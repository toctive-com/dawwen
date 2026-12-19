// SPDX-License-Identifier: AGPL-3.0-only
import { dirname, relative, resolve } from 'node:path';
import {
  checkExternal,
  checkInternal,
  isTestFile,
  loadUnits,
  placeOfFile,
  placeOfSpecifier,
} from '../boundaries/policy.js';

/**
 * ESLint plugin with one rule, `boundaries`, which applies the architecture policy to every static
 * import, re-export, dynamic import, `require()` and `import()` type.
 *
 * @param {{ rootDir: string }} options
 * @returns {import('eslint').ESLint.Plugin}
 */
export function boundariesPlugin({ rootDir }) {
  const units = loadUnits(rootDir);

  return {
    meta: { name: 'dawwen' },
    rules: {
      boundaries: {
        meta: {
          type: 'problem',
          schema: [],
          docs: { description: 'Enforce architecture rules 1-6' },
        },
        create(context) {
          const from = placeOfFile(units, rootDir, context.filename);
          if (!from) return {};
          const test = isTestFile(relative(rootDir, context.filename));

          /**
           * @param {import('estree').Node} node
           * @param {unknown} specifier
           * @param {boolean} typeOnly
           */
          function check(node, specifier, typeOnly) {
            if (typeof specifier !== 'string' || !from) return;
            const isRelative = specifier.startsWith('.');
            const to = isRelative
              ? placeOfFile(units, rootDir, resolve(dirname(context.filename), specifier, '_'))
              : placeOfSpecifier(units, specifier);
            const found = to
              ? checkInternal(from, to, { typeOnly, test })
              : isRelative
                ? undefined
                : checkExternal(from, specifier, { test });
            if (found) {
              context.report({ node, message: found.message });
            } else if (isRelative && to && to.unit !== from.unit) {
              context.report({
                node,
                message: `Import ${to.unit.name} by its package name, not by a relative path.`,
              });
            }
          }

          return /** @type {import('eslint').Rule.RuleListener} */ ({
            /** @param {any} node */
            ImportDeclaration(node) {
              check(
                node,
                node.source.value,
                isTypeOnly(node.importKind, node.specifiers, 'importKind'),
              );
            },
            /** @param {any} node */
            ExportNamedDeclaration(node) {
              if (node.source) {
                check(
                  node,
                  node.source.value,
                  isTypeOnly(node.exportKind, node.specifiers, 'exportKind'),
                );
              }
            },
            /** @param {any} node */
            ExportAllDeclaration(node) {
              check(node, node.source.value, node.exportKind === 'type');
            },
            /** @param {any} node */
            ImportExpression(node) {
              check(node, literalText(node.source), false);
            },
            /** @param {any} node */
            CallExpression(node) {
              if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
                check(node, literalText(node.arguments[0]), false);
              }
            },
            /** @param {any} node */
            TSImportType(node) {
              check(node, node.source?.value ?? node.argument?.literal?.value, true);
            },
            /** @param {any} node */
            TSExternalModuleReference(node) {
              check(node, node.expression.value, false);
            },
          });
        },
      },
    },
  };
}

/**
 * The text of a string literal or a template literal without expressions.
 *
 * @param {any} node
 */
function literalText(node) {
  return node?.type === 'TemplateLiteral' && node.expressions.length === 0
    ? node.quasis[0].value.cooked
    : node?.value;
}

/**
 * @param {string | undefined} kind
 * @param {Record<string, unknown>[]} specifiers
 * @param {string} key
 */
function isTypeOnly(kind, specifiers, key) {
  return kind === 'type' || (specifiers.length > 0 && specifiers.every((s) => s[key] === 'type'));
}
