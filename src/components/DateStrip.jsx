import { useEffect, useMemo, useRef } from 'react';
import { addDays, format } from 'date-fns';

export default function DateStrip({
  selectedDate,
  onSelect,
  title,
  pastDays = 14,
  futureDays = 3,
  disableFuture = false,
  markedDates = new Set(),
  ariaLabel = 'Select date',
}) {
  const today = useMemo(() => new Date(), []);
  const todayKey = format(today, 'yyyy-MM-dd');
  const todayRef = useRef(null);
  const days = useMemo(
    () => Array.from(
      { length: pastDays + futureDays + 1 },
      (_, index) => addDays(today, index - pastDays)
    ),
    [futureDays, pastDays, today]
  );

  useEffect(() => {
    todayRef.current?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, []);

  return (
    <section className="journal-calendar">
      <div className="journal-calendar-glow" aria-hidden />
      <header>
        <p>{format(today, 'MMMM yyyy')}</p>
        <h1>{title}</h1>
      </header>

      <nav className="journal-days" aria-label={ariaLabel}>
        {days.map((date) => {
          const dateKey = format(date, 'yyyy-MM-dd');
          const isToday = dateKey === todayKey;
          const isFuture = dateKey > todayKey;
          const disabled = isFuture && disableFuture;
          return (
            <button
              key={dateKey}
              ref={isToday ? todayRef : null}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(dateKey)}
              className={[
                'journal-day',
                selectedDate === dateKey ? 'is-selected' : '',
                isToday ? 'is-today' : '',
                disabled ? 'is-future' : '',
                isFuture && !disabled ? 'is-upcoming' : '',
                markedDates.has(dateKey) ? 'has-entry' : '',
              ].filter(Boolean).join(' ')}
              aria-current={selectedDate === dateKey ? 'date' : undefined}
            >
              <span>{format(date, 'EEEEE')}</span>
              <strong>{format(date, 'dd')}</strong>
              <i aria-hidden />
            </button>
          );
        })}
      </nav>
    </section>
  );
}
