const express = require('express');
const router = express.Router();
const { protect, adminOnly } = require('../middleware/auth');
const User = require('../models/User');
const { getDeactivatedAttendanceIds } = require('../../../utils/identity');
const { asyncHandler } = require('../middleware/errorHandler');

// Get all active employees (for admin dropdowns)
router.get('/', protect, adminOnly, asyncHandler(async (req, res) => {
  const hidden = await getDeactivatedAttendanceIds();
  const users = await User.find({ isActive: true, _id: { $nin: hidden } }).select('name email department role');
  res.json({ success: true, users });
}));

module.exports = router;