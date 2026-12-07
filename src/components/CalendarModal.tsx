import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AnimeItem, CalendarEvent, CalendarRenderItem, SeriesSource } from '../types';
import { WEEKDAYS, addDays, formatDate, formatHM, icsEscape, parseLocalDateTime, toIcsDate } from '../utils/date';
import { downloadTextFile } from '../utils/links';
import { buildCalendarEventsForRange, computeAnimeMetrics, isMediaOnlyFormat } from '../utils/metrics';

interface CalendarModalProps {
  open: boolean;
  onClose: () => void;
  animeList: AnimeItem[];
  seriesSources: SeriesSource[];
  calendarEvents: CalendarEvent[];
  onSaveEvent: (ev: CalendarEvent) => void;
  onDeleteEvent: (evId: string) => void;
  onJumpAnime: (animeId: string) => void;
  notifEnabled: boolean;
  onToggleNotif: () => void;
  onToast: (msg: string) => void;
}

const EVENT_KINDS = ['首播', '特别篇', '续作消息', '剧场版上映', '发售日', '提醒', '其他'];

interface EventPalette {
  chip: string;
  dot: string;
  card: string;
  tag: string;
  timeText: string;
}

const ANIME_PALETTES: EventPalette[] = [
  {
    chip: 'bg-sky-100/85 text-sky-900 border-sky-200/90',
    dot: 'bg-sky-500',
    card: 'bg-sky-50/60 border-sky-200/90 hover:border-sky-300',
    tag: 'text-sky-700',
    timeText: 'text-sky-700',
  },
  {
    chip: 'bg-violet-100/85 text-violet-900 border-violet-200/90',
    dot: 'bg-violet-500',
    card: 'bg-violet-50/60 border-violet-200/90 hover:border-violet-300',
    tag: 'text-violet-700',
    timeText: 'text-violet-700',
  },
  {
    chip: 'bg-emerald-100/85 text-emerald-900 border-emerald-200/90',
    dot: 'bg-emerald-500',
    card: 'bg-emerald-50/60 border-emerald-200/90 hover:border-emerald-300',
    tag: 'text-emerald-700',
    timeText: 'text-emerald-700',
  },
  {
    chip: 'bg-rose-100/85 text-rose-900 border-rose-200/90',
    dot: 'bg-rose-500',
    card: 'bg-rose-50/60 border-rose-200/90 hover:border-rose-300',
    tag: 'text-rose-700',
    timeText: 'text-rose-700',
  },
  {
    chip: 'bg-teal-100/85 text-teal-900 border-teal-200/90',
    dot: 'bg-teal-500',
    card: 'bg-teal-50/60 border-teal-200/90 hover:border-teal-300',
    tag: 'text-teal-700',
    timeText: 'text-teal-700',
  },
  {
    chip: 'bg-indigo-100/85 text-indigo-900 border-indigo-200/90',
    dot: 'bg-indigo-500',
    card: 'bg-indigo-50/60 border-indigo-200/90 hover:border-indigo-300',
    tag: 'text-indigo-700',
    timeText: 'text-indigo-700',
  },
];

const MANUAL_PALETTE: EventPalette = {
  chip: 'bg-amber-100/90 text-amber-950 border-amber-300/85',
  dot: 'bg-amber-500',
  card: 'bg-amber-50/75 border-amber-200/95 hover:border-amber-300',
  tag: 'text-amber-800',
  timeText: 'text-amber-800',
};

function getEventPalette(ev: CalendarRenderItem): EventPalette {
  if (ev.type === 'manual') return MANUAL_PALETTE;
  const seed = ev.colorKey || ev.title || 'anime';
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return ANIME_PALETTES[hash % ANIME_PALETTES.length];
}

export const CalendarModal: React.FC<CalendarModalProps> = ({
  open,
  onClose,
  animeList,
  seriesSources,
  calendarEvents,
  onSaveEvent,
  onDeleteEvent,
  onJumpAnime,
  notifEnabled,
  onToggleNotif,
  onToast,
}) => {
  const now = new Date();
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0..11
  const [selectedDate, setSelectedDate] = useState(formatDate(now));
  const [editingEv, setEditingEv] = useState<CalendarEvent | null>(null);

  const sourceMap = useMemo(() => new Map(seriesSources.map((s) => [s.id, s])), [seriesSources]);

  const { cells, eventMap, monthEventCount } = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
    const gridStart = addDays(firstOfMonth, -startOffset);
    const gridEnd = addDays(gridStart, 42);
    const startStr = formatDate(gridStart);
    const endStr = formatDate(gridEnd);
    const map = buildCalendarEventsForRange(animeList, calendarEvents, sourceMap, startStr, endStr);
    const list: Array<{
      dateStr: string;
      dayNum: number;
      monthNum: number;
      inMonth: boolean;
      isWeekend: boolean;
    }> = [];
    let monthTotal = 0;
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i);
      const dateStr = formatDate(d);
      const inMonth = d.getMonth() === viewMonth;
      const dow = d.getDay();
      if (inMonth) monthTotal += (map.get(dateStr) || []).length;
      list.push({
        dateStr,
        dayNum: d.getDate(),
        monthNum: d.getMonth() + 1,
        inMonth,
        isWeekend: dow === 0 || dow === 6,
      });
    }
    return { cells: list, eventMap: map, monthEventCount: monthTotal };
  }, [animeList, calendarEvents, sourceMap, viewYear, viewMonth]);

  if (!open) return null;

  const todayStr = formatDate(new Date());
  const dayEvents = eventMap.get(selectedDate) || [];
  const selectedIsToday = selectedDate === todayStr;
  const selectedWeekday = WEEKDAYS[parseLocalDateTime(selectedDate, '12:00').getDay()];

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const handleExportIcs = () => {
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//AnimeTrackerPro//CN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:追番养肥看板排期',
    ];
    const startWindow = formatDate(addDays(new Date(), -7));
    const endWindow = formatDate(addDays(new Date(), 60));

    animeList.forEach((item) => {
      if (isMediaOnlyFormat(item.mediaFormat)) return;
      const m = computeAnimeMetrics(item, sourceMap);
      (m.epSchedule || []).forEach((s) => {
        const dStr = formatDate(s.dateTime);
        if (dStr < startWindow || dStr > endWindow) return;
        const hm = formatHM(s.dateTime);
        const startDt = toIcsDate(dStr, hm);
        const endDt = toIcsDate(dStr, hm, 30);
        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${item.id}-ep${s.epNo}@animetracker`);
        lines.push(`DTSTART:${startDt}`);
        lines.push(`DTEND:${endDt}`);
        lines.push(`SUMMARY:${icsEscape(`${item.title} 第${s.epNo}集`)}`);
        lines.push(`DESCRIPTION:${icsEscape(`${item.seriesName || '追番'} · 状态：${item.status}`)}`);
        lines.push('END:VEVENT');
      });
    });

    calendarEvents.forEach((ev) => {
      if (!ev.date) return;
      const startDt = toIcsDate(ev.date, ev.time || '12:00');
      const endDt = toIcsDate(ev.date, ev.time || '12:00', 30);
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ev.id}@animetracker`);
      lines.push(`DTSTART:${startDt}`);
      lines.push(`DTEND:${endDt}`);
      lines.push(`SUMMARY:${icsEscape(`[${ev.kind}] ${ev.title}`)}`);
      if (ev.note) lines.push(`DESCRIPTION:${icsEscape(ev.note)}`);
      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    downloadTextFile(`追番日历_${todayStr}.ics`, lines.join('\r\n'));
    onToast('已导出 .ics 日历文件（含近60天更新排期与手动事件）');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-6xl h-[89vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with vibrant pastel gradient */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 bg-gradient-to-r from-sky-50/95 via-indigo-50/55 to-rose-50/80 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 via-orange-500 to-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
              <CalendarIcon className="w-4.5 h-4.5" />
            </span>
            <div>
              <h3 className="font-editorial text-lg font-bold text-slate-900 flex items-center gap-2">
                <span>追番日历与提醒排期</span>
                <span className="font-mono-num text-xs font-medium text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-md">
                  本月 {monthEventCount} 场
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                自动同步动画更新、特典档期与手动提醒，多彩区分系列
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onToggleNotif}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                notifEnabled
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-white/90 border-slate-200 text-slate-700 hover:border-sky-300 hover:bg-sky-50'
              }`}
            >
              {notifEnabled ? (
                <Bell className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-slate-400" />
              )}
              {notifEnabled ? '桌面提醒已开启' : '开启桌面提醒'}
            </button>

            <button
              type="button"
              onClick={handleExportIcs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/90 border border-slate-200 text-slate-700 rounded-lg hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-indigo-600" /> 导出 .ics 日历
            </button>

            <button
              type="button"
              onClick={() =>
                setEditingEv({
                  id: '',
                  date: selectedDate,
                  time: '20:00',
                  title: '',
                  note: '',
                  kind: '提醒',
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shadow-xs transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> 新增日程
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-white/80 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Calendar Grid + Day Detail Panel */}
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-[#fafbfe]">
          {/* Left: Month Calendar */}
          <div className="flex-1 flex flex-col overflow-hidden p-4 sm:p-5">
            {/* Month Controls */}
            <div className="flex items-center justify-between gap-3 mb-3.5 flex-wrap">
              <div className="inline-flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 rounded-lg text-slate-600 hover:bg-white hover:text-indigo-600 hover:shadow-xs transition-all"
                  title="上一月"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-editorial text-base font-bold text-slate-900 min-w-[116px] text-center font-mono-num px-2">
                  {viewYear} 年 {viewMonth + 1} 月
                </span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-1.5 rounded-lg text-slate-600 hover:bg-white hover:text-indigo-600 hover:shadow-xs transition-all"
                  title="下一月"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden md:flex items-center gap-2.5 text-[11px] text-slate-500 mr-1">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-[3px] bg-white border border-slate-300 shadow-2xs" />
                    本月
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-2.5 h-2.5 rounded-[3px] bg-slate-200/80 border border-dashed border-slate-400/80" />
                    邻月
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    今天
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-2 h-2 rounded-full bg-sky-500" />
                    番剧放送
                  </span>
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    手动日程
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    setViewYear(d.getFullYear());
                    setViewMonth(d.getMonth());
                    setSelectedDate(formatDate(d));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-50 border border-rose-200 text-rose-600 rounded-lg hover:bg-rose-500 hover:text-white hover:border-rose-500 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  回到今天
                </button>
              </div>
            </div>

            {/* Framed Calendar Grid Container */}
            <div className="flex-1 flex flex-col overflow-hidden rounded-2xl bg-slate-100/60 border border-slate-200/80 p-2">
              {/* Weekday Header */}
              <div className="grid grid-cols-7 text-center text-xs pb-2 pt-0.5 shrink-0">
                {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((d, i) => (
                  <div
                    key={d}
                    className={i >= 5 ? 'text-rose-500 font-semibold' : 'text-slate-600 font-medium'}
                  >
                    {d}
                  </div>
                ))}
              </div>

              {/* 6x7 Month Cells */}
              <div className="flex-1 grid grid-cols-7 grid-rows-6 gap-1.5 overflow-hidden">
                {cells.map((cell) => {
                  const evs = eventMap.get(cell.dateStr) || [];
                  const isToday = cell.dateStr === todayStr;
                  const isSelected = cell.dateStr === selectedDate;
                  const isFirstOfMonth = cell.inMonth && cell.dayNum === 1;

                  let cellStyle = '';
                  if (cell.inMonth) {
                    cellStyle = cell.isWeekend
                      ? 'border border-rose-200/75 bg-gradient-to-b from-rose-50/45 to-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-rose-300 hover:from-rose-50/70'
                      : 'border border-slate-200/95 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-sky-300 hover:bg-sky-50/25';
                  } else {
                    cellStyle =
                      'border border-dashed border-slate-300/75 bg-slate-100/80 bg-[repeating-linear-gradient(-45deg,transparent,transparent_6px,rgba(148,163,184,0.07)_6px,rgba(148,163,184,0.07)_12px)] hover:bg-slate-100 hover:border-slate-300';
                  }

                  if (isToday && isSelected) {
                    cellStyle =
                      'border-2 border-rose-500 bg-gradient-to-br from-rose-50 via-orange-50/75 to-amber-50/50 ring-2 ring-indigo-500/75 ring-offset-1 shadow-sm';
                  } else if (isToday) {
                    cellStyle =
                      'border-2 border-rose-400 bg-gradient-to-br from-rose-50/95 via-orange-50/60 to-amber-50/40 shadow-[0_2px_10px_rgba(244,63,94,0.12)] hover:border-rose-500';
                  } else if (isSelected) {
                    cellStyle = cell.inMonth
                      ? 'border-2 border-indigo-500 bg-indigo-50/60 shadow-xs'
                      : 'border-2 border-dashed border-indigo-400 bg-indigo-50/40 shadow-xs';
                  }

                  return (
                    <div
                      key={cell.dateStr}
                      onClick={() => setSelectedDate(cell.dateStr)}
                      className={`rounded-xl p-1.5 flex flex-col cursor-pointer transition-all overflow-hidden ${cellStyle}`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-mono-num mb-1 shrink-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={
                              isToday
                                ? 'w-5 h-5 rounded-full bg-gradient-to-br from-rose-500 to-orange-500 text-white font-bold inline-flex items-center justify-center shadow-xs shrink-0'
                                : isSelected
                                ? 'w-5 h-5 rounded-full bg-indigo-600 text-white font-bold inline-flex items-center justify-center shrink-0'
                                : !cell.inMonth
                                ? 'text-slate-400 font-normal pl-0.5 tabular-nums'
                                : isFirstOfMonth
                                ? 'text-indigo-700 font-bold pl-0.5 tabular-nums'
                                : cell.isWeekend
                                ? 'text-rose-600 font-semibold pl-0.5 tabular-nums'
                                : 'text-slate-800 font-semibold pl-0.5 tabular-nums'
                            }
                          >
                            {!cell.inMonth && !isToday && !isSelected
                              ? `${cell.monthNum}/${cell.dayNum}`
                              : cell.dayNum}
                          </span>
                          {isToday && (
                            <span className="text-[10px] font-sans font-bold text-rose-600 bg-rose-100/95 px-1.5 py-0.5 rounded-md leading-none whitespace-nowrap">
                              今天
                            </span>
                          )}
                          {!cell.inMonth && (isToday || isSelected) && (
                            <span className="text-[10px] font-sans font-medium text-slate-500 bg-white/80 px-1 py-0.5 rounded leading-none whitespace-nowrap">
                              {cell.monthNum}月
                            </span>
                          )}
                          {isFirstOfMonth && !isToday && (
                            <span className="text-[10px] font-sans font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded leading-none whitespace-nowrap">
                              {cell.monthNum}月
                            </span>
                          )}
                        </div>
                        {evs.length > 0 && (
                          <span
                            className={`text-[10px] font-semibold px-1.5 rounded-md leading-4 shrink-0 tabular-nums ${
                              isToday
                                ? 'bg-rose-500/15 text-rose-700'
                                : isSelected
                                ? 'bg-indigo-500/15 text-indigo-700'
                                : cell.inMonth
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-slate-200/70 text-slate-400'
                            }`}
                          >
                            {evs.length}
                          </span>
                        )}
                      </div>

                      <div className={`space-y-1 overflow-hidden ${!cell.inMonth ? 'opacity-60 saturate-50' : ''}`}>
                        {evs.slice(0, 3).map((ev, idx) => {
                          const pal = getEventPalette(ev);
                          return (
                            <div
                              key={idx}
                              className={`text-[10px] leading-tight truncate px-1.5 py-0.5 rounded-md border flex items-center gap-1 ${pal.chip}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pal.dot}`} />
                              <span className="truncate font-medium">
                                {ev.time ? `${ev.time} ` : ''}
                                {ev.title}
                              </span>
                            </div>
                          );
                        })}
                        {evs.length > 3 && (
                          <div
                            className={`text-[10px] font-medium px-1 ${
                              cell.inMonth ? 'text-indigo-600' : 'text-slate-400'
                            }`}
                          >
                            +{evs.length - 3} 项更多
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Day Detail Panel */}
          <div className="w-full lg:w-[340px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200/80 bg-white p-5 flex flex-col overflow-hidden">
            <div
              className={`rounded-xl p-3.5 border flex items-center justify-between gap-2 ${
                selectedIsToday
                  ? 'bg-gradient-to-r from-rose-50 via-orange-50/70 to-amber-50/60 border-rose-200'
                  : 'bg-slate-50/80 border-slate-200/80'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-sm font-bold text-slate-900">{selectedDate}</span>
                  <span className="text-xs font-medium text-slate-500">星期{selectedWeekday}</span>
                  {selectedIsToday && (
                    <span className="text-[10px] font-bold text-white bg-gradient-to-r from-rose-500 to-orange-500 px-1.5 py-0.5 rounded-md">
                      今天
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono-num">
                  当日共 <span className="font-semibold text-slate-800">{dayEvents.length}</span> 项排期与事件
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setEditingEv({
                    id: '',
                    date: selectedDate,
                    time: '20:00',
                    title: '',
                    note: '',
                    kind: '提醒',
                  })
                }
                className={`px-2.5 py-1.5 text-xs font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  selectedIsToday
                    ? 'bg-rose-500 hover:bg-rose-600'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                + 记一笔
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-3.5 space-y-2.5">
              {dayEvents.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2.5">
                  <p className="text-xs text-slate-400">这一天还没有追番更新或提醒安排</p>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingEv({
                        id: '',
                        date: selectedDate,
                        time: '20:00',
                        title: '',
                        note: '',
                        kind: '提醒',
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-600 hover:text-white transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加当日提醒
                  </button>
                </div>
              ) : (
                dayEvents.map((ev, idx) => {
                  const pal = getEventPalette(ev);
                  return (
                    <div
                      key={idx}
                      className={`border rounded-xl p-3 space-y-1.5 text-xs transition-colors ${pal.card}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${pal.dot}`} />
                          <div className="font-semibold text-slate-900 leading-snug">{ev.title}</div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-mono-num font-medium shrink-0 ${pal.timeText}`}
                        >
                          <Clock className="w-3 h-3 opacity-70" />
                          {ev.time || '全天'}
                        </span>
                      </div>

                      <div className="pl-4 text-[11px] text-slate-600 flex items-center gap-1.5 flex-wrap">
                        <span className={`font-semibold ${pal.tag}`}>{ev.kind}</span>
                        {ev.label && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span>{ev.label}</span>
                          </>
                        )}
                      </div>

                      <div className="pt-1 flex items-center justify-end gap-2">
                        {ev.type === 'auto' && ev.animeId && (
                          <button
                            type="button"
                            onClick={() => {
                              onJumpAnime(ev.animeId!);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-indigo-700 bg-white/90 border border-indigo-200/80 rounded-md hover:bg-indigo-600 hover:text-white transition-colors"
                          >
                            在看板中查看 <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                        {ev.type === 'manual' && ev.eventId && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const found = calendarEvents.find((x) => x.id === ev.eventId);
                                if (found) setEditingEv({ ...found });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white/90 border border-slate-200 rounded-md hover:border-indigo-300 hover:text-indigo-700 transition-colors"
                            >
                              <Pencil className="w-3 h-3" /> 编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteEvent(ev.eventId!)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 bg-white/90 border border-rose-200 rounded-md hover:bg-rose-600 hover:text-white transition-colors"
                            >
                              <Trash2 className="w-3 h-3" /> 删除
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Manual Event Sub-Modal */}
        {editingEv && (
          <div
            className="fixed inset-0 z-[60] bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => setEditingEv(null)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                if (!editingEv.title.trim() || !editingEv.date) {
                  onToast('请填写事件标题与日期');
                  return;
                }
                onSaveEvent({
                  ...editingEv,
                  id: editingEv.id || `cev-${Date.now()}`,
                  title: editingEv.title.trim(),
                  note: editingEv.note.trim(),
                });
                setSelectedDate(editingEv.date);
                setEditingEv(null);
              }}
              className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 bg-gradient-to-r from-amber-50/80 to-rose-50/60 flex items-center justify-between">
                <h4 className="font-semibold text-sm text-slate-900">
                  {editingEv.id ? '编辑日历日程' : '新增日历日程'}
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingEv(null)}
                  className="p-1 text-slate-400 hover:text-slate-900 rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-600 font-medium">日期</span>
                    <input
                      type="date"
                      required
                      value={editingEv.date}
                      onChange={(e) => setEditingEv({ ...editingEv, date: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600 font-medium">时间（可选）</span>
                    <input
                      type="time"
                      value={editingEv.time}
                      onChange={(e) => setEditingEv({ ...editingEv, time: e.target.value })}
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-slate-600 font-medium">类型</span>
                  <select
                    value={editingEv.kind}
                    onChange={(e) => setEditingEv({ ...editingEv, kind: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  >
                    {EVENT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-600 font-medium">事件标题</span>
                  <input
                    type="text"
                    required
                    value={editingEv.title}
                    onChange={(e) => setEditingEv({ ...editingEv, title: e.target.value })}
                    placeholder="如：新约 第10卷 发售 / 某某动画定档发布会"
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg focus:outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-600 font-medium">备注</span>
                  <textarea
                    rows={2}
                    value={editingEv.note}
                    onChange={(e) => setEditingEv({ ...editingEv, note: e.target.value })}
                    placeholder="补充说明…"
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg resize-y focus:outline-none focus:border-indigo-400"
                  />
                </label>
              </div>
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
                {editingEv.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteEvent(editingEv.id);
                      setEditingEv(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> 删除
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingEv(null)}
                    className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
                  >
                    保存
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
