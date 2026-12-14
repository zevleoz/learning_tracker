import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { createStudentCoursePath } from '../../lib/studentCoursePath.js';

export default function LogCourseEditor({ userId, courses, context, onSelect, onClose }) {
  const dialogRef = useRef(null);
  const savingRef = useRef(false);
  const [courseId, setCourseId] = useState(context.level ? context.courseId : '');
  const [chapterId, setChapterId] = useState(context.level === 2 ? context.chapterId : '');
  const [courseType, setCourseType] = useState(1);
  const [courseName, setCourseName] = useState('');
  const [chapterName, setChapterName] = useState('');
  const [unitName, setUnitName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const ownedCourses = courses.filter(item => item.created_by === userId);
  const course = ownedCourses.find(item => item.id === courseId);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  async function save(event) {
    event.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const chosen = await createStudentCoursePath(userId, courses, {
        courseId, chapterId, courseType,
        courseName: courseId ? '' : courseName.trim(),
        chapterName: chapterId ? '' : chapterName.trim(),
        unitName: unitName.trim(),
      }, progress => {
        setCourseId(progress.courseId);
        setChapterId(progress.chapterId);
      });
      onSelect(chosen);
      onClose();
    } catch (err) {
      setError(err?.message || '保存失败，请重试');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="yb-course-dialog yb-course-editor" aria-label="添加课程"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); if (!savingRef.current) onClose(); }}>
      <form className="yb-course-chooser" onSubmit={save}>
        <div className="yb-course-heading">
          <strong>添加课程</strong>
          <button type="button" aria-label="关闭添加课程" disabled={saving} onClick={onClose}><X size={20} /></button>
        </div>
        <fieldset disabled={saving} className="yb-course-editor-fields">
          {ownedCourses.length > 0 && (
            <label>课程
              <select className="yb-input" value={courseId} onChange={event => {
                setCourseId(event.target.value);
                setChapterId('');
              }}>
                <option value="">＋ 新建课程</option>
                {ownedCourses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {!courseId && <div className="yb-course-editor-row">
            <label>课程名称<input className="yb-input" value={courseName} onChange={event => setCourseName(event.target.value)} maxLength={50} required /></label>
            <label>课程类型<select className="yb-input" value={courseType} onChange={event => setCourseType(Number(event.target.value))}>
              <option value={1}>校内课程</option><option value={2}>校外课程</option>
            </select></label>
          </div>}
          {course?.chapters?.length > 0 && (
            <label>已有章节
              <select className="yb-input" value={chapterId} onChange={event => setChapterId(event.target.value)}>
                <option value="">新建或略过章节</option>
                {course.chapters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {!chapterId && <label>章节名称（选填）<input className="yb-input" value={chapterName} onChange={event => setChapterName(event.target.value)} maxLength={50} /></label>}
          <label>单元名称（选填）<input className="yb-input" value={unitName} onChange={event => setUnitName(event.target.value)} maxLength={50} /></label>
        </fieldset>
        {error && <p className="yb-err" role="alert">{error}</p>}
        <button type="submit" className="yb-btn" disabled={saving}>{saving ? '保存中…' : '保存并选用'}</button>
      </form>
    </dialog>
  );
}
