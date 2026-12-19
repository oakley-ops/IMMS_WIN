const { renderEmail, renderSms } = require('../../../src/services/notifications/templates');
const { EVENTS } = require('../../../src/services/notifications/config');

test('inventory.out email has subject + html with part name', () => {
  const { subject, html } = renderEmail(EVENTS.INVENTORY_OUT, { name: 'Pressure Spring', quantity: 0, minimum_quantity: 10 });
  expect(subject).toMatch(/Out of Stock/i);
  expect(html).toContain('Pressure Spring');
});

test('inventory.low email body says the part is low, with on-hand, minimum and part number', () => {
  const { subject, html } = renderEmail(EVENTS.INVENTORY_LOW, {
    name: 'Embedding Belt', quantity: 1, minimum_quantity: 3, manufacturer_part_number: 'EB-200',
  });
  expect(subject).toBe('Low Stock Alert: Embedding Belt');
  expect(html).toContain('<strong>Embedding Belt</strong> is low on stock');
  expect(html).toMatch(/On hand:<\/strong> 1/);
  expect(html).toMatch(/Minimum:<\/strong> 3/);
  expect(html).toContain('EB-200');
  expect(html).toMatch(/reorder/i);
});

test('low/out alert shows the part photo inline when one is attached', () => {
  const image = { filename: 'part-7.png', path: '/x/part-7.png', cid: 'part-image' };
  for (const ev of [EVENTS.INVENTORY_LOW, EVENTS.INVENTORY_OUT]) {
    const { html, attachments } = renderEmail(ev, { name: 'Belt', quantity: 0, minimum_quantity: 3, image });
    expect(html).toContain('<img src="cid:part-image"');
    expect(attachments).toEqual([image]);
  }
});

test('low alert without a photo has no img and no attachments', () => {
  const { html, attachments } = renderEmail(EVENTS.INVENTORY_LOW, { name: 'Belt', quantity: 1, minimum_quantity: 3 });
  expect(html).not.toContain('<img');
  expect(attachments).toBeUndefined();
});

test('alert emails escape HTML in part names', () => {
  const { html } = renderEmail(EVENTS.INVENTORY_LOW, { name: 'Belt <5mm> & Co', quantity: 1, minimum_quantity: 3 });
  expect(html).toContain('Belt &lt;5mm&gt; &amp; Co');
  expect(html).not.toContain('<5mm>');
});

// Same colors as the app's Low Stock / Out of Stock chips (frontend/src/theme).
const WARNING = '#E65100';
const RED = '#C62828';

test('low-stock alert heading and status sentence use the warning color', () => {
  const { html } = renderEmail(EVENTS.INVENTORY_LOW, { name: 'Embedding Belt', quantity: 1, minimum_quantity: 3 });
  expect(html).toMatch(new RegExp(`<h2 style="[^"]*color:${WARNING}[^"]*">Low Stock Alert</h2>`));
  expect(html).toMatch(new RegExp(`<p style="[^"]*color:${WARNING}[^"]*"><strong>Embedding Belt</strong> is low on stock`));
  expect(html).not.toContain(RED);
});

test('out-of-stock alert heading and status sentence are red', () => {
  const { html } = renderEmail(EVENTS.INVENTORY_OUT, { name: 'Pressure Spring', quantity: 0, minimum_quantity: 10 });
  expect(html).toMatch(new RegExp(`<h2 style="[^"]*color:${RED}[^"]*">Out of Stock Alert</h2>`));
  expect(html).toMatch(new RegExp(`<p style="[^"]*color:${RED}[^"]*"><strong>Pressure Spring</strong> is out of stock`));
  expect(html).not.toContain(WARNING);
});

test('digest: Out of Stock heading is red, Low Stock heading is the warning color', () => {
  const { html } = renderEmail(EVENTS.INVENTORY_DIGEST, {
    outParts: [{ name: 'A', quantity: 0, minimum_quantity: 2 }],
    lowParts: [{ name: 'B', quantity: 1, minimum_quantity: 2 }],
  });
  expect(html).toMatch(new RegExp(`<h3 style="[^"]*color:${RED}[^"]*">Out of Stock \\(1\\)</h3>`));
  expect(html).toMatch(new RegExp(`<h3 style="[^"]*color:${WARNING}[^"]*">Low Stock \\(1\\)</h3>`));
});

test('purchase-order emails keep the default text color', () => {
  const { html } = renderEmail(EVENTS.PO_APPROVED, { po_number: '014743' });
  expect(html).not.toMatch(/color:/);
});

test('inventory.out sms is short and names the part', () => {
  const text = renderSms(EVENTS.INVENTORY_OUT, { name: 'Pressure Spring' });
  expect(text).toContain('Pressure Spring');
  expect(text.length).toBeLessThanOrEqual(160);
});

test('po.approved email + sms reference the PO number', () => {
  const { subject } = renderEmail(EVENTS.PO_APPROVED, { po_number: '014743' });
  expect(subject).toContain('014743');
  expect(renderSms(EVENTS.PO_APPROVED, { po_number: '014743' })).toContain('014743');
});

test('inventory.digest lists out and low parts', () => {
  const { html } = renderEmail(EVENTS.INVENTORY_DIGEST, {
    outParts: [{ name: 'A', quantity: 0, minimum_quantity: 2 }],
    lowParts: [{ name: 'B', quantity: 1, minimum_quantity: 2 }],
  });
  expect(html).toContain('A');
  expect(html).toContain('B');
});
