const mongoose = require('mongoose');
const { bindModel } = require('../../../config/connections');

// Holds the last invoice serial handed out (see invoice.controller.js).
const invoiceCounterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, required: true },
});

module.exports = bindModel('finance', 'InvoiceCounter', invoiceCounterSchema);