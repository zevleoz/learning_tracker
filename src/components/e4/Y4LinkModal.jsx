import { useEffect, useState } from 'react';
import E4Modal from './E4Modal.jsx';
import { filterY4Students, listStudents, listReports, Y4ApiError } from '../../lib/y4api.js';
import { updateE4Student } from '../../lib/e4Store.js';
import { toast } from '../../lib/toast.js';

// 手动把 E4 学生关联到 Y4 学生及其某一份报告
// initialY4Student：档案里已有 Y4 学生（只缺报告）时传入 { id, name }，
// 打开即进入选报告那一步，不必再搜一遍学生。
export default function Y4LinkModal({
  open, onClose, onSaved, student,
  initialY4Student = student.y4_student_id && !student.y4_report_id
    ? { id: student.y4_student_id, name: student.y4_student_name }
    : null,
}) {
  const [step, setStep] = useState(initialY4Student?.id ? 2 : 1);
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [chosen, setChosen] = useState(initialY4Student);
  const [reports, setReports] = useState([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [selectedReport, setSelectedReport] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setReports([]);
    setSelectedReport(null);
    setError('');
    setChosen(initialY4Student);
    setStep(initialY4Student?.id ? 2 : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在打开时重置，避免列表刷新打断当前选择
  }, [open]);

  // 打开时加载完整列表（约几十人，客户端过滤）
  useEffect(() => {
    if (!open || step !== 1) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStudents([]);
    setLoadingList(true);
    setError('');
    listStudents('', { signal })
      .then((all) => {
        if (!signal.aborted) setStudents(all);
      })
      .catch((err) => {
        if (!signal.aborted) setError(err instanceof Y4ApiError ? err.message : 'Y4 学生列表加载失败');
      })
      .finally(() => !signal.aborted && setLoadingList(false));
    return () => controller.abort();
  }, [open, step]);

  const y4StudentId = chosen?.id;
  useEffect(() => {
    if (!open || step !== 2 || !y4StudentId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setReports([]);
    setSelectedReport(null);
    setLoadingReports(true);
    setError('');
    listReports(y4StudentId, { signal })
      .then((result) => {
        if (!signal.aborted) setReports(result);
      })
      .catch((err) => {
        if (!signal.aborted) {
          setError(err instanceof Y4ApiError ? err.message : 'Y4 报告列表加载失败');
        }
      })
      .finally(() => {
        if (!signal.aborted) setLoadingReports(false);
      });
    return () => controller.abort();
  }, [open, step, y4StudentId]);

  function openReports(y4Student) {
    setChosen(y4Student);
    setStep(2);
  }

  function backToStep1() {
    setStep(1);
    setChosen(null);
    setSelectedReport(null);
  }

  const canLinkStudentOnly = chosen && !student.y4_student_id && !student.y4_report_id
    && !loadingReports && !error && reports.length === 0;

  async function confirmLink() {
    const report = reports.find((r) => r.id === selectedReport);
    if (!chosen || (!report && !canLinkStudentOnly)) return;
    setSaving(true);
    try {
      // 仅补全空白档案字段，导师手填过的值永不覆盖
      const blankFill = {};
      if (!student.gender && chosen.gender) blankFill.gender = chosen.gender;
      if (!student.grade && chosen.grade) blankFill.grade = chosen.grade;
      if (!student.school && chosen.school) blankFill.school = chosen.school;
      const association = {
        y4_student_id: chosen.id,
        y4_report_id: report?.id ?? null,
        y4_student_name: chosen.name,
        y4_report_date: report?.report_date || null,
        ...blankFill,
      };
      await updateE4Student(student.id, association);
      toast(report ? 'Y4 报告已关联' : 'Y4 学生已关联', { kind: 'success' });
      onClose();
      onSaved?.(association);
    } catch (err) {
      toast(err.message || '关联失败', { kind: 'error' });
    } finally {
      setSaving(false);
    }
  }

  const filtered = filterY4Students(students, query);

  const stepBar = (
    <span className="e4-modal-steps">
      <span className={`e4-modal-step ${step === 1 ? 'active' : 'done'}`}>
        <i>1</i>选择 Y4 学生
      </span>
      <span className="e4-modal-step-line" />
      <span className={`e4-modal-step ${step === 2 ? 'active' : ''}`}>
        <i>2</i>选择报告并确认
      </span>
    </span>
  );

  return (
    <E4Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title="关联 Y4 测评"
      subtitle={stepBar}
      footer={
        step === 2 ? (
          <>
            <button type="button" className="e4-btn-ghost" onClick={backToStep1} disabled={saving}>
              返回上一步
            </button>
            <button
              type="button"
              className="e4-btn-primary"
              disabled={(!selectedReport && !canLinkStudentOnly) || saving || loadingReports}
              onClick={confirmLink}
            >
              {saving ? '关联中…' : canLinkStudentOnly ? '先关联学生' : '确认关联'}
            </button>
          </>
        ) : null
      }
      width={620}
    >
      {error && <div className="e4-inline-error">{error}</div>}

      {step === 1 && (
        <>
          <input
            className="e4-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="按姓名搜索 Y4 学生"
            autoFocus
          />
          <div className="e4-y4-list">
            {loadingList && [0, 1, 2, 3, 4].map((i) => (
              <div className="e4-y4-item is-skeleton" key={i}>
                <div className="e4-y4-item-main">
                  <span className="e4-skeleton" style={{ width: 80 + (i % 3) * 22, height: 13 }} />
                  <span className="e4-skeleton" style={{ width: 150 + (i % 2) * 40, height: 11 }} />
                </div>
              </div>
            ))}
            {!loadingList && !error && filtered.length === 0 && <div className="e4-list-hint">没有匹配的 Y4 学生</div>}
            {!loadingList && filtered.map((s) => (
              <button type="button" key={s.id} className="e4-y4-item" onClick={() => openReports(s)}>
                <div className="e4-y4-item-main">
                  <span className="e4-y4-name">{s.name}</span>
                  <span className="e4-y4-meta">
                    {[s.grade, s.school].filter(Boolean).join(' · ') || '年级学校未填写'}
                  </span>
                </div>
                <span className="e4-y4-side">
                  {s.report_count > 0 ? `${s.report_count} 份报告${s.latest_report_date ? ` · 最新 ${s.latest_report_date}` : ''}` : '暂无报告'}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {step === 2 && (
        <div className="e4-y4-list">
          {loadingReports && [0, 1, 2].map((i) => (
            <div className="e4-y4-item is-skeleton" key={i}>
              <span className="e4-y4-radio" />
              <div className="e4-y4-item-main">
                <span className="e4-skeleton" style={{ width: 110 + i * 18, height: 13 }} />
                <span className="e4-skeleton" style={{ width: 160, height: 11 }} />
              </div>
            </div>
          ))}
          {!loadingReports && !error && reports.length === 0 && (
            <div className="e4-list-hint" role="status">等待 Y4 测评报告。报告生成后可在这里选择。</div>
          )}
          {!loadingReports && reports.map((r) => (
            <button
              type="button"
              key={r.id}
              className={`e4-y4-item ${selectedReport === r.id ? 'is-selected' : ''}`}
              aria-pressed={selectedReport === r.id}
              disabled={saving}
              onClick={() => setSelectedReport(r.id)}
            >
              <span className="e4-y4-radio" />
              <div className="e4-y4-item-main">
                <span className="e4-y4-name">Y4 报告 #{r.id}</span>
                <span className="e4-y4-meta">生成于 {r.created_at?.slice(0, 10) || '未知日期'}</span>
              </div>
              <span className="e4-y4-side">{r.report_date ? `测评日期 ${r.report_date}` : ''}</span>
            </button>
          ))}
          {!loadingReports && reports.length > 0 && (
            <p className="e4-form-footnote">请选择用于生成 E4 首次报告的 Y4 报告。</p>
          )}
        </div>
      )}
    </E4Modal>
  );
}
