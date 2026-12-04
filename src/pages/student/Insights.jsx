import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toLocalDateStr } from '../../lib/date.js';
import {
  weekRange, minutesByCategory, dailyMinutes, computeStreak, pendingObjective,
  subjectBreakdown, calibration, headlineInsight, OBJECTIVE_STEPS,
} from '../../lib/studentStats.js';
import { SUBJECTIVE_STEPS } from '../../lib/rating.js';
import { useStudentData, openLogSheet, fmtHM, fmtDuration } from '../../lib/useStudentData.js';
import '../../styles/student-home.css';

const HEAT_WEEKS_MAX = 26;   // 热力图最长 26 周（约一个学期）
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const VERDICT_CLASS = { 一致: 'ok', 偏乐观: 'warn', 偏保守: 'flat' };

function addDays(str, n) {
  const [y, m, d] = str.split('-').map(Number);
  return toLocalDateStr(new Date(y, m - 1, d + n));
}
function daysBetweenStr(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}
function mondayIndex(str) {
  const [y, m, d] = str.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}
function nearest(steps, v) {
  return steps.reduce((best, s) => (Math.abs(s.value - v) < Math.abs(best.value - v) ? s : best), steps[0]);
}
function dayLabel(str) {
  const [, m, d] = str.split('-').map(Number);
  return `${m}月${d}日`;
}

// 分数可以不填（只记等第）：null / '' 都不算有分数，避免被当成 0 分
function hasScore(e) {
  return e.score !== null && e.score !== undefined && e.score !== '' && Number.isFinite(Number(e.score));
}

function buildActivity(sessions, todayStr, restDates) {
  const first = sessions
    .filter((session) => !session.deleted_at)
    .map((session) => (session.date || session.session_date)?.slice(0, 10))
    .filter((date) => date && date <= todayStr)
    .sort()[0];
  if (!first) return [];

  const cutoff = addDays(weekRange(todayStr).start, -(HEAT_WEEKS_MAX - 1) * 7);
  const days = dailyMinutes(sessions, first > cutoff ? first : cutoff, todayStr);
  const max = Math.max(1, ...days.map(({ minutes }) => minutes));
  const rest = new Set(restDates);
  return days.map((day) => ({
    ...day,
    level: day.minutes > 0 ? Math.ceil((day.minutes / max) * 4) : 0,
    rest: day.minutes === 0 && rest.has(day.date),
  }));
}

function activityValue(day) {
  if (day.minutes > 0) return fmtDuration(day.minutes);
  return day.rest ? '休息日' : '无记录';
}

function ActivityCalendar({ days, today }) {
  const [pickedDate, setPickedDate] = useState(null);
  const selected = days.find((day) => day.date === pickedDate) ?? days[days.length - 1];
  const month = selected.date.slice(0, 7);
  const firstDate = days[0].date;
  const [year, monthNumber] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const nextMonth = toLocalDateStr(new Date(year, monthNumber, 1));
  const previousDay = addDays(monthStart, -1);
  const hasPrevious = previousDay >= firstDate;
  const hasNext = nextMonth <= today;
  const monthDates = Array.from({ length: daysBetweenStr(monthStart, nextMonth) }, (_, index) => addDays(monthStart, index));
  const byDate = new Map(days.map((day) => [day.date, day]));

  return (
    <div className="sh-activity">
      <div className="sh-activity-nav">
        <h3>{year}年{monthNumber}月</h3>
        <div className="sh-activity-controls">
          <button type="button" aria-label="上个月" aria-disabled={!hasPrevious}
            onClick={() => hasPrevious && setPickedDate(previousDay)}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button type="button" aria-label="下个月" aria-disabled={!hasNext}
            onClick={() => hasNext && setPickedDate(nextMonth.slice(0, 7) === today.slice(0, 7) ? today : nextMonth)}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="sh-activity-days" role="group" aria-label={`${year}年${monthNumber}月学习记录`}>
        {WEEKDAYS.map((weekday) => <span className="sh-activity-weekday" key={weekday}>周{weekday}</span>)}
        {monthDates.map((date, index) => {
          const day = byDate.get(date);
          const position = index === 0 ? { gridColumnStart: mondayIndex(date) + 1 } : undefined;
          const number = index + 1;
          if (!day) return <span key={date} className="sh-activity-unavailable" style={position} aria-hidden="true">{number}</span>;
          const dateName = date === today ? `今天，${dayLabel(date)}` : dayLabel(date);
          return (
            <button key={date} type="button" className="sh-activity-day" style={position}
              aria-label={`${dateName}，${activityValue(day)}`} aria-current={date === today ? 'date' : undefined}
              aria-pressed={date === selected.date} onClick={() => setPickedDate(date)}>
              <time dateTime={date}>{number}</time>
              {day.level > 0 && <span className={`sh-activity-dot l${day.level}`} aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <div className="sh-activity-summary">
        <div className="sh-activity-detail" role="status">
          <time dateTime={selected.date}>{selected.date === today ? '今天 · ' : ''}{dayLabel(selected.date)} · 周{WEEKDAYS[mondayIndex(selected.date)]}</time>
          <strong>{activityValue(selected)}</strong>
        </div>
        <div className="sh-activity-legend" aria-label="圆点越深，学习时长越长">
          <span>学习时长</span>
          <span aria-hidden="true">少</span>
          {[1, 2, 3, 4].map((level) => <span key={level} className={`sh-activity-dot l${level}`} aria-hidden="true" />)}
          <span aria-hidden="true">多</span>
        </div>
      </div>
    </div>
  );
}

function Sparkline({ points }) {
  if (points.length < 2) return null;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const xy = points.map((p, i) => [
    (i / (points.length - 1)) * 256 + 2,
    52 - ((p - min) / span) * 44 - 2,
  ]);
  const last = xy[xy.length - 1];
  return (
    <svg className="sh-spark" viewBox="0 0 260 56" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={xy.map((p) => p.join(',')).join(' ')} />
      <circle cx={last[0]} cy={last[1]} r="3" />
    </svg>
  );
}

function PageState({ loading, error, onRetry }) {
  if (loading) {
    return (
      <div className="sh-page" aria-busy="true" aria-label="正在加载">
        <div className="sh-skel" /><div className="sh-skel" />
      </div>
    );
  }
  return (
    <div className="sh-page">
      <div className="sh-card sh-state" role="alert">
        <b>没能加载你的记录</b>
        请检查网络后重试。
        <div><button type="button" className="sh-link" onClick={onRetry}>重试</button></div>
      </div>
    </div>
  );
}

export default function Insights({ today: todayProp } = {}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const {
    loading, error, reload, sessions, exams, examCourses, today, historyReady, windowStart,
  } = useStudentData({ today: todayProp });
  const todayStr = toLocalDateStr(today);

  const view = useMemo(() => {
    const week = weekRange(todayStr);
    const cat = minutesByCategory(sessions, week);
    const streak = computeStreak(sessions, todayStr);
    const daysIn = mondayIndex(todayStr) + 1;
    const courseExams = examCourses
      .map((c) => {
        const rows = exams
          .filter((e) => e.course_id === c.id && (hasScore(e) || e.grade_label))
          .sort((a, b) => String(a.exam_date).localeCompare(String(b.exam_date)));
        return { course: c, rows };
      })
      .filter((x) => x.rows.length > 0);
    return {
      cat, streak, daysIn,
      avg: Math.round(cat.total / daysIn),
      pending: pendingObjective(sessions).length,
      headline: headlineInsight(sessions, todayStr),
      activity: buildActivity(sessions, todayStr, streak.restDates),
      subjects: subjectBreakdown(sessions, week),
      calib: calibration(sessions, { weeks: 4, today: todayStr }),
      courseExams,
    };
  }, [sessions, exams, examCourses, todayStr]);

  if (loading || error) return <PageState loading={loading} error={error} onRetry={reload} />;

  const { cat, streak, daysIn, avg, pending, headline, activity, subjects, calib, courseExams } = view;
  // 更早的历史还在后台补：学习日历（从第一条记录起算）与连续天数要等补齐才准，先放骨架 / 占位
  const historyPending = !historyReady;
  const streakUnsure = historyPending && windowStart != null && streak.current > 0
    && streak.current >= daysBetweenStr(windowStart, todayStr) - 1;
  const maxSubject = Math.max(1, ...subjects.map((s) => s.total));

  return (
    <div className="sh-page">
      <header>
        <p className="sh-eyebrow">本周 {dayLabel(weekRange(todayStr).start)}–{dayLabel(weekRange(todayStr).end)}</p>
        <h1 className="sh-h1">洞察</h1>
      </header>

      <div className="sh-grid two">
        <section className="sh-card" aria-label="本周重点">
          <p className="sh-eyebrow">本周重点</p>
          <p className="sh-ins">{headline.title}</p>
          <p className="sh-note" style={{ marginTop: 6 }}>{headline.detail}</p>
          {headline.action && (
            <button
              type="button" className="sh-link" style={{ marginTop: 10 }}
              onClick={() => openLogSheet(navigate, headline.action.log || {}, pathname)}
            >
              {headline.action.label} ›
            </button>
          )}
        </section>

        <section className="sh-card sh-stats" aria-label="统计">
          <div className="sh-stat"><span className="sh-note">本周总时长</span><b>{fmtHM(cat.total)}</b></div>
          <div className="sh-stat"><span className="sh-note">日均（本周 {daysIn} 天）</span><b>{avg}′</b></div>
          <div className="sh-stat streak"><span className="sh-note">连续记录</span><b>{streakUnsure ? '…' : `${streak.current} 天`}</b></div>
          <div className="sh-stat">
            <span className="sh-note">待补填</span>
            <b>{pending > 0 ? <Link to="/records?tab=pending">{pending}</Link> : 0}</b>
          </div>
        </section>
      </div>

      <section className="sh-card" aria-label="学习日历" aria-busy={historyPending || undefined}>
        <h2 className="sh-h2">学习日历</h2>
        {historyPending && <div className="sh-skel" />}
        {!historyPending && (activity.length
          ? <ActivityCalendar days={activity} today={todayStr} />
          : <p className="sh-empty">记下第一条后，这里会出现你的学习日历。</p>)}
      </section>

      <div className="sh-grid two">
        <section className="sh-card" aria-label="科目分布">
          <h2 className="sh-h2">科目分布 <small>本周</small></h2>
          {subjects.length === 0 ? (
            <p className="sh-empty">本周还没有记录，记一次就会出现在这里。</p>
          ) : (
            <>
              {subjects.map((s) => (
                <div className="sh-subj" key={s.course}>
                  <span className="name">{s.course}</span>
                  <div className="sh-stack" style={{ width: `${Math.max(8, (s.total / maxSubject) * 100)}%` }}>
                    <i className="d-study" style={{ flex: s.study }} />
                    <i className="d-review" style={{ flex: s.review }} />
                    <i className="d-practice" style={{ flex: s.practice }} />
                  </div>
                  <span className="tot">{fmtDuration(s.total)}</span>
                </div>
              ))}
              <div className="sh-legend">
                <span><i className="sh-dot d-study" />学习</span>
                <span><i className="sh-dot d-review" />复习</span>
                <span><i className="sh-dot d-practice" />练习</span>
              </div>
            </>
          )}
        </section>

        <section className="sh-card" aria-label="自评与实测">
          <h2 className="sh-h2">自评 vs 实测 <small>练习，近 4 周</small></h2>
          {calib.length === 0 ? (
            <p className="sh-empty">补上练习的客观评价后，这里会对比你的自评和实测等第。</p>
          ) : (
            <div className="sh-list">
              {calib.map((c) => {
                const self = nearest(SUBJECTIVE_STEPS, 20 + c.avgSelf * 80).label;
                const grade = OBJECTIVE_STEPS[Math.round(c.avgGrade * 12)].label;
                return (
                  <div className="sh-li" key={c.course}>
                    <div className="t">
                      <b>{c.course}</b>
                      <span>自评 {self} · 实测平均 {grade} · {c.n} 次</span>
                    </div>
                    <span className={`sh-tag ${VERDICT_CLASS[c.verdict]}`}><i className="sh-dot" />{c.verdict}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="sh-card" aria-label="考试趋势">
        <h2 className="sh-h2">考试趋势 <small>校内课程</small></h2>
        {courseExams.length === 0 ? (
          <p className="sh-empty">还没有考试成绩。在记录里录入后，这里会显示每门校内课程的走势。</p>
        ) : (
          courseExams.map(({ course, rows }) => {
            const latest = rows[rows.length - 1];
            const scored = rows.filter(hasScore);
            return (
              <div className="sh-exam" key={course.id}>
                <div className="sh-exam-head">
                  <div>
                    <b>{course.name}</b>
                    <p className="sh-note">{rows.length} 次考试 · 最近 {dayLabel(String(latest.exam_date).slice(0, 10))}</p>
                  </div>
                  <div className="sh-exam-score">
                    {hasScore(latest) ? Number(latest.score) : latest.grade_label}
                    {hasScore(latest) && latest.grade_label && <small>{latest.grade_label}</small>}
                  </div>
                </div>
                <Sparkline points={scored.map((r) => Number(r.score))} />
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
