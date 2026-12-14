import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropModelList } from './model-list.mjs';

test('drops the model list under the model setting and keeps the setting after it', () => {
  const input = [
    '  `logLevel`: log level',
    '  `model`: AI model to use',
    '    - "claude-sonnet-5.5"',
    '    - "gpt-5"',
    '  `theme`: dark or light',
    '    - "manual"',
  ];
  assert.deepEqual(dropModelList(input), [
    '  `logLevel`: log level',
    '  `model`: AI model to use',
    '  `theme`: dark or light',
    '    - "manual"',
  ]);
});
