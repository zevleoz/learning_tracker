import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { listE4Students, listLatestReportDates, setE4StudentArchived } from '../../lib/e4Store.js';
import { filterByScope, meetingCell } from '../../lib/e4Todos.js';
import { useAuth } from '../../lib/useAuth.js';
import ScopeSwitch, { useE4Scope } from '../../components/e4/ScopeSwitch.jsx';
import { toast } from '../../lib/toast.js';
import { useDayKey } from '../../lib/e4DayKey.js';

function IconPlus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function IconChevron() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function IconSort({ asc }) {
  return (
    <svg
      className="e4-th-arrow"
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: asc ? 'rotate(180deg)' : 'none' }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function SkeletonRows() {
  const bars = [
    [92, 38, 88, 120, 72],
    [76, 44, 104, 96, 64],
    [104, 36, 80, 128, 80],
    [84, 40, 96, 112, 68],
    [96, 42, 112, 104, 76],
  ];
  return (
    <>
      {bars.map((w, i) => (
        <tr key={i} className="e4-table-row" aria-hidden="true">
          <td>
            <div className="e4-table-student">
              <span className="e4-skeleton" style={{ width: 28, height: 28, borderRadius: 7 }} />
              <span className="e4-skeleton" style={{ width: w[0], height: 12 }} />
            </div>
          </td>
          <td><span className="e4-skeleton" style={{ width: w[1], height: 11 }} /></td>
          <td className="max-[1180px]:!hidden"><span className="e4-skeleton" style={{ width: w[2], height: 11 }} /></td>
          <td><span className="e4-skeleton" style={{ width: w[3], height: 11 }} /></td>
          <td><span className="e4-skeleton" style={{ width: w[4], height: 11 }} /></td>
          <td><span className="e4-skeleton" style={{ width: w[1] + 20, height: 11 }} /></td>
          <td />
        </tr>
      ))}
    </>
  );
}

function SortableTh({ label, className, col, sort, onSort }) {
  const active = sort.key === col;
  return (
    <th className={`${className || ''} ${active ? 'is-sorted' : ''}`}>
      <button
        type="button"
        className="e4-th-btn"
        onClick={() => onSort(col)}
        aria-label={`按${label}排序`}
      >
        {label}
        <IconSort asc={active && sort.dir === 'asc'} />
      </button>
    </th>
  );
}

// 下次会议列：今天 / 待写报告 用琥珀色，其余为「10/28 首次」或「待安排」
function MeetingCell({ cell }) {
  if (cell.kind === 'none') return <span className="e4-table-cell-muted">待安排</span>;
  const hot = cell.kind === 'today' || cell.kind === 'due';
  return (
    <span className="inline-flex items-baseline gap-1.5 text-[12.5px]">
      <span
        className={hot
          ? 'font-semibold text-amber-500 [body.e4-light_&]:text-amber-700'
          : 'text-[var(--e4-ink)]'}
      >
        {cell.text}
      </span>
      <span className="text-[11.5px] text-[var(--e4-ink-3)]">{cell.type}</span>
    </span>
  );
}

function LinkState({ linked, primary, secondary }) {
  return (
    <span className={`e4-link-state ${linked ? 'is-on' : 'is-off'}`}>
      <span className="e4-link-dot" />
      <span className="e4-link-text">
        {linked ? primary || '已关联' : '未关联'}
        {linked && secondary && <em>{secondary}</em>}
      </span>
    </span>
  );
}

export default function E4StudentListPage() {
  useDayKey(); // 过零点后重新渲染，「今天 / 待写报告」不停在昨天
  const nav = useNavigate();
  const { profile } = useAuth();
  const [scope, setScope] = useE4Scope();
  const [students, setStudents] = useState(null);
  const [latestReports, setLatestReports] = useState(null); // null = 没取到：不判断「待写报告」
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
   const [task, setTask] = useState('all');
   const [sort, setSort] = useState({ key: null, dir: 'asc' });
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archiveBusyId, setArchiveBusyId] = useState(null);
  const [archiveStudent, setArchiveStudent] = useState(null);
  const archiveDialog = useRef(null);
  const cancelArchiveButton = useRef(null);
  const searchInput = useRef(null);

  function load() {
    listLatestReportDates().then(setLatestReports).catch(() => setLatestReports(null));
    return listE4Students()
      .then((rows) => {
        setStudents(rows);
        setError('');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
  }, []);

  useLayoutEffect(() => {
    const dialog = archiveDialog.current;
    if (archiveStudent && !dialog.open) {
      dialog.showModal();
      cancelArchiveButton.current.focus();
    }
  }, [archiveStudent]);

  async function toggleArchive(student, archived) {
    setArchiveBusyId(student.id);
    try {
      await setE4StudentArchived(student.id, archived);
      toast(archived ? `已归档 ${student.display_name}` : `已恢复 ${student.display_name}`, { kind: 'success' });
      await load();
      return true;
    } catch (err) {
      toast(err.message || '操作失败，请重试', { kind: 'error' });
      return false;
    } finally {
      setArchiveBusyId(null);
    }
  }

  async function confirmArchive() {
    if (archiveBusyId || !archiveStudent) return;
    if (await toggleArchive(archiveStudent, true)) {
      archiveDialog.current?.close();
      searchInput.current?.focus();
    }
  }

  function toggleSort(col) {
    setSort((prev) => {
      if (prev.key !== col) return { key: col, dir: 'asc' };
      if (prev.dir === 'asc') return { key: col, dir: 'desc' };
      return { key: null, dir: 'asc' };
    });
  }

  const activeStudents = useMemo(
    () => filterByScope((students || []).filter((s) => !s.archived_at), scope, profile?.id)
      .map((s) => ({ ...s, latest_report_at: latestReports?.[s.id] || null })),
    [students, scope, profile?.id, latestReports],
  );
  const mineEmpty = scope === 'mine' && students && activeStudents.length === 0
    && students.some((s) => !s.archived_at);
  const archivedStudents = useMemo(
    () => (students || []).filter((s) => !!s.archived_at),
    [students],
  );

  const filtered = useMemo(() => {
    if (!students) return [];
    const q = query.trim().toLowerCase();
    let rows = task==='all'?activeStudents:activeStudents.filter(s=>meetingCell(s,latestReports!==null).kind===task);
    if (q) {
      rows = rows.filter((s) =>
        [s.display_name, s.grade, s.school, s.y4_student_name]
          .some((v) => String(v || '').toLowerCase().includes(q))
      );
    }
    if (sort.key) {
      const dir = sort.dir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const va = String(a[sort.key === 'name' ? 'display_name' : 'grade'] || '');
        const vb = String(b[sort.key === 'name' ? 'display_name' : 'grade'] || '');
        return va.localeCompare(vb, 'zh-Hans-CN') * dir;
      });
    }
    return rows;
  }, [students, activeStudents, query, sort, task, latestReports]);

  return (
    <div className="e4-page e4-roster">
      <div className="e4-page-head">
        <div>
          <h1 className="e4-page-title">学生中心</h1>
          <p className="e4-page-subtitle">为每位学生建立 E4 档案，关联 Y4 测评并生成学习力分析报告</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <ScopeSwitch value={scope} onChange={setScope} />
          <button type="button" className="e4-btn-primary" onClick={() => nav('/e4/new')}>
            <IconPlus />
            <span>新建 E4 学生</span>
          </button>
        </div>
      </div>

      {
        <div className="agendaBar">
          {[
            ['all', '全部'],
            ['due', '待写报告'],
            ['today', '今天'],
            ['none', '待安排'],
          ].map(([key, label]) => (
            <button key={key} onClick={() => setTask(key)} aria-pressed={task === key}>
              {label}
              <span>
                {
                  activeStudents.filter(
                    (s) => key === 'all' || meetingCell(s, latestReports !== null).kind === key,
                  ).length
                }
              </span>
            </button>
          ))}
        </div>
      }
      <div className="e4-toolbar">
        <div className="e4-search-wrap">
          <IconSearch />
          <input
            ref={searchInput}
            className="e4-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索学生、学校、年级或 Y4 姓名"
          />
        </div>
        {students && activeStudents.length > 0 && (
          <span className="e4-toolbar-count">
            共 <strong>{activeStudents.length}</strong> 位学生{query.trim() && ` · 匹配 ${filtered.length}`}
          </span>
        )}
      </div>

      {error && <div className="e4-inline-error">{error}</div>}

      {students === null && !error && (
        <div className="e4-table-card">
          <table className="e4-table">
            <thead>
              <tr>
                <th className="col-student">学生</th>
                <th className="col-grade">年级</th>
                <th className="col-school max-[1180px]:!hidden">学校</th>
                <th className="col-y4">Y4 测评</th>
                <th className="col-tracker">一表人才</th>
                <th className="col-meeting">下次会议</th>
                <th className="col-action" aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              <SkeletonRows />
            </tbody>
          </table>
        </div>
      )}

      {mineEmpty && (
        <div className="e4-empty">
          <p>你名下还没有学生</p>
          <span>学生的负责导师不是你；切换到「全部」可查看所有学生</span>
        </div>
      )}

      {students && activeStudents.length === 0 && archivedStudents.length === 0 && !mineEmpty && (
        <div className="e4-empty">
          <p>还没有 E4 学生档案</p>
          <span>建立第一位学生的 E4 档案，之后手动关联对应的 Y4 报告</span>
          <button type="button" className="e4-btn-primary e4-empty-action" onClick={() => nav('/e4/new')}>
            <IconPlus />
            <span>新建 E4 学生</span>
          </button>
        </div>
      )}

      {students && activeStudents.length > 0 && filtered.length === 0 && (
        <div className="e4-list-hint">
          没有匹配的学生　
          {
            <button
              className="lineAct"
              onClick={() => {
                setTask('all');
                setQuery('');
              }}
            >
              清除筛选
            </button>
          }
        </div>
      )}

      {filtered.length > 0 && (
        <motion.div
          className="e4-table-card"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
        >
          <table className="e4-table">
            <thead>
              <tr>
                <SortableTh label="学生" className="col-student" col="name" sort={sort} onSort={toggleSort} />
                <SortableTh label="年级" className="col-grade" col="grade" sort={sort} onSort={toggleSort} />
                <th className="col-school max-[1180px]:!hidden">学校</th>
                <th className="col-y4">Y4 测评</th>
                <th className="col-tracker">一表人才</th>
                <th className="col-meeting">下次会议</th>
                <th className="col-action" aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className="e4-table-row">
                  <td>
                    <div className="e4-table-student">
                      <span aria-hidden="true" className="e4-student-avatar e4-table-avatar">
                        {s.display_name?.charAt(0) || '?'}
                      </span>
                      <Link className="e4-roster-link" to={`/e4/students/${s.id}`}>
                        <span className="e4-table-name">{s.display_name}</span>
                        <IconChevron />
                      </Link>
                    </div>
                  </td>
                  <td className="e4-table-cell-muted">{s.grade || '—'}</td>
                  <td className="e4-table-cell-muted max-[1180px]:!hidden">{s.school || '—'}</td>
                  <td>
                    {s.y4_report_id ? (
                      <LinkState
                        linked
                        primary="已关联"
                        secondary={
                          s.y4_student_name ? `${s.y4_student_name} · #${s.y4_report_id}` : `#${s.y4_report_id}`
                        }
                      />
                    ) : (
                      <LinkState />
                    )}
                  </td>
                  <td>
                    {s.tracker_profile_id ? (
                      <LinkState linked primary={s.tracker?.full_name || '已关联'} />
                    ) : (
                      <span className="e4-table-cell-muted">—</span>
                    )}
                  </td>
                  <td>
                    <MeetingCell cell={meetingCell(s, latestReports !== null)} />
                  </td>
                  <td className="col-action">
                    <button
                      type="button"
                      className="e4-btn-mini"
                      aria-label={`归档 ${s.display_name}`}
                      disabled={archiveBusyId !== null}
                      onClick={() => setArchiveStudent(s)}
                    >
                      归档
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </motion.div>
      )}

      {archivedStudents.length > 0 && (
        <div className="e4-archived-block">
          <button
            type="button"
            className="e4-archived-toggle"
            aria-expanded={archivedOpen}
            onClick={() => setArchivedOpen((v) => !v)}
          >
            {archivedOpen ? '收起已归档' : `已归档 ${archivedStudents.length} 位学生`}
          </button>
          {archivedOpen && (
            <ul className="e4-archived-list">
              {archivedStudents.map((s) => (
                <li key={s.id} className="e4-archived-row">
                  <Link className="e4-archived-name" to={`/e4/students/${s.id}`}>
                    {s.display_name}
                  </Link>
                  <span className="e4-archived-meta">
                    {s.grade || '—'} · {s.school || '—'}
                  </span>
                  <button
                    type="button"
                    className="e4-btn-mini"
                    disabled={archiveBusyId !== null}
                    onClick={() => toggleArchive(s, false)}
                  >
                    {archiveBusyId === s.id ? '处理中…' : '恢复'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <dialog
        ref={archiveDialog}
        className="e4-roster-dialog"
        aria-labelledby="e4-roster-archive-title"
        aria-describedby="e4-roster-archive-description"
        onClose={() => setArchiveStudent(null)}
        onCancel={(event) => {
          if (archiveBusyId) event.preventDefault();
        }}
      >
        <h2 id="e4-roster-archive-title">归档{archiveStudent?.display_name}？</h2>
        <p id="e4-roster-archive-description">归档后可在已归档学生列表中恢复。</p>
        <div className="e4-roster-dialog-actions">
          <button
            type="button"
            className="e4-btn-mini"
            ref={cancelArchiveButton}
            disabled={archiveBusyId !== null}
            onClick={() => archiveDialog.current.close()}
          >
            取消
          </button>
          <button
            type="button"
            className="e4-btn-primary"
            disabled={archiveBusyId !== null}
            onClick={confirmArchive}
          >
            {archiveBusyId ? '处理中…' : '归档'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
