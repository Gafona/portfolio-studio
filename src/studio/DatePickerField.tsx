import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface DatePickerFieldProps {
  value: string;
  onChange: (next: string) => void;
  mode?: 'date' | 'period';
  placeholder?: string;
  ariaLabel?: string;
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const MONTH_LABELS = [
  'Th1',
  'Th2',
  'Th3',
  'Th4',
  'Th5',
  'Th6',
  'Th7',
  'Th8',
  'Th9',
  'Th10',
  'Th11',
  'Th12',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseDateValue(raw: string): {
  year: number;
  month: number;
  day: number | null;
  preferMonthOnly: boolean;
} {
  const now = new Date();
  const trimmed = raw.trim();

  const fullMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-]((?:19|20)\d{2})$/);
  if (fullMatch) {
    const day = Math.min(31, Math.max(1, Number.parseInt(fullMatch[1], 10)));
    const month = Math.min(12, Math.max(1, Number.parseInt(fullMatch[2], 10))) - 1;
    const year = Number.parseInt(fullMatch[3], 10);
    return { year, month, day, preferMonthOnly: false };
  }

  const monthMatch = trimmed.match(/^(\d{1,2})[\/\-]((?:19|20)\d{2})$/);
  if (monthMatch) {
    const month = Math.min(12, Math.max(1, Number.parseInt(monthMatch[1], 10))) - 1;
    const year = Number.parseInt(monthMatch[2], 10);
    return { year, month, day: null, preferMonthOnly: true };
  }

  const yearMatch = trimmed.match(/((?:19|20)\d{2})/);
  if (yearMatch) {
    return {
      year: Number.parseInt(yearMatch[1], 10),
      month: now.getMonth(),
      day: null,
      preferMonthOnly: true,
    };
  }

  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: null,
    preferMonthOnly: false,
  };
}

function parsePeriodValue(raw: string): {
  startMonth: string;
  startYear: string;
  endMonth: string;
  endYear: string;
  isPresent: boolean;
} {
  const currentYear = String(new Date().getFullYear());
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      startMonth: '',
      startYear: currentYear,
      endMonth: '',
      endYear: '',
      isPresent: false,
    };
  }

  const parts = trimmed.split(/\s*[–—\-]\s*/);
  const parsePart = (part: string | undefined) => {
    if (!part) return { month: '', year: '' };
    const clean = part.trim();
    const my = clean.match(/^(\d{1,2})\/((?:19|20)\d{2})$/);
    if (my) {
      return { month: pad2(Math.min(12, Math.max(1, Number.parseInt(my[1], 10)))), year: my[2] };
    }
    const y = clean.match(/^((?:19|20)\d{2})$/);
    if (y) return { month: '', year: y[1] };
    return { month: '', year: '' };
  };

  const first = parsePart(parts[0]);
  const secondRaw = parts[1]?.trim().toLowerCase() ?? '';
  const isPresent =
    secondRaw.includes('hiện tại') || secondRaw.includes('present') || secondRaw.includes('now');
  const second = isPresent ? { month: '', year: '' } : parsePart(parts[1]);

  return {
    startMonth: first.month,
    startYear: first.year || currentYear,
    endMonth: second.month,
    endYear: second.year,
    isPresent,
  };
}

export function DatePickerField({
  value,
  onChange,
  mode = 'date',
  placeholder,
  ariaLabel,
}: DatePickerFieldProps) {
  const dialogId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  // Date mode state
  const [dateTab, setDateTab] = useState<'day' | 'month'>('day');
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());

  // Period mode state
  const [startMonth, setStartMonth] = useState('');
  const [startYear, setStartYear] = useState(() => String(new Date().getFullYear()));
  const [endMonth, setEndMonth] = useState('');
  const [endYear, setEndYear] = useState('');
  const [isPresent, setIsPresent] = useState(false);

  const now = useMemo(() => new Date(), []);
  const yearOptions = useMemo(() => {
    const maxYear = now.getFullYear() + 5;
    const list: number[] = [];
    for (let y = maxYear; y >= 1990; y -= 1) {
      list.push(y);
    }
    return list;
  }, [now]);

  const parsedSelected = useMemo(() => parseDateValue(value), [value]);

  const openPopover = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (mode === 'date') {
      const parsed = parseDateValue(value);
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      setDateTab(parsed.preferMonthOnly ? 'month' : 'day');
    } else {
      const parsedPeriod = parsePeriodValue(value);
      setStartMonth(parsedPeriod.startMonth);
      setStartYear(parsedPeriod.startYear);
      setEndMonth(parsedPeriod.endMonth);
      setEndYear(parsedPeriod.endYear);
      setIsPresent(parsedPeriod.isPresent);
    }

    if (wrapperRef.current && typeof window !== 'undefined') {
      const rect = wrapperRef.current.getBoundingClientRect();
      const popWidth = 288;
      const popHeight = mode === 'date' ? 356 : 265;
      const margin = 12;
      const left = Math.max(
        margin,
        Math.min(rect.right - popWidth, window.innerWidth - popWidth - margin),
      );
      const fitsBelow = rect.bottom + 8 + popHeight <= window.innerHeight - margin;
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(margin, rect.top - popHeight - 6);
      setCoords({ top, left });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || wrapperRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    const updatePosition = () => {
      if (!wrapperRef.current || typeof window === 'undefined') return;
      const rect = wrapperRef.current.getBoundingClientRect();
      const popWidth = 288;
      const popHeight = mode === 'date' ? 356 : 265;
      const margin = 12;
      const left = Math.max(
        margin,
        Math.min(rect.right - popWidth, window.innerWidth - popWidth - margin),
      );
      const fitsBelow = rect.bottom + 8 + popHeight <= window.innerHeight - margin;
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(margin, rect.top - popHeight - 6);
      setCoords({ top, left });
    };

    updatePosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, mode]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < startOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewMonth, viewYear]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => Math.max(1990, y - 1));
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => Math.min(now.getFullYear() + 5, y + 1));
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    onChange(`${pad2(day)}/${pad2(viewMonth + 1)}/${viewYear}`);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleSelectMonthOnly = (monthIdx: number) => {
    onChange(`${pad2(monthIdx + 1)}/${viewYear}`);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleApplyToday = () => {
    const d = new Date();
    onChange(`${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleApplyPeriod = () => {
    const sy = startYear.trim();
    const sm = startMonth.trim();
    const startText = sy ? (sm ? `${sm}/${sy}` : sy) : '';
    if (!startText) {
      onChange('');
      setOpen(false);
      return;
    }

    if (isPresent) {
      onChange(`${startText} – Hiện tại`);
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }

    const ey = endYear.trim();
    const em = endMonth.trim();
    const endText = ey ? (em ? `${em}/${ey}` : ey) : '';
    onChange(endText ? `${startText} – ${endText}` : startText);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div ref={wrapperRef} className="relative flex items-center gap-1.5">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? 'Thời gian'}
        className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-blue-500"
      />

      <button
        ref={buttonRef}
        type="button"
        onClick={openPopover}
        aria-label="Mở lịch chọn thời gian"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        title="Mở lịch chọn ngày / tháng"
        className={`inline-flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-lg border transition focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
          open
            ? 'border-blue-500 bg-blue-50 text-blue-700'
            : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
        }`}
      >
        <Calendar className="h-4 w-4" />
      </button>

      {open && (
        <div
          ref={popoverRef}
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-label="Chọn thời gian"
          style={{ top: coords.top, left: coords.left }}
          className="fixed z-50 w-72 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xl ring-1 ring-black/5"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-900">
              {mode === 'date' ? 'Chọn mốc thời gian' : 'Chọn khoảng thời gian'}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng lịch"
              className="rounded-lg p-1 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {mode === 'date' ? (
            <div className="space-y-3">
              {/* Mode switcher */}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1">
                <button
                  type="button"
                  aria-pressed={dateTab === 'day'}
                  onClick={() => setDateTab('day')}
                  className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    dateTab === 'day'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Ngày cụ thể
                </button>
                <button
                  type="button"
                  aria-pressed={dateTab === 'month'}
                  onClick={() => setDateTab('month')}
                  className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    dateTab === 'month'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  Tháng / Năm
                </button>
              </div>

              {/* Month & Year Navigation */}
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    dateTab === 'day'
                      ? handlePrevMonth()
                      : setViewYear((y) => Math.max(1990, y - 1))
                  }
                  aria-label={dateTab === 'day' ? 'Tháng trước' : 'Năm trước'}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-1.5">
                  {dateTab === 'day' && (
                    <select
                      aria-label="Chọn tháng"
                      value={viewMonth}
                      onChange={(e) => setViewMonth(Number.parseInt(e.target.value, 10))}
                      className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 outline-none focus:border-blue-500"
                    >
                      {MONTH_LABELS.map((label, idx) => (
                        <option key={label} value={idx}>
                          Tháng {idx + 1}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    aria-label="Chọn năm"
                    value={viewYear}
                    onChange={(e) => setViewYear(Number.parseInt(e.target.value, 10))}
                    className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-semibold text-zinc-800 outline-none focus:border-blue-500"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    dateTab === 'day'
                      ? handleNextMonth()
                      : setViewYear((y) => Math.min(now.getFullYear() + 5, y + 1))
                  }
                  aria-label={dateTab === 'day' ? 'Tháng sau' : 'Năm sau'}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {dateTab === 'day' ? (
                <div>
                  <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold text-zinc-400">
                    {WEEKDAYS.map((wd) => (
                      <span key={wd} className="py-1">
                        {wd}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-0.5">
                    {calendarCells.map((day, idx) => {
                      if (!day) {
                        return <span key={`empty-${idx}`} className="h-8" />;
                      }
                      const isSelected =
                        parsedSelected.day === day &&
                        parsedSelected.month === viewMonth &&
                        parsedSelected.year === viewYear;
                      const isToday =
                        now.getDate() === day &&
                        now.getMonth() === viewMonth &&
                        now.getFullYear() === viewYear;

                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={isSelected}
                          aria-label={`Ngày ${day} tháng ${viewMonth + 1} năm ${viewYear}`}
                          onClick={() => handleSelectDay(day)}
                          className={`flex h-8 cursor-pointer items-center justify-center rounded-lg text-xs font-medium transition ${
                            isSelected
                              ? 'bg-blue-600 font-bold text-white shadow-sm'
                              : isToday
                                ? 'bg-blue-50 font-semibold text-blue-700 ring-1 ring-blue-300'
                                : 'text-zinc-700 hover:bg-zinc-100'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5">
                  {MONTH_LABELS.map((label, idx) => {
                    const isSelected =
                      parsedSelected.month === idx && parsedSelected.year === viewYear;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectMonthOnly(idx)}
                        className={`cursor-pointer rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-zinc-100 pt-2">
                <button
                  type="button"
                  onClick={handleApplyToday}
                  className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50"
                >
                  Hôm nay
                </button>
                <div className="flex items-center gap-1">
                  {dateTab === 'month' && (
                    <button
                      type="button"
                      onClick={() => {
                        onChange(String(viewYear));
                        setOpen(false);
                        buttonRef.current?.focus();
                      }}
                      className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                    >
                      Chỉ năm {viewYear}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                  >
                    Xóa
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-zinc-600">Bắt đầu</span>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Tháng bắt đầu"
                    value={startMonth}
                    onChange={(e) => setStartMonth(e.target.value)}
                    className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-blue-500"
                  >
                    <option value="">Không chọn tháng</option>
                    {MONTH_LABELS.map((_, idx) => (
                      <option key={idx + 1} value={pad2(idx + 1)}>
                        Tháng {idx + 1}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Năm bắt đầu"
                    value={startYear}
                    onChange={(e) => setStartYear(e.target.value)}
                    className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-blue-500"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={String(y)}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
                <input
                  type="checkbox"
                  checked={isPresent}
                  onChange={(e) => setIsPresent(e.target.checked)}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>Đang làm / Hiện tại</span>
              </label>

              {!isPresent && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-zinc-600">
                    Kết thúc (để trống nếu chỉ 1 mốc)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Tháng kết thúc"
                      value={endMonth}
                      onChange={(e) => setEndMonth(e.target.value)}
                      className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-blue-500"
                    >
                      <option value="">Không chọn tháng</option>
                      {MONTH_LABELS.map((_, idx) => (
                        <option key={idx + 1} value={pad2(idx + 1)}>
                          Tháng {idx + 1}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Năm kết thúc"
                      value={endYear}
                      onChange={(e) => setEndYear(e.target.value)}
                      className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-blue-500"
                    >
                      <option value="">-- Năm --</option>
                      {yearOptions.map((y) => (
                        <option key={y} value={String(y)}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleApplyPeriod}
                  className="cursor-pointer rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  Áp dụng
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
