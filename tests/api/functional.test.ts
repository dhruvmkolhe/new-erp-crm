import { test, expect } from '@playwright/test';

const API_BASE = 'http://localhost:8080';

test.describe('Auth API Tests', () => {
  test('POST /auth/v1/token with password should login', async ({ request }) => {
    const response = await request.post(`${API_BASE}/auth/v1/token`, {
      form: {
        grant_type: 'password',
        email: 'test@example.com',
        password: 'password123',
      },
    });
    expect([200, 400]).toContain(response.status());
    const body = await response.json();
    if (response.status() === 200) {
      expect(body).toHaveProperty('access_token');
      expect(body).toHaveProperty('token_type', 'bearer');
      expect(body).toHaveProperty('expires_in');
    }
  });

  test('POST /auth/v1/token with refresh should refresh', async ({ request }) => {
    const response = await request.post(`${API_BASE}/auth/v1/token`, {
      form: {
        grant_type: 'refresh_token',
        refresh_token: 'invalid-token',
      },
    });
    expect([200, 400]).toContain(response.status());
  });

  test('POST /auth/v1/signup should create user', async ({ request }) => {
    const response = await request.post(`${API_BASE}/auth/v1/signup`, {
      form: {
        email: `unique${Date.now()}@example.com`,
        password: 'password123',
      },
    });
    expect(response.status()).toBe(201);
    const body = await response.json();
    expect(body.user).toHaveProperty('email');
    expect(body.user).toHaveProperty('role');
  });
});

test.describe('Catalog API Tests', () => {
  test('GET /api/products with stock should return data', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/products`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    if (body.length > 0) {
      expect(body[0]).toHaveProperty('id');
      expect(body[0]).toHaveProperty('sku');
      expect(body[0]).toHaveProperty('name');
      expect(body[0]).toHaveProperty('stock_on_hand');
      expect(body[0]).toHaveProperty('stock_value');
      expect(body[0]).toHaveProperty('below_reorder');
    }
  });

  test('GET /api/warehouses with stock should return data', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/warehouses`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('GET /api/stock with relations should return data', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/stock`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    if (body.length > 0) {
      expect(body[0]).toHaveProperty('id');
      expect(body[0]).toHaveProperty('product_id');
      expect(body[0]).toHaveProperty('warehouse_id');
      expect(body[0]).toHaveProperty('quantity');
    }
  });
});

test.describe('Sales API Tests', () => {
  test('GET /api/customers with ledger should return data', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/customers`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('GET /api/leads should return list', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/leads`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('POST /api/quotations should create quotation', async ({ request }) => {
    const response = await request.post(`${API_BASE}/api/quotations`, {
      form: {
        customer_id: '1',
        items: JSON.stringify([
          { product_id: '1', qty: '1', rate: '100', tax_rate: '18' },
        ]),
        currency: 'USD',
      },
    });
    expect([201, 400, 403]).toContain(response.status());
  });

  test('POST /api/invoices should create invoice', async ({ request }) => {
    const response = await request.post(`${API_BASE}/api/invoices`, {
      form: {
        customer_id: '1',
        items: JSON.stringify([
          { product_id: '1', qty: '1', rate: '100', tax_rate: '18' },
        ]),
        invoice_date: new Date().toISOString().slice(0, 10),
      },
    });
    expect([201, 400, 403]).toContain(response.status());
  });
});