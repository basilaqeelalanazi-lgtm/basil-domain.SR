'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pgInsertNeedsId } = require('../db');

test('PostgreSQL returns the generated id for table inserts', () => {
  assert.equal(
    pgInsertNeedsId('INSERT INTO work_orders (title) VALUES (?)'),
    true,
  );
  assert.equal(
    pgInsertNeedsId('INSERT INTO work_orders (title) VALUES (?) RETURNING id'),
    false,
  );
});
