const Invoice = require('../models/Invoice');
const Client = require('../models/Client');
const InvoiceCounter = require('../models/InvoiceCounter');

// Format: tofly_invoice_2027_01_005  (year, month, running serial).
// The serial is one sequence shared by all invoices. It starts at 005 and does
// not restart each month.
const FIRST_SEQUENCE = 5;
const COUNTER_ID = 'invoice';

const buildInvoiceNumber = (year, month, sequence) =>
  `tofly_invoice_${year}_${String(month).padStart(2, '0')}_${String(sequence).padStart(3, '0')}`;

// Atomically takes the next serial, so two people can never get the same one.
const takeSequence = async () => {
  try {
    await InvoiceCounter.updateOne({ _id: COUNTER_ID }, { $setOnInsert: { seq: FIRST_SEQUENCE - 1 } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err; // another request created it first
  }
  const counter = await InvoiceCounter.findOneAndUpdate({ _id: COUNTER_ID }, { $inc: { seq: 1 } }, { new: true });
  return counter.seq;
};

const readPeriod = (source) => {
  const month = Number(source.month);
  const year = Number(source.year);
  const valid = Number.isInteger(month) && month >= 1 && month <= 12 &&
    Number.isInteger(year) && year >= 2000 && year <= 2100;
  return valid ? { month, year } : null;
};

// GET /api/invoices/next?month&year  — preview only, does not use up a number.
exports.previewNextInvoiceNumber = async (req, res) => {
  try {
    const period = readPeriod(req.query);
    if (!period) return res.status(400).json({ message: 'Invalid month or year' });
    const counter = await InvoiceCounter.findById(COUNTER_ID);
    const sequence = counter ? counter.seq + 1 : FIRST_SEQUENCE;
    res.json({ invoiceNumber: buildInvoiceNumber(period.year, period.month, sequence) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/invoices/reserve  { month, year }  — used up when a PDF is generated.
exports.reserveInvoiceNumber = async (req, res) => {
  try {
    const period = readPeriod(req.body);
    if (!period) return res.status(400).json({ message: 'Invalid month or year' });
    const sequence = await takeSequence();
    res.status(201).json({ invoiceNumber: buildInvoiceNumber(period.year, period.month, sequence) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/invoices/monthly   { clientId, month, year, amount? }
// Get-or-create the invoice number for a client's invoice for a given month.
// Idempotent: calling it again for the same client + month returns the same number.
exports.getOrCreateMonthlyInvoice = async (req, res) => {
  try {
    const { clientId, amount } = req.body;
    const month = Number(req.body.month);
    const year = Number(req.body.year);

    if (!clientId) return res.status(400).json({ message: 'clientId is required' });
    if (!Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ message: 'month must be 1-12' });
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ message: 'Invalid year' });

    const client = await Client.findById(clientId).select('name');
    if (!client) return res.status(404).json({ message: 'Client not found' });

    const snapshot = { clientName: client.name, amount: Number(amount) || 0 };

    // Already issued for this client + month? Reuse the number (refresh the snapshot).
    const existing = await Invoice.findOneAndUpdate({ clientId, year, month }, { $set: snapshot }, { new: true });
    if (existing) return res.json({ invoiceNumber: existing.invoiceNumber, sequence: existing.sequence, isNew: false });

    // First time: take the next serial. The unique indexes still guard against a
    // duplicate (e.g. a serial used by an older record), in which case we retry.
    for (let attempt = 0; attempt < 25; attempt++) {
      const sequence = await takeSequence();
      try {
        const created = await Invoice.create({
          clientId, year, month, sequence,
          invoiceNumber: buildInvoiceNumber(year, month, sequence),
          ...snapshot,
        });
        return res.status(201).json({ invoiceNumber: created.invoiceNumber, sequence: created.sequence, isNew: true });
      } catch (err) {
        if (err.code !== 11000) throw err;
        // Same client raced with itself (double click)? Return the winner's number.
        const winner = await Invoice.findOne({ clientId, year, month });
        if (winner) return res.json({ invoiceNumber: winner.invoiceNumber, sequence: winner.sequence, isNew: false });
        // Otherwise another client took this serial — loop and pick the next one.
      }
    }
    return res.status(409).json({ message: 'Could not allocate an invoice number, please try again' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};