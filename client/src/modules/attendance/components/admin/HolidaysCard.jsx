import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import toast from 'react-hot-toast';
import Spinner from '../../components/common/Spinner';
import { todayStr, fmtRange, groupHolidays, holidayState } from '../../lib/holidayUtils';

const panelStyle = {
  background: 'var(--fd-card-bg)',
  
  border: '1px solid var(--fd-border)',
};

const MAX_ROWS = 5;
const HOLIDAYS_PATH = '/admin/attendance/manage/holidays';

// Dashboard summary of upcoming holidays. Adding, editing (extend/shorten) and
// removing — including multi-day holidays — live in the Holidays section.
export default function HolidaysCard() {
  const [holidays, setHolidays] = useState([]);
  const [loading, setLoading] = useState(true);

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

  const today = todayStr();
  const upcoming = useMemo(
    () => groupHolidays(holidays).filter((g) => holidayState(g, today) !== 'past'),
    [holidays, today]
  );
  const todayHoliday = upcoming.find((g) => g.dates.includes(today));
  const shown = upcoming.slice(0, MAX_ROWS);
  const extra = upcoming.length - shown.length;

  return (
    <div className="rounded-2xl overflow-hidden relative animate-fade-in" style={panelStyle}>
      <div className="absolute top-0 left-0 right-0 h-px" style={{ background: 'linear-gradient(90deg, transparent, rgba(99,102,241,0.2), transparent)' }} />
      <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--fd-border)' }}>
        <div className="flex items-center gap-2">
          <span className="text-lg">🎉</span>
          <p className="section-title">Holidays</p>
          {todayHoliday && (
            <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: 'rgba(99,102,241,0.12)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.3)' }}>
              Today: {todayHoliday.name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={`${HOLIDAYS_PATH}?new=1`}
            className="text-xs font-medium px-3 py-1.5 rounded-lg transition-colors"
            style={{ background: 'rgba(var(--fd-accent-rgb),0.1)', border: '1px solid rgba(var(--fd-accent-rgb),0.25)', color: 'var(--fd-accent)' }}
          >
            + Add Holiday
          </Link>
          <Link to={HOLIDAYS_PATH} className="text-xs font-medium px-2 py-1.5" style={{ color: 'var(--fd-ink-3)' }}>
            Manage →
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-8"><Spinner size="md" className="text-attbrand-500" /></div>
      ) : shown.length === 0 ? (
        <p className="text-center text-gray-600 py-8 text-sm">No upcoming holidays declared</p>
      ) : (
        <div>
          {shown.map((g, i) => (
            <div
              key={g.key}
              className="flex items-center justify-between px-5 py-3 hover:bg-white/[0.02] transition-colors"
              style={i < shown.length - 1 || extra > 0 ? { borderBottom: '1px solid var(--fd-border)' } : {}}
            >
              <div className="flex items-center gap-3">
                <div
                  className="min-w-[2.25rem] h-9 px-1.5 rounded-xl flex items-center justify-center text-xs font-bold flex-shrink-0"
                  style={{ background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.25)', color: '#a5b4fc' }}
                >
                  {g.isRange
                    ? `${new Date(g.startDate + 'T00:00:00').getDate()}–${new Date(g.endDate + 'T00:00:00').getDate()}`
                    : new Date(g.startDate + 'T00:00:00').getDate()}
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-200">
                    {g.name}
                    {g.isRange && <span className="ml-2 text-[10px] font-normal text-gray-500">{g.count} days</span>}
                  </p>
                  <p className="text-[11px] text-gray-600">{fmtRange(g.startDate, g.endDate)}{g.label ? ` · ${g.label}` : ''}</p>
                </div>
              </div>
            </div>
          ))}
          {extra > 0 && (
            <Link to={HOLIDAYS_PATH} className="block text-center text-xs py-2.5" style={{ color: 'var(--fd-ink-3)' }}>
              +{extra} more
            </Link>
          )}
        </div>
      )}
    </div>
  );
}