import { test, expect } from '@playwright/test';

const API_BASE = 'http://localhost:8080';

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

test.describe('API Latency Tests', () => {
  test('health check should respond under 50ms', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/healthz`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(50);
  });

  test('products list should cache and respond under 2s', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/api/products`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(2000);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBeGreaterThan(0);
  });

  test('warehouses list should cache and respond under 2s', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/api/warehouses`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(2000);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('stock list should cache and respond under 3s', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/api/stock`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(3000);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('valuation should cache and respond under 5s', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/api/valuation`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(5000);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body.length).toBeGreaterThan(0);
  });

  test('stock moves should cache and respond under 3s', async ({ request }) => {
    const start = Date.now();
    const response = await request.get(`${API_BASE}/api/moves`);
    const elapsed = Date.now() - start;
    expect(response.status()).toBe(200);
    expect(elapsed).toBeLessThan(3000);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });
});

test.describe('API Functional Tests', () => {
  test('GET /api/invoices should return list', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/invoices`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('GET /api/customers should return list', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/customers`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('GET /api/quotations should return list', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/quotations`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });

  test('GET /api/sales_orders should return list', async ({ request }) => {
    const response = await request.get(`${API_BASE}/api/sales_orders`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });
});