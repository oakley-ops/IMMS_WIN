const { EVENTS } = require('./config');

const esc = (val) => String(val)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const li = (label, val) => `<li><strong>${label}:</strong> ${val == null || val === '' ? 'N/A' : esc(val)}</li>`;
const partRows = (parts) => parts.map(p =>
  `<tr><td>${esc(p.name)}</td><td>${esc(p.quantity)}</td><td>${esc(p.minimum_quantity)}</td></tr>`).join('');

// Same colors as the app's Low Stock / Out of Stock chips (frontend/src/theme:
// COLOR_WARNING_TEXT, COLOR_ERROR_TEXT). Inline styles, because email clients drop <style>.
const COLOR_LOW = '#E65100';
const COLOR_OUT = '#C62828';

// p.image (optional): inline attachment from partImage.resolvePartImage.
const stockAlert = (subject, heading, sentence, p, color) => {
  const photo = p.image
    ? `<p><img src="cid:${p.image.cid}" alt="${esc(p.name)}" style="max-width:320px;max-height:320px;border:1px solid #ddd;border-radius:4px"></p>`
    : '';
  const email = {
    subject,
    html: `<h2 style="color:${color}">${heading}</h2>
   <p style="color:${color}"><strong>${esc(p.name)}</strong> ${sentence}</p>
   ${photo}
   <ul>${li('Part', p.name)}${li('Part number', p.manufacturer_part_number)}${li('On hand', p.quantity)}${li('Minimum', p.minimum_quantity)}</ul>
   <p>Please reorder.</p>`,
  };
  if (p.image) email.attachments = [p.image];
  return email;
};

const EMAIL = {
  [EVENTS.INVENTORY_LOW]: (p) => stockAlert(`Low Stock Alert: ${p.name}`, 'Low Stock Alert',
    `is low on stock: ${esc(p.quantity)} on hand, minimum is ${esc(p.minimum_quantity)}.`, p, COLOR_LOW),
  [EVENTS.INVENTORY_OUT]: (p) => stockAlert(`Out of Stock Alert: ${p.name}`, 'Out of Stock Alert',
    `is out of stock (0 on hand, minimum is ${esc(p.minimum_quantity)}).`, p, COLOR_OUT),
  [EVENTS.INVENTORY_DIGEST]: (d) => ({
    subject: `Daily Inventory Alert Digest (${d.outParts.length} out, ${d.lowParts.length} low)`,
    html: `<h2>Inventory Status Digest</h2>
      <h3 style="color:${COLOR_OUT}">Out of Stock (${d.outParts.length})</h3>
      <table><tr><th>Part</th><th>Qty</th><th>Min</th></tr>${partRows(d.outParts)}</table>
      <h3 style="color:${COLOR_LOW}">Low Stock (${d.lowParts.length})</h3>
      <table><tr><th>Part</th><th>Qty</th><th>Min</th></tr>${partRows(d.lowParts)}</table>`,
  }),
  [EVENTS.PO_SUBMITTED]: (po) => ({ subject: `PO ${po.po_number} submitted`, html: `<p>Purchase order <strong>${po.po_number}</strong> was submitted for approval.</p>` }),
  [EVENTS.PO_APPROVED]: (po) => ({ subject: `PO ${po.po_number} approved`, html: `<p>Purchase order <strong>${po.po_number}</strong> was approved.</p>` }),
  [EVENTS.PO_RECEIVED]: (po) => ({ subject: `PO ${po.po_number} received`, html: `<p>Purchase order <strong>${po.po_number}</strong> was marked received.</p>` }),
  [EVENTS.PO_ON_HOLD]: (po) => ({ subject: `PO ${po.po_number} on hold`, html: `<p>Purchase order <strong>${po.po_number}</strong> was put on hold.</p>` }),
  [EVENTS.PO_REJECTED]: (po) => ({ subject: `PO ${po.po_number} rejected`, html: `<p>Purchase order <strong>${po.po_number}</strong> was rejected.</p>` }),
};

const SMS = {
  [EVENTS.INVENTORY_OUT]: (p) => `IMMS: OUT OF STOCK — ${p.name}. Please reorder.`,
  [EVENTS.PO_APPROVED]: (po) => `IMMS: PO ${po.po_number} APPROVED.`,
  [EVENTS.PO_ON_HOLD]: (po) => `IMMS: PO ${po.po_number} ON HOLD.`,
  [EVENTS.PO_REJECTED]: (po) => `IMMS: PO ${po.po_number} REJECTED.`,
};

function renderEmail(eventType, payload) {
  const fn = EMAIL[eventType];
  if (!fn) throw new Error(`No email template for ${eventType}`);
  return fn(payload);
}
function renderSms(eventType, payload) {
  const fn = SMS[eventType];
  if (!fn) throw new Error(`No SMS template for ${eventType}`);
  return fn(payload);
}

module.exports = { renderEmail, renderSms };
