// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { checkWorkflow, workflowFiles } from './check-workflows.ts';

/** A workflow with one job whose only step is `step`, YAML indented for a step. */
const workflow = (step: string, jobEnv = '') => `
name: x
on: push
jobs:
  deploy:
    runs-on: ubuntu-latest
${jobEnv}
    steps:
${step}
`;

const messages = (text: string) => checkWorkflow(text, 'x.yml').map(({ message }) => message);

describe('[F0.6-AC7] no workflow writes a secret to the log', () => {
  test('a secret inside `run:`', () => {
    expect(messages(workflow('      - run: echo ${{ secrets.COOLIFY_TOKEN }}'))).toEqual([
      'uses a secret inside `run:`; pass it through `env:` and refer to the variable',
    ]);
    expect(
      messages(
        workflow(
          `      - run: |\n          curl -H "Authorization: Bearer \${{ secrets['TOKEN'] }}" x`,
        ),
      ),
    ).toHaveLength(1);
    expect(
      messages(workflow('      - run: gh api x --header "token ${{ github.token }}"')),
    ).toHaveLength(1);
  });

  test('every secret at once', () => {
    const text = workflow(`      - env:\n          ALL: \${{ toJSON(secrets) }}\n        run: ./x`);
    expect(messages(text)).toContain('passes every secret at once with toJSON(secrets)');
  });

  test('tracing while a secret is in a variable, of the step or of the job', () => {
    const step = (run: string) =>
      workflow(
        `      - env:\n          TOKEN: \${{ secrets.TOKEN }}\n        run: |\n          ${run}\n          curl -H "$TOKEN" x`,
      );
    for (const run of ['set -x', 'set -euxo pipefail', 'set -o xtrace', 'bash -x deploy.sh']) {
      expect(messages(step(run)), run).toEqual(['traces its commands while it holds TOKEN']);
    }
    const jobEnv = '    env:\n      TOKEN: ${{ secrets.TOKEN }}';
    expect(messages(workflow('      - run: set -x; ./deploy.sh', jobEnv))).toHaveLength(1);
    const shell = `      - env:\n          T: \${{ secrets.T }}\n        shell: bash -x {0}\n        run: ./deploy.sh`;
    expect(messages(workflow(shell))).toEqual(['traces its commands while it holds T']);
  });

  test('printing a variable that holds a secret, or all of them', () => {
    const step = (run: string) =>
      workflow(
        `      - env:\n          TOKEN: \${{ secrets.TOKEN }}\n        run: ${JSON.stringify(run)}`,
      );
    for (const run of [
      'echo "$TOKEN"',
      'echo "token: ${TOKEN}"',
      'printf %s "$TOKEN" | base64',
      'echo "token=$TOKEN" >> "$GITHUB_OUTPUT"',
      'cat <<< "$TOKEN"',
    ]) {
      expect(messages(step(run)), run).toEqual(['prints TOKEN, which holds a secret']);
    }
    for (const run of ['printenv', 'env | sort', 'export -p']) {
      expect(messages(step(run)), run).toEqual(['prints every variable while it holds TOKEN']);
    }
  });

  describe('a composite action, whose inputs may be secrets of the caller', () => {
    const action = (steps: string) => `
inputs:
  token:
    required: true
runs:
  using: composite
  steps:
${steps}
`;

    test('an input or a secret inside `run:`', () => {
      const message =
        'uses an input or a secret inside `run:`; pass it through `env:` and refer to the variable';
      expect(messages(action('    - run: echo "${{ inputs.token }}"\n      shell: bash'))).toEqual([
        message,
      ]);
      expect(
        messages(action('    - run: curl -H "${{ inputs[\'token\'] }}" x\n      shell: bash')),
      ).toEqual([message]);
      expect(messages(action('    - run: echo ${{ secrets.X }}\n      shell: bash'))).toEqual([
        message,
      ]);
    });

    test('printing or tracing a variable set from an input', () => {
      const step = (run: string) =>
        action(
          `    - env:\n        T: \${{ inputs.token }}\n      shell: bash\n      run: ${JSON.stringify(run)}`,
        );
      expect(messages(step('echo $T'))).toEqual(['prints T, which holds a secret']);
      expect(messages(step('set -x; curl -H "$T" x'))).toEqual([
        'traces its commands while it holds T',
      ]);
      expect(messages(step('printenv'))).toEqual(['prints every variable while it holds T']);
    });

    test('accepts an input passed through env and used without printing it', () => {
      const steps = `    - env:
        T: \${{ inputs.token }}
      shell: bash
      run: |
        set -euo pipefail
        echo "::add-mask::$T"
        curl --fail -H "Authorization: Bearer $T" https://example.com
    - uses: actions/setup-node@0000000000000000000000000000000000000000
      with:
        token: \${{ inputs.token }}`;
      expect(messages(action(steps))).toEqual([]);
    });
  });

  test('accepts a secret passed through env and used without printing it', () => {
    const text = workflow(
      `      - env:
          TOKEN: \${{ secrets.TOKEN }}
          GH_TOKEN: \${{ github.token }}
        run: |
          set -euo pipefail
          echo "::add-mask::$TOKEN"
          echo "Deploying"
          curl --fail -H "Authorization: Bearer $TOKEN" https://example.com
          env FOO=1 ./x
      - uses: actions/checkout@0000000000000000000000000000000000000000
        with:
          token: \${{ secrets.TOKEN }}
      - run: set -x; echo "$HOME"`,
    );
    expect(messages(text)).toEqual([]);
  });

  test('the workflows of the repository pass', () => {
    const root = resolve(import.meta.dirname, '../..');
    const files = workflowFiles(root);
    expect(files.length).toBeGreaterThan(3);
    for (const path of files) {
      expect(checkWorkflow(readFileSync(path, 'utf8'), relative(root, path))).toEqual([]);
    }
  });
});
