import test from 'node:test';
import assert from 'node:assert/strict';
import { findMaterials, materialCatalog, materialsByCategory, normalizeMaterialQuery } from '../public/src/material-catalog.js';

test('catalog contains multiple manufacturer-identified choices for both finish types', () => {
  assert.equal(materialsByCategory('壁紙').length, 5);
  assert.equal(materialsByCategory('床材').length, 3);
  assert.equal(materialCatalog.length, 8);
});

test('every catalog record has a unique SKU and official product detail link', () => {
  assert.equal(new Set(materialCatalog.map(item => item.sku)).size, materialCatalog.length);
  for (const item of materialCatalog) {
    assert.match(item.url, /^https:\/\/www\.sangetsu\.co\.jp\/product\/detail\//);
    assert.ok(item.name.length > 0);
    assert.ok(item.preview?.pattern);
  }
});

test('SKU search ignores hyphens, spaces and full-width characters', () => {
  assert.equal(normalizeMaterialQuery(' ＨＭ－１７０４４ '), 'hm17044');
  assert.equal(findMaterials('hm17044').map(item => item.sku).join(), 'HM-17044');
  assert.equal(findMaterials('SP250').length, 5);
});

test('category searches return only registered entries and empty queries do not match all', () => {
  assert.equal(findMaterials('床材').length, 3);
  assert.deepEqual(findMaterials('   '), []);
  assert.deepEqual(findMaterials('not-a-product'), []);
});
