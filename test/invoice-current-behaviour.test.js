const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

function items() {
  return [
    {
      id: 1,
      name: 'Indrayani Basmati Rice 5kg',
      sku: 'GRN-001',
      hsn: '1006',
      price: 640,
      qty: 1
    },
    {
      id: 4,
      name: 'Cold-Pressed Sunflower Oil 1L',
      sku: 'OIL-001',
      hsn: '1512',
      price: 190,
      qty: 1
    }
  ];
}

function orderWithLedgerTotals(coupon) {
  const orderItems = items();
  const ledgerTotals = pricing.computeTotals(orderItems, coupon);

  return {
    id: 9001,
    date: '01/01/2026',
    customer: 'In-memory customer',
    paymentMode: 'cash',
    status: 'completed',
    items: orderItems,
    coupon: coupon || '',
    subtotal: ledgerTotals.subtotal,
    discount: ledgerTotals.discount,
    tax: ledgerTotals.tax,
    total: ledgerTotals.total
  };
}

test('CURRENT BEHAVIOUR: the ledger applies HSN GST and discounts before tax', () => {
  const totals = pricing.computeTotals(items(), 'SAVE10');

  assert.deepEqual(
    {
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      cgst: totals.cgst,
      sgst: totals.sgst,
      total: totals.total,
      lineRates: totals.lines.map((line) => line.gstPercent)
    },
    {
      subtotal: 830,
      discount: 83,
      tax: 37.35,
      cgst: 18.68,
      sgst: 18.67,
      total: 784.35,
      lineRates: [5, 5]
    }
  );
});

test('CORRECT BEHAVIOUR: invoice calculation uses HSN GST for HSN-only lines', () => {
  const result = invoice.computeInvoiceFigures(orderWithLedgerTotals(''));

  assert.deepEqual(
    {
      subtotal: result.subtotal,
      tax: result.tax,
      cgst: result.cgst,
      sgst: result.sgst,
      total: result.total,
      rowRates: result.rows.map((row) => row.gstPercent)
    },
    {
      subtotal: 830,
      tax: 41.5,
      cgst: 20.75,
      sgst: 20.75,
      total: 871.5,
      rowRates: [5, 5]
    }
  );
});

test('CORRECT BEHAVIOUR: invoice total matches the ledger total for the same HSN-only order', () => {
  const order = orderWithLedgerTotals('');
  const invoiceTotals = invoice.computeInvoiceFigures(order);

  assert.equal(invoiceTotals.total, order.total);
  assert.equal(invoiceTotals.tax, order.tax);
});

test('CORRECT BEHAVIOUR: invoice percentage coupon matches the ledger coupon calculation', () => {
  const order = orderWithLedgerTotals('SAVE10');
  const result = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    {
      subtotal: result.subtotal,
      discount: result.discount,
      tax: result.tax,
      total: result.total
    },
    {
      subtotal: 830,
      discount: 83,
      tax: 37.35,
      total: 784.35
    }
  );
  assert.equal(order.total, 784.35);
});

test('CORRECT BEHAVIOUR: GST reconciliation matches the in-memory order', () => {
  const order = orderWithLedgerTotals('SAVE10');
  const result = reports.getGstReconciliation({ orders: [order] });

  assert.equal(result.totalChecked, 1);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.totalDelta, 0);
  assert.deepEqual(result.rows[0], {
    orderId: 9001,
    date: '01/01/2026',
    customer: 'In-memory customer',
    coupon: 'SAVE10',
    ledgerSubtotal: 830,
    ledgerDiscount: 83,
    ledgerTax: 37.35,
    ledgerTotal: 784.35,
    invoiceDiscount: 83,
    invoiceTax: 37.35,
    invoiceTotal: 784.35,
    delta: 0,
    matched: true
  });
});

test('CORRECT BEHAVIOUR: rendered invoice omits the reconciliation warning when totals match', () => {
  const html = invoice.render(orderWithLedgerTotals('SAVE10'));

  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('CORRECT BEHAVIOUR: invoice figures match the customer-billed ledger figures', () => {
  const order = orderWithLedgerTotals('SAVE10');
  const ledgerTotals = pricing.computeTotals(order.items, order.coupon);
  const invoiceTotals = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    {
      subtotal: invoiceTotals.subtotal,
      discount: invoiceTotals.discount,
      tax: invoiceTotals.tax,
      cgst: invoiceTotals.cgst,
      sgst: invoiceTotals.sgst,
      total: invoiceTotals.total,
      rowRates: invoiceTotals.rows.map((row) => row.gstPercent),
      rowTaxes: invoiceTotals.rows.map((row) => row.lineTax)
    },
    {
      subtotal: ledgerTotals.subtotal,
      discount: ledgerTotals.discount,
      tax: ledgerTotals.tax,
      cgst: ledgerTotals.cgst,
      sgst: ledgerTotals.sgst,
      total: ledgerTotals.total,
      rowRates: ledgerTotals.lines.map((line) => line.gstPercent),
      rowTaxes: ledgerTotals.lines.map((line) => line.tax)
    }
  );
});
