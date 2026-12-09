'use strict';

const { db } = require('../db');
const constants = require('./constants');
const { cache } = require('./cache');

let cached = null;
const CODE_RE = /^[A-Za-z0-9_-]{2,20}$/;

const ORDER_SQL = `ORDER BY CASE id WHEN 'Eye' THEN 0 WHEN 'Dhahran' THEN 1 ELSE 2 END, id`;

function toPublic(row) {
  return { id: row.id, nameAr: row.name_ar, nameEn: row.name_en };
}

async function fetchAll() {
  return (await db.prepare(`SELECT id, name_ar, name_en FROM sites ${ORDER_SQL}`).all()).map(toPublic);
}

async function load() {
  let rows = await fetchAll();
  if (!rows.length) {
    for (const s of constants.SITES) {
      try {
        await db.prepare('INSERT INTO sites (id, name_ar, name_en) VALUES (?, ?, ?)').run(s.id, s.nameAr, s.nameEn);
      } catch (_) { /* seeded concurrently */ }
    }
    rows = await fetchAll();
  }
  cached = rows;
  return cached;
}

async function all() {
  return cached || load();
}

async function ids() {
  return (await all()).map((s) => s.id);
}

async function has(id) {
  return (await all()).some((s) => s.id === id);
}

function invalidate() {
  cached = null;
  cache.invalidate('meta:v1');
  cache.invalidate('lookups:');
}

async function create({ code, nameAr, nameEn }) {
  const id = String(code || '').trim();
  if (!CODE_RE.test(id)) throw new Error('CODE_INVALID');
  const name = String(nameAr || '').trim();
  if (!name) throw new Error('NAME_REQUIRED');
  const exists = await db.prepare('SELECT id FROM sites WHERE id = ? COLLATE NOCASE').get(id);
  if (exists) throw new Error('CODE_TAKEN');
  await db.prepare('INSERT INTO sites (id, name_ar, name_en) VALUES (?, ?, ?)')
    .run(id, name, String(nameEn || '').trim() || name);
  invalidate();
  return all();
}

async function update(id, { nameAr, nameEn }) {
  const row = await db.prepare('SELECT id FROM sites WHERE id = ?').get(id);
  if (!row) throw new Error('NOT_FOUND');
  const name = String(nameAr || '').trim();
  if (!name) throw new Error('NAME_REQUIRED');
  await db.prepare('UPDATE sites SET name_ar = ?, name_en = ? WHERE id = ?')
    .run(name, String(nameEn || '').trim() || name, id);
  invalidate();
  return all();
}

module.exports = { all, ids, has, create, update, invalidate };
