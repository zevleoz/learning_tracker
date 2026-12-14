import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock } from 'lucide-react';
import { listUpcomingMeetings, updateE4Student } from '../../lib/e4Store.js';
import {
  daysUntil,
  groupStudents,
  filterByScope,
  reportActionFor,
  formatMeetingRange,
} from '../../lib/e4Todos.js';
import { useAuth } from '../../lib/useAuth.js';
import ScopeSwitch, { useE4Scope } from '../../components/e4/ScopeSwitch.jsx';
import Y4LinkModal from '../../components/e4/Y4LinkModal.jsx';
import { toast } from '../../lib/toast.js';
import { Button } from '@/components/ui/button.jsx';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog.jsx';
import { DatePicker } from '@/components/ui/date-picker.jsx';
import { useDayKey } from '../../lib/e4DayKey.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ScheduleDialog({ item, onClose, onSaved }) {
  const [type, setType] = useState('first');
  const [dateRange, setDateRange] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setType(item?.next_meeting_type === 'progress' ? 'progress' : 'first');
    // 档案双列拼回范围串：仅起点时用 'start'（无波浪线，parseRangeValue 也能识别）
    const start = item?.next_meeting_date || '';
    const end = item?.next_meeting_end_date || '';
    setDateRange(start ? (end ? `${start}~${end}` : start) : '');
  }, [item]);

  async function save() {
    setSaving(true);
    try {
      // 拆成两列写回：仅起点时结束日为 null
      const [rawStart, rawEnd] = String(dateRange || '').split('~');
      const start = DATE_RE.test(rawStart || '') ? rawStart : null;
      const end = DATE_RE.test(rawEnd || '') ? rawEnd : null;
      await updateE4Student(item.id, {
        next_meeting_type: type,
        next_meeting_date: start,
        next_meeting_end_date: end,
      });
      toast('下次会议已更新', { kind: 'success' });
      onSaved();
      onClose();
    } catch (err) {
      toast(err.message || '保存失败', { kind: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const typeBtn = (value, label) => (
    <button
      type="button"
      onClick={() => setType(value)}
      className={`flex-1 rounded-md border px-3 py-2 text-[13px] font-medium transition-colors ${
        type === value
          ? 'border-[var(--e4-accent)] bg-[var(--e4-accent-dim)] text-[var(--e4-accent-strong)]'
          : 'border-[var(--e4-line-2)] text-[var(--e4-ink-2)] hover:bg-[var(--e4-bg-3)]'
      }`}
    >
      {label}
    </button>
  );

  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onClose={onClose}
        className="border-[var(--e4-line-2)] bg-[var(--e4-bg-2)] text-[var(--e4-ink)]"
      >
        <DialogHeader>
          <DialogTitle>安排下次会议 · {item?.display_name}</DialogTitle>
          <DialogDescription className="text-[var(--e4-ink-3)]">
            选择会议类型和日期；已服务过的学生可以直接安排进程中复盘
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div>
            <div className="mb-1.5 text-[12.5px] text-[var(--e4-ink-2)]">会议类型</div>
            <div className="flex gap-2">
              {typeBtn('first', '首次会议')}
              {typeBtn('progress', '进程中复盘')}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[12.5px] text-[var(--e4-ink-2)]">日期范围</div>
            <DatePicker
              range
              value={dateRange}
              onChange={setDateRange}
              placeholder="选择日期范围（留空 = 待安排）"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving} className="text-[var(--e4-ink-2)]">
            取消
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MeetingCard({ item, hot, onWriteReport, onSchedule }) {
  const diff = daysUntil(item.next_meeting_date);
  const overdue = diff !== null && diff < 0;
  // 待写报告组：主操作按会议类型给出（首次会议记录报告 / 过程中报告）
  const nav = useNavigate();
  const action = reportActionFor(item);
  const base = '/e4/students/' + item.id;
  const progress = item.next_meeting_type === 'progress';

  const ready = !!item.latest_prep_id;
  const date = item.next_meeting_date;
  const dated = date && (!overdue || hot);
  const title = dated ? formatMeetingRange(date, item.next_meeting_end_date) : '待安排';
  const detail = hot ? Math.abs(diff) + ' 天前' : diff === 0 ? '今天' : dated ? diff + ' 天后' : '暂无日期';
  const goPrep = () =>
    ready
      ? nav('/e4/prep/' + item.latest_prep_id)
      : item.y4_report_id
        ? nav(base + '/new-prep')
        : onWriteReport({ ...action, linkRequired: true, path: base + '/new-prep' });
  const goReport = () =>
    progress && !item.tracker_profile_id && !item.draft_progress_id ? nav(base) : onWriteReport(action);
  const draft = progress ? item.draft_progress_id : item.draft_first_id;
  const prep = !progress && !draft && !hot;
  const needsTracker = progress && !draft && !item.tracker_profile_id;
  const needY4 = prep ? !ready && !item.y4_report_id : action.linkRequired;
  const label = draft
    ? progress
      ? '续写过程报告'
      : '续写首次报告'
    : needsTracker
      ? '去档案关联'
      : needY4
        ? '关联 Y4 测评'
        : prep
          ? ready
            ? '打开会前准备'
            : '生成会前准备'
          : progress
            ? '写过程报告'
            : '写首次报告';
  const status = draft
    ? '有未完成草稿'
    : needsTracker
      ? '待关联一表人才'
      : needY4
        ? prep
          ? '关联后做会前准备'
          : '关联后写首次报告'
        : progress
          ? '共 ' + item.touch_count + ' 份报告'
          : hot
            ? '待写首次报告'
            : ready
              ? '已有会前准备'
              : '尚未准备';
  return (
    <div className={'agendaRow ' + (hot ? 'past' : '')}>
      <div className="when">
        <b>{title}</b>
        <span className={diff === 0 || !dated ? 'normalOnly' : ''}>{detail}</span>
      </div>
      <button className="e4-agenda-student" title="打开学生档案" onClick={() => nav(base)}>
        <span>
          <b>
            {item.display_name} <small>↗</small>
          </b>
          <em>{[item.grade, item.school].filter(Boolean).join(' · ')}</em>
        </span>
      </button>
      <div className="e4-agenda-purpose">
        <b>{progress ? '进程复盘' : '首次会议'}</b>
        <span>{status}</span>
      </div>
      <div className="rowTools">
        <button className="mainAct" onClick={prep ? goPrep : goReport}>
          {label}
        </button>
        <button className="reschedule" onClick={onSchedule}>
          <CalendarClock size={15} />
          {dated ? '改期' : '安排'}
        </button>
      </div>
    </div>
  );
}

export default function E4TodosPage() {
  const nav = useNavigate();
  const { profile } = useAuth();
  const [scope, setScope] = useE4Scope();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [scheduleTarget, setScheduleTarget] = useState(null);
  const [period, setPeriod] = useState('all');
  const [linkTarget, setLinkTarget] = useState(null);

  function load() {
    listUpcomingMeetings()
      .then((rows) => {
        setItems(rows);
        setError('');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  const visible = useMemo(
    () => (items ? filterByScope(items, scope, profile?.id) : null),
    [items, scope, profile?.id],
  );
  // 过了零点后重新分组（daysUntil 读当前时间，需要有东西触发重算）
  const dayKey = useDayKey();
  const grouped = useMemo(() => groupStudents(visible), [visible, dayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function openReportAction(student, action) {
    if (action.linkRequired) setLinkTarget({ student, path: action.path });
    else nav(action.path);
  }

  return (
    <div className="e4-page agendaPage">
      <div className="e4-page-head">
        <div>
          {
            <div className="dateLine">
              {new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
            </div>
          }
          <h1 className="e4-page-title">待办事项</h1>
        </div>
        <div className="e4-action-group">
          <ScopeSwitch value={scope} onChange={setScope} />
          <button className="e4-btn-primary" onClick={() => nav('/e4/new')}>
            ＋ 新建 E4 学生
          </button>
        </div>
      </div>

      {error && <div className="e4-inline-error">{error}</div>}

      {items === null && !error && (
        <div className="e4-agenda-list">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-[168px] animate-pulse rounded-xl border border-[var(--e4-line)] bg-[var(--e4-bg-2)]"
            />
          ))}
        </div>
      )}

      {visible && visible.length === 0 && (
        <div className="e4-empty">
          <p>{scope === 'mine' && items.length > 0 ? '你名下暂无待办会议' : '暂无待办会议'}</p>
          <span>
            {scope === 'mine' && items.length > 0
              ? '学生的负责导师不是你；切换到「全部」可查看所有学生'
              : '新建 E4 学生或生成报告后，下次会议会出现在这里'}
          </span>
        </div>
      )}

      {visible && (
        <div className="agendaBar">
          {[
            ['all', '全部'],
            ['report', '待写报告'],
            ['today', '今天'],
            ['week', '未来 7 天'],
            ['later', '之后'],
            ['unscheduled', '待安排'],
          ].map(([key, label]) => (
            <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>
              {label}
              <span>
                {key === 'all' ? visible.length : grouped.find((g) => g.key === key)?.rows.length || 0}
              </span>
            </button>
          ))}
        </div>
      )}
      {visible?.length > 0 && period !== 'all' && !grouped.some((g) => g.key === period) && (
        <div className="e4-empty">
          这一组暂无事项。
          <button className="lineAct" onClick={() => setPeriod('all')}>
            查看全部
          </button>
        </div>
      )}
      <div className="e4-agenda-groups">
        {grouped
          .filter((g) => period === 'all' || period === g.key)
          .map((group) => (
            <section data-period={group.key} key={group.key} className="mb-7">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-[13px] font-semibold tracking-wide text-[var(--e4-ink-2)]">
                  {group.title}
                </h2>
                <span className="text-[12px] text-[var(--e4-ink-3)]">{group.rows.length}</span>
                <div className="h-px flex-1 bg-[var(--e4-line)]" />
              </div>
              <div className="e4-agenda-list">
                {group.rows.map((item) => (
                  <MeetingCard
                    key={item.id}
                    item={item}
                    hot={group.key === 'report'}
                    onWriteReport={(action) => openReportAction(item, action)}
                    onSchedule={() => setScheduleTarget(item)}
                  />
                ))}
              </div>
            </section>
          ))}
      </div>
      <ScheduleDialog item={scheduleTarget} onClose={() => setScheduleTarget(null)} onSaved={load} />
      {linkTarget && (
        <Y4LinkModal
          open
          student={linkTarget.student}
          onClose={() => setLinkTarget(null)}
          onSaved={(association) => {
            if (association.y4_report_id) nav(linkTarget.path);
            else load();
          }}
        />
      )}
    </div>
  );
}
