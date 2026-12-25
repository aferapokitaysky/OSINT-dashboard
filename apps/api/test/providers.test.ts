import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseSherlockResults } from '../src/modules/providers/integrations/sherlock.provider';
import { parseHoleheResults } from '../src/modules/providers/integrations/holehe.provider';

test('Sherlock возвращает только найденные профили', () => {
  assert.deepEqual(parseSherlockResults('[+] GitHub: https://github.com/example\n[-] Site: Not Found'), [
    { site: 'GitHub', url: 'https://github.com/example' },
  ]);
});

test('Holehe исключает повторы и отрицательные результаты', () => {
  assert.deepEqual(parseHoleheResults('[+] example.com\n[-] other.com\n[+] example.com'), ['example.com']);
});
