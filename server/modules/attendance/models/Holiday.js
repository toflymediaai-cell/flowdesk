const mongoose = require('mongoose');
const { bindModel } = require('../../../config/connections');

const holidaySchema = new mongoose.Schema(
  {
    date: {
      type: String, // YYYY-MM-DD format, same convention as Attendance.date
      required: [true, 'Date is required'],
      unique: true,
    },
    name: {
      type: String,
      required: [true, 'Holiday name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    label: {
      type: String, // optional short tag, e.g. "Festival", "National Holiday"
      trim: true,
      default: '',
    },
    // Shared by every date of a multi-day holiday (e.g. 6th–11th). One Holiday
    // document is still stored per date so every existing consumer (reports,
    // salary, CL, dashboard) keeps working untouched. null for single-day ones.
    groupId: {
      type: String,
      default: null,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

module.exports = bindModel('attendance', 'Holiday', holidaySchema);