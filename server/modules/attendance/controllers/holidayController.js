const mongoose = require('mongoose');
const Holiday = require('../models/Holiday');
const User = require('../models/User');
const Attendance = require('../models/Attendance');
const { asyncHandler } = require('../middleware/errorHandler');
const { getAttendanceStatus } = require('../services/attendanceService');

// Longest holiday span (calendar days) accepted in one go — guards against typos
// like a wrong year turning "6th–11th" into a multi-year range.
const MAX_RANGE_DAYS = 62;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// True only for real calendar dates (rejects 2026-02-31 etc.)
const isValidDate = (str) => {
  if (typeof str !== 'string' || !DATE_RE.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str;
};

// Expands start..end (inclusive) into YYYY-MM-DD strings. For a real range,
// Sundays are skipped — they're already a weekly off, so stamping them as
// "holiday" would only clutter the records. A single-day holiday is always kept
// as asked (even on a Sunday), exactly like before.
const expandRange = (start, end) => {
  if (start === end) return [start];
  const out = [];
  const cur = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cur <= last) {
    if (cur.getUTCDay() !== 0) out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
};

const spanDays = (start, end) =>
  Math.round((new Date(`${end}T00:00:00Z`) - new Date(`${start}T00:00:00Z`)) / 86400000) + 1;

// Validates a start/end pair. Returns { error } or { dates }.
const resolveDates = ({ date, startDate, endDate }) => {
  const start = startDate || date;
  const end = endDate || startDate || date;
  if (!start) return { error: 'date (or startDate and endDate) is required' };
  if (!isValidDate(start) || !isValidDate(end)) return { error: 'Dates must be valid and in YYYY-MM-DD format' };
  if (end < start) return { error: 'End date cannot be before the start date' };
  if (spanDays(start, end) > MAX_RANGE_DAYS) return { error: `A holiday can span at most ${MAX_RANGE_DAYS} days` };
  const dates = expandRange(start, end);
  if (dates.length === 0) return { error: 'That range only contains Sundays, which are already off' };
  return { dates };
};

const newGroupId = () => new mongoose.Types.ObjectId().toString();

// Marks every active employee as 'holiday' for one date, EXCEPT those who
// already have a real check-in for that day — those are already present/late
// (i.e. already "not absent"), so their record is left completely untouched.
// This is what makes removal safely reversible: we only ever create/modify
// synthetic 'holiday' records for people who had no attendance data of their own.
const applyHolidayToDate = async (date, name) => {
  const employees = await User.find({ role: 'employee', isActive: true }).select('_id');
  const existingRecords = await Attendance.find({ userId: { $in: employees.map((e) => e._id) }, date })
    .select('userId checkInTime')
    .lean();
  const alreadyCheckedInIds = new Set(
    existingRecords.filter((r) => r.checkInTime).map((r) => r.userId.toString())
  );
  const employeesToStub = employees.filter((e) => !alreadyCheckedInIds.has(e._id.toString()));

  await Promise.all(
    employeesToStub.map((emp) =>
      Attendance.findOneAndUpdate(
        { userId: emp._id, date },
        {
          $set: {
            status: 'holiday',
            holidayName: name,
            notes: `Holiday: ${name}`,
            checkInTime: null,
            checkOutTime: null,
            workHours: 0,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      )
    )
  );

  return { stubbed: employeesToStub.length, skipped: alreadyCheckedInIds.size };
};

// Reverts the auto-marked attendance for one date (does NOT delete the Holiday doc).
const revertHolidayDate = async (date) => {
  // Records with no check-in were purely synthetic (created only because of
  // this holiday) — safe to delete outright, reverting to "no record".
  await Attendance.deleteMany({ date, status: 'holiday', checkInTime: null });

  // Defensive cleanup: if any record for this date is still stuck on status
  // 'holiday' but DOES have a check-in, recompute what its status should
  // actually be from the check-in time rather than leaving it stuck.
  const stuck = await Attendance.find({ date, status: 'holiday', checkInTime: { $ne: null } });
  await Promise.all(
    stuck.map((rec) => {
      rec.status = getAttendanceStatus(rec.checkInTime);
      rec.holidayName = '';
      if (rec.notes && rec.notes.startsWith('Holiday:')) rec.notes = '';
      return rec.save();
    })
  );
};

// All Holiday docs that belong to the same holiday as `holiday` (itself if single-day).
const getGroupMembers = async (holiday) => {
  if (!holiday.groupId) return [holiday];
  return Holiday.find({ groupId: holiday.groupId }).sort({ date: 1 });
};

// @desc    Get holidays (optionally filtered by month/year)
// @route   GET /api/holidays?month=&year=
// @access  Private (any logged-in user)
const getHolidays = asyncHandler(async (req, res) => {
  const { month, year } = req.query;
  let query = {};

  if (month && year) {
    const m = String(month).padStart(2, '0');
    query.date = { $regex: `^${year}-${m}` };
  } else if (year) {
    query.date = { $regex: `^${year}` };
  }

  const holidays = await Holiday.find(query).sort({ date: 1 });
  res.json({ success: true, holidays });
});

// @desc    Create a holiday — a single date ({ date }) or a spanning range
//          ({ startDate, endDate }). Marks every active employee as 'holiday'
//          for each date so it never counts against them as absent.
// @route   POST /api/holidays
// @access  Admin
const createHoliday = asyncHandler(async (req, res) => {
  const { date, startDate, endDate, name, label } = req.body;

  if (!name || !String(name).trim()) {
    return res.status(400).json({ success: false, message: 'A holiday name is required' });
  }
  const cleanName = String(name).trim();
  if (cleanName.length > 100) {
    return res.status(400).json({ success: false, message: 'Name cannot exceed 100 characters' });
  }

  const { dates, error } = resolveDates({ date, startDate, endDate });
  if (error) return res.status(400).json({ success: false, message: error });

  const clashes = await Holiday.find({ date: { $in: dates } }).sort({ date: 1 }).lean();
  if (clashes.length > 0) {
    const list = clashes.map((c) => `${c.date} ("${c.name}")`).join(', ');
    return res.status(400).json({
      success: false,
      message: dates.length === 1
        ? `A holiday ("${clashes[0].name}") is already set for this date`
        : `These dates already have a holiday: ${list}. Adjust the range or edit the existing holiday.`,
    });
  }

  const groupId = dates.length > 1 ? newGroupId() : null;
  const cleanLabel = (label || '').trim();

  const holidays = [];
  for (const d of dates) {
    holidays.push(await Holiday.create({
      date: d, name: cleanName, label: cleanLabel, groupId, createdBy: req.attUser._id,
    }));
  }

  let stubbed = 0;
  let skipped = 0;
  for (const d of dates) {
    const r = await applyHolidayToDate(d, cleanName);
    stubbed = Math.max(stubbed, r.stubbed);
    skipped += r.skipped;
  }

  res.status(201).json({
    success: true,
    message: dates.length === 1
      ? `Holiday "${cleanName}" added — applied to ${stubbed} employee(s)`
        + (skipped > 0 ? ` (${skipped} already checked in today and were left as-is)` : '')
      : `Holiday "${cleanName}" added for ${dates.length} days (${dates[0]} to ${dates[dates.length - 1]})`
        + (skipped > 0 ? ` — ${skipped} existing check-in(s) were left as-is` : ''),
    holiday: holidays[0],
    holidays,
  });
});

// @desc    Edit a holiday — rename it, change its label and/or move its start/end
//          date (extend or shorten). Dates that are dropped are reverted exactly
//          like a delete; dates that are added are applied like a create.
// @route   PUT /api/holidays/:id
// @access  Admin
const updateHoliday = asyncHandler(async (req, res) => {
  const holiday = await Holiday.findById(req.params.id);
  if (!holiday) return res.status(404).json({ success: false, message: 'Holiday not found' });

  const { name, label, startDate, endDate } = req.body;

  const members = await getGroupMembers(holiday);
  const currentDates = members.map((m) => m.date).sort();

  let newName = holiday.name;
  if (name !== undefined) {
    newName = String(name).trim();
    if (!newName) return res.status(400).json({ success: false, message: 'A holiday name is required' });
    if (newName.length > 100) return res.status(400).json({ success: false, message: 'Name cannot exceed 100 characters' });
  }
  const newLabel = label !== undefined ? String(label || '').trim() : holiday.label;

  let desiredDates = currentDates;
  if (startDate || endDate) {
    const resolved = resolveDates({ startDate: startDate || endDate, endDate: endDate || startDate });
    if (resolved.error) return res.status(400).json({ success: false, message: resolved.error });
    desiredDates = resolved.dates;
  }

  const toAdd = desiredDates.filter((d) => !currentDates.includes(d));
  const toRemove = currentDates.filter((d) => !desiredDates.includes(d));

  if (toAdd.length > 0) {
    const clashes = await Holiday.find({ date: { $in: toAdd } }).sort({ date: 1 }).lean();
    if (clashes.length > 0) {
      const list = clashes.map((c) => `${c.date} ("${c.name}")`).join(', ');
      return res.status(400).json({
        success: false,
        message: `These dates already have another holiday: ${list}. Adjust the range first.`,
      });
    }
  }

  // 1) Drop shortened days
  for (const d of toRemove) {
    await revertHolidayDate(d);
    await Holiday.deleteOne({ date: d, _id: { $in: members.map((m) => m._id) } });
  }

  // 2) Group id: multi-day shares one, single-day has none
  const groupId = desiredDates.length > 1 ? (holiday.groupId || newGroupId()) : null;

  // 3) Add extended days
  for (const d of toAdd) {
    await Holiday.create({ date: d, name: newName, label: newLabel, groupId, createdBy: req.attUser._id });
    await applyHolidayToDate(d, newName);
  }

  // 4) Sync name/label/group on everything that stays, and relabel attendance if renamed
  const keptDates = desiredDates.filter((d) => currentDates.includes(d));
  if (keptDates.length > 0) {
    await Holiday.updateMany(
      { date: { $in: keptDates } },
      { $set: { name: newName, label: newLabel, groupId } }
    );
    if (newName !== holiday.name) {
      await Attendance.updateMany(
        { date: { $in: keptDates }, status: 'holiday' },
        { $set: { holidayName: newName, notes: `Holiday: ${newName}` } }
      );
    }
  }

  const updated = await Holiday.find({ date: { $in: desiredDates } }).sort({ date: 1 });
  const parts = [];
  if (toAdd.length) parts.push(`${toAdd.length} day(s) added`);
  if (toRemove.length) parts.push(`${toRemove.length} day(s) removed`);

  res.json({
    success: true,
    message: `Holiday "${newName}" updated` + (parts.length ? ` — ${parts.join(', ')}` : ''),
    holidays: updated,
  });
});

// @desc    Delete a holiday — reverts the auto-marked attendance records.
//          Add ?scope=range to remove every day of a multi-day holiday at once.
// @route   DELETE /api/holidays/:id
// @access  Admin
const deleteHoliday = asyncHandler(async (req, res) => {
  const holiday = await Holiday.findById(req.params.id);
  if (!holiday) return res.status(404).json({ success: false, message: 'Holiday not found' });

  const targets = req.query.scope === 'range' ? await getGroupMembers(holiday) : [holiday];

  for (const t of targets) {
    await revertHolidayDate(t.date);
  }
  await Holiday.deleteMany({ _id: { $in: targets.map((t) => t._id) } });

  res.json({
    success: true,
    message: targets.length > 1
      ? `Holiday "${holiday.name}" removed (${targets.length} days)`
      : `Holiday "${holiday.name}" removed`,
  });
});

module.exports = { getHolidays, createHoliday, updateHoliday, deleteHoliday };