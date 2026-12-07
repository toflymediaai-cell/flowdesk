import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import Spinner from '../../components/common/Spinner';
import {
  todayStr, maxSelectableDate, fmtDate, fmtRange, fmtShort, expandRange, sundaysInRange,
  daysBetween, groupHolidays, holidayState,
} from '../../lib/holidayUtils';

const panelStyle = { background: 'var(--fd-card-bg)', border: '1px solid var(--fd-border)' };

const STATE_STYLES = {
  ongoing:  { text: 'Ongoing',  bg: 'rgba(52,211,153,0.10)',  border: 'rgba(52,211,153,0.3)',  color: '#34d399' },
  upcoming: { text: 'Upcoming', bg: 'rgba(99,102,241,0.12)',  border: 'rgba(99,102,241,0.3)',  color: '#a5b4fc' },
  past:     { text: 'Past',     bg: 'rgba(148,163,184,0.10)', border: 'rgba(148,163,184,0.25)', color: '#94a3b8' },
};

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ───────────────────────── Add / Edit modal ───────────────────────── */
function HolidayModal({ holiday, onClose, onSaved }) {
  const isEdit = !!holiday;
  const [form, setForm] = useState({
    name: holiday?.name || '',
    label: holiday?.label || '',
    startDate: holiday?.startDate || '',
    endDate: holiday?.endDate || '',
  });
  const [saving, setSaving] = useState(false);

  // Existing holidays may already extend past the "next month" limit — never block them
  const maxDate = useMemo(() => {
    const m = maxSelectableDate();
    return holiday && holiday.endDate > m ? holiday.endDate : m;
  }, [holiday]);

  const dates = useMemo(() => expandRange(form.startDate, form.endDate || form.startDate), [form.startDate, form.endDate]);
  const sundays = sundaysInRange(form.startDate, form.endDate || form.startDate);
  const invalidRange = form.startDate && form.endDate && form.endDate < form.startDate;

  // Edit mode: what changes versus the saved holiday
  const added = isEdit ? dates.filter((d) => !holiday.dates.includes(d)) : [];
  const removed = isEdit ? holiday.dates.filter((d) => !dates.includes(d)) : [];

  const setStart = (v) => setForm((f) => ({ ...f, startDate: v, endDate: !f.endDate || f.endDate < v ? v : f.endDate }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error('Please enter a holiday name');
    if (!form.startDate) return toast.error('Please pick a start date');
    if (invalidRange) return toast.error('End date cannot be before the start date');
    if (dates.length === 0) return toast.error('That range only contains Sundays, which are already off');

    const payload = {
      name: form.name.trim(),
      label: form.label.trim(),
      startDate: form.startDate,
      endDate: form.endDate || form.startDate,
    };
    setSaving(true);
    try {
      const { data } = isEdit
        ? await api.put(`/holidays/${holiday.id}`, payload)
        : await api.post('/holidays', payload);
      toast.success(data.message || (isEdit ? 'Holiday updated' : 'Holiday added'));
      onSaved();
    } catch (err) {
      toast.error(err.response?.data?.message || `Failed to ${isEdit ? 'update' : 'add'} holiday`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-lg animate-scale-in rounded-2xl p-6 relative overflow-hidden max-h-[92vh] overflow-y-auto" style={panelStyle}>
        <div className="flex items-center justify-between mb-5">
          <h2 className="section-title">{isEdit ? 'Edit Holiday' : 'Add Holiday'}</h2>
          <button type="button" onClick={onClose} className="text-gray-600 hover:text-white transition-colors p-1.5 rounded-xl hover:bg-white/[0.05]" aria-label="Close">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label">Holiday Name</label>
            <input
              type="text" className="input w-full" placeholder="e.g. Diwali Break" maxLength={100}
              value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="label">From</label>
              <input type="date" className="input w-full" max={maxDate} value={form.startDate} onChange={(e) => setStart(e.target.value)} required />
            </div>
            <div>
              <label className="label">To <span className="normal-case text-gray-600 font-normal">(same day = 1 day)</span></label>
              <input
                type="date" className="input w-full" min={form.startDate || undefined} max={maxDate}
                value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} disabled={!form.startDate}
              />
            </div>
          </div>

          {form.startDate && !invalidRange && (
            <div className="rounded-xl px-3.5 py-3 text-xs space-y-1" style={{ background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.22)' }}>
              <p className="font-semibold" style={{ color: '#a5b4fc' }}>
                {fmtRange(form.startDate, form.endDate || form.startDate)} · {plural(dates.length, 'day')} off
              </p>
              {sundays > 0 && <p className="text-gray-500">{plural(sundays, 'Sunday')} in this range skipped — already a weekly off.</p>}
              {isEdit && (added.length > 0 || removed.length > 0) && (
                <p className="text-gray-400">
                  {added.length > 0 && <span style={{ color: '#34d399' }}>+{plural(added.length, 'day')} added</span>}
                  {added.length > 0 && removed.length > 0 && ' · '}
                  {removed.length > 0 && <span style={{ color: '#f87171' }}>−{plural(removed.length, 'day')} removed (employees revert to no record)</span>}
                </p>
              )}
            </div>
          )}
          {invalidRange && <p className="text-xs" style={{ color: '#f87171' }}>End date cannot be before the start date.</p>}

          <div>
            <label className="label">Label <span className="normal-case text-gray-600 font-normal">(optional)</span></label>
            <input
              type="text" className="input w-full" placeholder="e.g. Festival, National Holiday" maxLength={50}
              value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })}
            />
          </div>

          <p className="text-[11px] text-gray-600">Everyone is automatically marked present for every holiday day — it won't count as absent.</p>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 py-2.5 text-sm">Cancel</button>
            <button type="submit" disabled={saving || invalidRange} className="btn-primary flex-1 py-2.5 text-sm">
              {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Holiday'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ───────────────────────── Page ───────────────────────── */
export default function AdminHolidays() {
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('upcoming'); // upcoming | past | all
  const [modal, setModal] = useState(null);   // null | 'new' | group object
  const [params, setParams] = useSearchParams();

  const fetchHolidays = useCallback(async () => {
    try {
      const { data } = await api.get('/holidays');
      setHolidays(data.holidays || []);
    } catch {
      toast.error('Failed to load holidays');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchHolidays(); }, [fetchHolidays]);

  // Dashboard card's "+ Add Holiday" links here with ?new=1
  useEffect(() => {
    if (params.get('new')) {
      setModal('new');
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const today = todayStr();
  const groups = useMemo(() => groupHolidays(holidays), [holidays]);

  const visible = useMemo(() => {
    const list = groups.filter((g) => {
      const s = holidayState(g, today);
      if (tab === 'upcoming') return s !== 'past';
      if (tab === 'past') return s === 'past';
      return true;
    });
    return tab === 'past' ? [...list].reverse() : list;
  }, [groups, tab, today]);

  const stats = useMemo(() => {
    const upcoming = groups.filter((g) => holidayState(g, today) !== 'past');
    const next = upcoming[0];
    const year = today.slice(0, 4);
    return {
      upcomingCount: upcoming.length,
      upcomingDays: upcoming.reduce((n, g) => n + g.dates.filter((d) => d >= today).length, 0),
      thisYearDays: holidays.filter((h) => h.date.startsWith(year)).length,
      next,
    };
  }, [groups, holidays, today]);

  const handleDelete = async (g) => {
    const msg = g.isRange
      ? `Remove "${g.name}" (${fmtRange(g.startDate, g.endDate)}, ${plural(g.count, 'day')})? Employees auto-marked present for these days will revert to no record.`
      : `Remove "${g.name}" (${fmtDate(g.startDate)})? Employees auto-marked present for this day will revert to no record.`;
    if (!window.confirm(msg)) return;
    try {
      await api.delete(`/holidays/${g.id}`, { params: g.isRange ? { scope: 'range' } : undefined });
      toast.success('Holiday removed');
      fetchHolidays();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove holiday');
    }
  };

  const TABS = [['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']];

  return (
    <div className="p-5 md:p-8 max-w-5xl mx-auto space-y-5 animate-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap animate-slide-up">
        <div>
          <h1 className="page-title">Holidays</h1>
          <p className="text-gray-600 text-sm mt-1">Declare single or multi-day holidays. Everyone is marked present, never absent.</p>
        </div>
        <button onClick={() => setModal('new')} className="btn-primary px-4 py-2 text-sm">+ Add Holiday</button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Upcoming Holidays', value: stats.upcomingCount, color: 'var(--fd-accent)' },
          { label: 'Days Off Ahead', value: stats.upcomingDays, color: '#a5b4fc' },
          { label: `Days Off in ${today.slice(0, 4)}`, value: stats.thisYearDays, color: '#34d399' },
          {
            label: 'Next Holiday',
            value: stats.next ? stats.next.name : '—',
            sub: stats.next
              ? (stats.next.startDate <= today ? 'Happening now' : `in ${plural(daysBetween(today, stats.next.startDate), 'day')} · ${fmtShort(stats.next.startDate)}`)
              : 'None declared',
            color: '#fbbf24', small: true,
          },
        ].map(({ label, value, sub, color, small }) => (
          <div key={label} className="rounded-2xl p-4" style={panelStyle}>
            <p className="text-[10px] text-gray-600 uppercase tracking-[0.1em] font-medium">{label}</p>
            <p className={`font-display font-bold mt-1 truncate ${small ? 'text-lg' : 'text-3xl'}`} style={{ color }}>{value}</p>
            {sub && <p className="text-[10px] text-gray-600 mt-0.5">{sub}</p>}
          </div>
        ))}
      </div>

      {/* List */}
      <div className="rounded-2xl overflow-hidden" style={panelStyle}>
        <div className="flex items-center justify-between px-5 py-3.5" style={{ borderBottom: '1px solid var(--fd-border)' }}>
          <div className="flex items-center gap-2"><span className="text-lg">🎉</span><p className="section-title">All Holidays</p></div>
          <div className="flex gap-1">
            {TABS.map(([k, l]) => (
              <button
                key={k} onClick={() => setTab(k)}
                className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
                style={tab === k
                  ? { background: 'rgba(var(--fd-accent-rgb),0.12)', border: '1px solid rgba(var(--fd-accent-rgb),0.3)', color: 'var(--fd-accent)' }
                  : { background: 'transparent', border: '1px solid transparent', color: 'var(--fd-ink-3)' }}
              >{l}</button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Spinner size="md" className="text-attbrand-500" /></div>
        ) : visible.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-gray-600 text-sm">{tab === 'past' ? 'No past holidays' : tab === 'all' ? 'No holidays declared yet' : 'No upcoming holidays declared'}</p>
            {tab !== 'past' && <button onClick={() => setModal('new')} className="mt-3 text-xs font-medium underline" style={{ color: 'var(--fd-accent)' }}>Add the first one</button>}
          </div>
        ) : (
          visible.map((g, i) => {
            const st = STATE_STYLES[holidayState(g, today)];
            const sameMonth = g.startDate.slice(0, 7) === g.endDate.slice(0, 7);
            const dayNum = (s) => new Date(`${s}T00:00:00`).getDate();
            const mon = (s) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
            return (
              <div
                key={g.key}
                className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-white/[0.02] transition-colors"
                style={i < visible.length - 1 ? { borderBottom: '1px solid var(--fd-border)' } : {}}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="min-w-[3.25rem] h-12 px-2 rounded-xl flex flex-col items-center justify-center flex-shrink-0 leading-tight"
                    style={{ background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)', color: '#a5b4fc' }}
                  >
                    <span className="text-sm font-bold">{g.isRange ? `${dayNum(g.startDate)}–${dayNum(g.endDate)}` : dayNum(g.startDate)}</span>
                    <span className="text-[9px] uppercase tracking-wide opacity-80">{g.isRange && !sameMonth ? `${mon(g.startDate)}–${mon(g.endDate)}` : mon(g.startDate)}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium text-gray-200 truncate">{g.name}</p>
                      <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: st.bg, border: `1px solid ${st.border}`, color: st.color }}>{st.text}</span>
                      {g.isRange && <span className="text-[10px] px-2 py-0.5 rounded-full text-gray-400" style={{ border: '1px solid var(--fd-border)' }}>{plural(g.count, 'day')}</span>}
                    </div>
                    <p className="text-[11px] text-gray-600 mt-0.5">{fmtRange(g.startDate, g.endDate)}{g.label ? ` · ${g.label}` : ''}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => setModal(g)} className="text-xs px-2.5 py-1.5 rounded-lg transition-colors" style={{ color: 'var(--fd-accent)' }}>Edit</button>
                  <button onClick={() => handleDelete(g)} className="text-gray-600 hover:text-red-400 transition-colors text-xs px-2.5 py-1.5">Remove</button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {modal && (
        <HolidayModal
          holiday={modal === 'new' ? null : modal}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); fetchHolidays(); }}
        />
      )}
    </div>
  );
}