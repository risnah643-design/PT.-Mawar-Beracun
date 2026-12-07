import { randomUUID } from 'crypto';
import type { RowDataPacket } from 'mysql2';
import pool from '../config/db';
import { httpError } from './stockService';

interface CommodityInput {
  sku?: unknown;
  name?: unknown;
  unit?: unknown;
  selling_price?: unknown;
  cost_price?: unknown;
}

const MAX_PRICE = 999999999999.99;

function normalizeCommodity(payload: CommodityInput = {}) {
  const sku = String(payload.sku || '').trim();
  const name = String(payload.name || '').trim();
  const unit = String(payload.unit || '').trim();

  if (!sku || !name || !unit) {
    throw httpError(400, 'SKU, nama produk, dan satuan wajib diisi');
  }
  if (sku.length > 50 || name.length > 150 || unit.length > 30) {
    throw httpError(400, 'SKU, nama produk, atau satuan melebihi batas panjang');
  }

  const sellingPrice = parsePrice(payload.selling_price, 'Harga jual');
  const costPrice = parsePrice(payload.cost_price, 'Harga modal');
  return { sku, name, unit, sellingPrice, costPrice };
}

function parsePrice(value: unknown, label: string) {
  if (value == null || String(value).trim() === '') {
    throw httpError(400, `${label} wajib diisi`);
  }

  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE ||
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-8) {
    throw httpError(400, `${label} harus angka >= 0 dengan maksimal 2 angka desimal`);
  }
  return price;
}

async function listCommodities() {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, sku, name, unit, selling_price, cost_price, is_active FROM commodities ORDER BY name'
  );
  return rows;
}

async function getCommodity(id: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, sku, name, unit, selling_price, cost_price, is_active FROM commodities WHERE id = ?',
    [id]
  );
  return rows[0] || null;
}

async function ensureSkuAvailable(sku: string, id?: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM commodities WHERE sku = ? AND id <> ?',
    [sku, id || '']
  );
  if (rows.length) throw httpError(409, 'SKU sudah digunakan produk lain');
}

function rethrowDuplicateSku(err: unknown): never {
  if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'ER_DUP_ENTRY') {
    throw httpError(409, 'SKU sudah digunakan produk lain');
  }
  throw err;
}

async function createCommodity(payload: CommodityInput) {
  const commodity = normalizeCommodity(payload);
  await ensureSkuAvailable(commodity.sku);
  const id = randomUUID();

  try {
    await pool.query(
      `INSERT INTO commodities (id, sku, name, unit, selling_price, cost_price, is_active)
       VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
      [id, commodity.sku, commodity.name, commodity.unit, commodity.sellingPrice, commodity.costPrice]
    );
  } catch (err) {
    rethrowDuplicateSku(err);
  }
  return getCommodity(id);
}

async function updateCommodity(id: string, payload: CommodityInput) {
  const existing = await getCommodity(id);
  if (!existing) return null;

  const commodity = normalizeCommodity(payload);
  await ensureSkuAvailable(commodity.sku, id);

  try {
    await pool.query(
      `UPDATE commodities
       SET sku = ?, name = ?, unit = ?, selling_price = ?, cost_price = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [commodity.sku, commodity.name, commodity.unit, commodity.sellingPrice, commodity.costPrice, id]
    );
  } catch (err) {
    rethrowDuplicateSku(err);
  }
  return getCommodity(id);
}

export { listCommodities, createCommodity, updateCommodity };
