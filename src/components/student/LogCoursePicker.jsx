import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.jsx';
import { useMediaQuery } from '../../lib/useMediaQuery.js';

export const manageCoursesPath = '/me/courses?edit=1';

function normalized(text = '') {
  return String(text || '').normalize('NFKC').toLocaleLowerCase().replace(/\s/g, '');
}

export function rankLogCourses(courses, recent, preset) {
  const available = new Map(courses.map(course => [course.id, course]));
  const history = recent.filter(record => !record.deleted_at && available.has(record.course_id)).slice(0, 20);
  const counts = new Map();
  for (const record of history) {
    counts.set(record.course_id, (counts.get(record.course_id) || 0) + 1);
  }
  const frequentIds = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const task = normalized(preset?.focusTask || preset?.notes || '');
  const matches = name => normalized(name).length > 1 && task.includes(normalized(name));
  const namedCourses = courses.filter(course => matches(course.name));
  const topicCourses = namedCourses.length ? [] : courses.filter(course =>
    course.chapters?.some(chapter => matches(chapter.name) || chapter.units?.some(unit => matches(unit.name))),
  );
  const contextual = namedCourses.length === 1 ? namedCourses[0] : topicCourses.length === 1 ? topicCourses[0] : null;
  const rankedIds = [preset?.courseId, contextual?.id, history[0]?.course_id, ...frequentIds, ...available.keys()];
  return [...new Set(rankedIds)].map(id => available.get(id)).filter(Boolean);
}

export default function LogCoursePicker({ courses, value, displaySelection, onPick, onAdd, disabled }) {
  const mobile = useMediaQuery('(max-width: 899px), (pointer: coarse)');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const listId = useId();
  const triggerRef = useRef(null);
  const dialogRef = useRef(null);
  const activeOption = useRef(null);
  const course = courses.find(item => item.id === value);
  const results = courses.filter(item => normalized(item.name).includes(normalized(query)));

  useEffect(() => {
    if (open && mobile && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [open, mobile]);

  useEffect(() => {
    if (open && !mobile) activeOption.current?.scrollIntoView?.({ block: 'nearest' });
  }, [highlighted, open, mobile]);

  function changeOpen(next) {
    if (next) {
      setQuery('');
      setHighlighted(Math.max(0, courses.findIndex(item => item.id === value)));
    } else if (mobile) {
      dialogRef.current?.close();
    }
    setOpen(next);
    if (!next && mobile) triggerRef.current?.focus();
  }

  function select(id) {
    onPick(id);
    changeOpen(false);
  }

  function onSearchKeyDown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      setHighlighted(index => Math.max(0, Math.min(results.length - 1, index + offset)));
    }
    if (event.key === 'Enter' && results[highlighted]) {
      event.preventDefault();
      select(results[highlighted].id);
    }
  }

  const trigger = (
    <button ref={triggerRef} type="button" className="yb-chip yb-course-more"
      aria-label={course ? `全部课程，当前选择 ${course.name}` : '全部课程'}
      title={course?.name} aria-expanded={open} disabled={disabled}>
      <span>{(displaySelection && course?.name) || '全部'}</span><ChevronDown size={15} aria-hidden="true" />
    </button>
  );

  const search = (
    <label className="yb-course-search">
      <Search size={17} aria-hidden="true" />
      <input
        aria-label="搜索课程" type="search" value={query}
        onChange={event => { setQuery(event.target.value); setHighlighted(0); }}
        onKeyDown={onSearchKeyDown} placeholder="搜索课程"
        role={mobile ? undefined : 'combobox'} aria-expanded={mobile ? undefined : true}
        aria-controls={listId}
        aria-activedescendant={!mobile && results[highlighted] ? `${listId}-${highlighted}` : undefined}
      />
    </label>
  );

  const choices = (
    <div className="yb-course-results" id={listId} role={mobile ? 'group' : 'listbox'} aria-label="课程">
      {!results.length && <p role="status">没有匹配的课程</p>}
      {results.map((item, index) => (
        <button key={item.id} type="button" id={`${listId}-${index}`}
          ref={index === highlighted ? activeOption : null}
          role={mobile ? undefined : 'option'}
          aria-selected={mobile ? undefined : value === item.id}
          aria-pressed={mobile ? value === item.id : undefined}
          tabIndex={mobile ? 0 : -1}
          data-highlighted={!mobile && index === highlighted}
          onMouseDown={mobile ? undefined : event => event.preventDefault()}
          onClick={() => select(item.id)}>
          {item.name}{value === item.id && <span aria-hidden="true">✓</span>}
        </button>
      ))}
    </div>
  );

  const newCourse = onAdd
    ? <button type="button" className="yb-course-add" onClick={() => { changeOpen(false); onAdd(); }}>＋ 新建课程</button>
    : <Link to={manageCoursesPath} onClick={() => changeOpen(false)}>＋ 新建课程</Link>;

  if (mobile) {
    return (
      <>
        <button ref={triggerRef} type="button" className="yb-chip yb-course-more"
          aria-label={course ? `全部课程，当前选择 ${course.name}` : '全部课程'}
          aria-haspopup="dialog" aria-expanded={open} title={course?.name}
          disabled={disabled} onClick={() => changeOpen(true)}>
          <span>{(displaySelection && course?.name) || '全部'}</span><ChevronDown size={15} aria-hidden="true" />
        </button>
        {open && (
          <dialog ref={dialogRef} className="yb-course-dialog" aria-label="全部课程"
            onCancel={event => { event.preventDefault(); changeOpen(false); }}
            onClick={event => { if (event.currentTarget === event.target) changeOpen(false); }}
            onKeyDown={event => event.stopPropagation()}>
            <div className="yb-course-chooser">
              <div className="yb-course-heading">
                <strong>全部课程</strong>
                <button type="button" autoFocus aria-label="关闭课程列表" onClick={() => changeOpen(false)}>
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
              {search}
              {choices}
              {newCourse}
            </div>
          </dialog>
        )}
      </>
    );
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="yb-course-chooser yb-course-popover" align="end" collisionPadding={12}
        onEscapeKeyDown={event => event.stopPropagation()}>
        {search}
        {choices}
        {newCourse}
      </PopoverContent>
    </Popover>
  );
}
