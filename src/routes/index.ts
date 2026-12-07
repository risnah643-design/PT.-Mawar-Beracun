import express, { NextFunction, Request, RequestHandler, Response } from 'express';
import { randomUUID } from 'crypto';
import * as retailService from '../services/retailService';
import * as commodityService from '../services/commodityService';
import * as saleService from '../services/saleService';
import * as restockService from '../services/restockService';
import * as dashboardService from '../services/dashboardService';
import { listStocks, upsertStock, httpError } from '../services/stockService';
import type { DemoUser, UserRole } from '../types/auth';

const router = express.Router();
const sessions = new Map<string, DemoUser>();

const asyncHandler = (
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const session = match && sessions.get(match[1]);
  if (!session) {
    res.status(401).json({ message: 'Sesi login tidak valid. Silakan login kembali.' });
    return;
  }
  req.authToken = match[1];
  req.user = session;
  next();
}

function requireRoles(...roles: UserRole[]): RequestHandler {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ message: 'Anda tidak memiliki akses ke fitur ini.' });
      return;
    }
    next();
  };
}

function assertRetailAccess(user: DemoUser, retailId: unknown): void {
  if (user.role !== 'OWNER' && retailId !== user.retail_id) {
    throw httpError(403, 'Anda hanya dapat mengakses data cabang sendiri');
  }
}

function scopedRetailId(user: DemoUser, requestedRetailId: string | undefined): string | undefined {
  if (user.role === 'OWNER') return requestedRetailId || undefined;
  if (requestedRetailId) assertRetailAccess(user, requestedRetailId);
  return user.retail_id || undefined;
}

async function getAuthorizedSale(user: DemoUser, id: string) {
  const sale = await saleService.getSaleById(id);
  if (sale) assertRetailAccess(user, sale.retail_id);
  return sale;
}

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// Demo authentication. A full deployment should use the API gateway's identity provider.
router.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const users: Record<string, DemoUser> = {
    kasir: { username: 'kasir', role: 'CASHIER', retail_id: 'retail-01', name: 'Kasir 1' },
    manajer: { username: 'manajer', role: 'RETAIL_MANAGER', retail_id: 'retail-01', name: 'Manajer Retail' },
    owner: { username: 'owner', role: 'OWNER', retail_id: null, name: 'Owner' }
  };
  const user = users[String(username || '').toLowerCase()];
  if (!user || String(password) !== '123') {
    return res.status(401).json({ message: 'Username atau password salah' });
  }
  const token = randomUUID();
  sessions.set(token, user);
  res.json({ message: 'Login berhasil', user, token });
});

router.get('/auth/me', (req, res) => {
  res.json({ message: 'Gunakan token/session dari Gateway pada integrasi penuh', demo_users: ['kasir/123', 'manajer/123', 'owner/123'] });
});
router.post('/auth/logout', authenticate, (req, res) => {
  sessions.delete(req.authToken);
  res.json({ message: 'Logout berhasil' });
});

router.use(authenticate);

// Retails
router.get('/retails', asyncHandler(async (req, res) => {
  let data = await retailService.listRetails();
  if (req.user.role !== 'OWNER') data = data.filter(retail => retail.id === req.user.retail_id);
  res.json({ data });
}));
router.get('/retails/:id', asyncHandler(async (req, res) => {
  assertRetailAccess(req.user, req.params.id);
  const data = await retailService.getRetail(req.params.id);
  if (!data) return res.status(404).json({ message: 'Retail tidak ditemukan' });
  res.json({ data });
}));
router.post('/retails', requireRoles('OWNER'), asyncHandler(async (req, res) => {
  const data = await retailService.createRetail(req.body || {});
  res.status(201).json({ message: 'Retail berhasil dibuat', data });
}));
router.put('/retails/:id', requireRoles('OWNER'), asyncHandler(async (req, res) => {
  const data = await retailService.updateRetail(req.params.id, req.body || {});
  if (!data) return res.status(404).json({ message: 'Retail tidak ditemukan' });
  res.json({ message: 'Retail berhasil diperbarui', data });
}));
router.delete('/retails/:id', requireRoles('OWNER'), asyncHandler(async (req, res) => {
  const ok = await retailService.deleteRetail(req.params.id);
  if (!ok) return res.status(404).json({ message: 'Retail tidak ditemukan' });
  res.json({ message: 'Retail dinonaktifkan' });
}));

// Commodities (master barang lokal retail service untuk demo/POS)
router.get('/commodities', asyncHandler(async (req, res) => {
  res.json({ data: await commodityService.listCommodities() });
}));
router.post('/commodities', requireRoles('OWNER'), asyncHandler(async (req, res) => {
  const data = await commodityService.createCommodity(req.body || {});
  res.status(201).json({ message: 'Produk berhasil ditambahkan', data });
}));
router.put('/commodities/:id', requireRoles('OWNER'), asyncHandler(async (req, res) => {
  const data = await commodityService.updateCommodity(req.params.id, req.body || {});
  if (!data) return res.status(404).json({ message: 'Produk tidak ditemukan' });
  res.json({ message: 'Produk berhasil diperbarui', data });
}));

// Stocks
router.get('/stocks', asyncHandler(async (req, res) => {
  const retailId = scopedRetailId(req.user, queryString(req.query.retail_id || req.query.retailId));
  const data = await listStocks({ retailId });
  res.json({ data });
}));
router.post('/stocks', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  const retailId = body.retail_id || body.retailId;
  assertRetailAccess(req.user, retailId);
  const data = await upsertStock({
    retailId,
    commodityId: body.commodity_id || body.commodityId,
    quantity: body.quantity,
    minStock: body.min_stock ?? body.minStock
  });
  res.status(201).json({ message: 'Stok berhasil disimpan', data });
}));

// Sales / POS
router.post('/sales', asyncHandler(async (req, res) => {
  const body = req.body || {};
  assertRetailAccess(req.user, body.retail_id || body.retailId);
  const result = await saleService.createSale(body);
  res.status(201).json({ message: 'Transaksi berhasil diproses', data: result.sale, warnings: result.warnings });
}));
router.get('/sales', asyncHandler(async (req, res) => {
  const retailId = scopedRetailId(req.user, queryString(req.query.retail_id || req.query.retailId));
  const data = await saleService.listSales({
    retailId,
    status: queryString(req.query.status),
    from: queryString(req.query.from),
    to: queryString(req.query.to),
    limit: queryString(req.query.limit)
  });
  res.json({ data });
}));
router.get('/sales/:id', asyncHandler(async (req, res) => {
  const data = await getAuthorizedSale(req.user, req.params.id);
  if (!data) return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
  res.json({ data });
}));
router.post('/sales/:id/pay', asyncHandler(async (req, res) => {
  const sale = await getAuthorizedSale(req.user, req.params.id);
  if (!sale) return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
  const data = await saleService.markSalePaid(req.params.id);
  res.json({ message: 'Pembayaran berhasil, transaksi selesai', data });
}));
router.post('/sales/:id/cancel', asyncHandler(async (req, res) => {
  const sale = await getAuthorizedSale(req.user, req.params.id);
  if (!sale) return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
  const data = await saleService.cancelSale(req.params.id);
  res.json({ message: 'Transaksi dibatalkan', data });
}));
// Backward-compatible endpoint for old kasir UI
router.post('/kasir-jual', asyncHandler(async (req, res) => {
  const body = req.body || {};
  assertRetailAccess(req.user, body.retail_id || body.retailId);
  const result = await saleService.createSale({ ...body, status: 'COMPLETED' });
  res.status(200).json({ message: 'Transaksi berhasil!', sale_id: result.sale.id, total: result.sale.total, warnings: result.warnings });
}));

// Restock requests
router.post('/restock-requests', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const body = req.body || {};
  assertRetailAccess(req.user, body.retail_id || body.retailId);
  const data = await restockService.createRestockRequest(body);
  res.status(201).json({ message: 'Permintaan restock berhasil dibuat', data });
}));
router.get('/restock-requests', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const retailId = scopedRetailId(req.user, queryString(req.query.retail_id || req.query.retailId));
  const data = await restockService.listRestockRequests({
    retailId,
    status: queryString(req.query.status)
  });
  res.json({ data });
}));
router.get('/restock-requests/:id', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const data = await restockService.getRestockRequest(req.params.id);
  if (!data) return res.status(404).json({ message: 'Permintaan restock tidak ditemukan' });
  assertRetailAccess(req.user, data.retail_id);
  res.json({ data });
}));
router.post('/restock-requests/:id/status', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const existing = await restockService.getRestockRequest(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Permintaan restock tidak ditemukan' });
  assertRetailAccess(req.user, existing.retail_id);
  const data = await restockService.updateRestockStatus(req.params.id, req.body || {});
  res.json({ message: 'Status permintaan restock diperbarui', data });
}));
router.post('/restock-requests/:id/confirm', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const existing = await restockService.getRestockRequest(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Permintaan restock tidak ditemukan' });
  assertRetailAccess(req.user, existing.retail_id);
  const data = await restockService.updateRestockStatus(req.params.id, { status: 'RECEIVED', note: req.body?.note });
  res.json({ message: 'Penerimaan barang restock dikonfirmasi, stok bertambah', data });
}));

// Dashboard
router.get('/dashboard/overview', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const retailId = scopedRetailId(req.user, queryString(req.query.retail_id || req.query.retailId));
  const data = await dashboardService.getOverview({
    retailId,
    from: queryString(req.query.from),
    to: queryString(req.query.to)
  });
  res.json({ data });
}));
router.get('/dashboard/retails/compare', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  let data = await dashboardService.getProfitByRetail({
    from: queryString(req.query.from),
    to: queryString(req.query.to)
  });
  if (req.user.role !== 'OWNER') {
    data = data.filter(retail => retail.retail_id === req.user.retail_id);
  }
  res.json({ data });
}));
router.get('/dashboard/items/analysis', requireRoles('OWNER', 'RETAIL_MANAGER'), asyncHandler(async (req, res) => {
  const retailId = scopedRetailId(req.user, queryString(req.query.retail_id || req.query.retailId));
  const data = await dashboardService.getItemAnalysis({
    retailId,
    from: queryString(req.query.from),
    to: queryString(req.query.to),
    limit: queryString(req.query.limit)
  });
  res.json({ data });
}));

export default router;
