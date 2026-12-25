import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, parseLimit, sliceCursorPage } from '../src/common/pagination';

test('размер страницы ограничен и некорректные значения безопасны', () => {
  for (const value of [undefined, '', '-1', '0', 'NaN', 'Infinity']) {
    assert.equal(parseLimit(value), DEFAULT_PAGE_SIZE);
  }
  assert.equal(parseLimit('3.8'), 3);
  assert.equal(parseLimit('999'), MAX_PAGE_SIZE);
});

test('курсор указывает на последнюю возвращённую запись только при наличии следующей', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(sliceCursorPage(rows, 2), { items: rows.slice(0, 2), nextCursor: 'b' });
  assert.deepEqual(sliceCursorPage(rows, 3), { items: rows, nextCursor: null });
  assert.deepEqual(sliceCursorPage([], 2), { items: [], nextCursor: null });
});
