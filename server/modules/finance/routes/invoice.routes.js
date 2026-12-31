const router = require('express').Router();
const { getOrCreateMonthlyInvoice, previewNextInvoiceNumber, reserveInvoiceNumber } = require('../controllers/invoice.controller');

router.post('/monthly', getOrCreateMonthlyInvoice);
router.get('/next', previewNextInvoiceNumber);
router.post('/reserve', reserveInvoiceNumber);

module.exports = router;