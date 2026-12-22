'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pgInsertNeedsId } = require('../db');

test('PostgreSQL returns the generated id for MASTER DATA version inserts', () => {
  assert.equal(
    pgInsertNeedsId('INSERT INTO hr_master_versions (file_name) VALUES (?)'),
    true,
  );
  assert.equal(
    pgInsertNeedsId('INSERT INTO hr_master_versions (file_name) VALUES (?) RETURNING id'),
    false,
  );
});
