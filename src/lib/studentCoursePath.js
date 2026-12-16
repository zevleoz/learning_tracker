import { supabase } from './supabase.js';
import { invalidate, patch } from './studentCache.js';
import { KEYS } from './studentResources.js';

export async function createStudentCoursePath(userId, courses, values, onProgress) {
  if (!userId) throw new Error('请先登录');
  let course = courses.find(item => item.id === values.courseId || item.name === values.courseName);
  if (!course && !values.courseName) throw new Error('请填写课程名称');
  if (course?.created_by !== userId && course && (values.chapterName || values.unitName)) {
    throw new Error('这门课程由其他人管理');
  }
  let chapter = course?.chapters?.find(item => item.id === values.chapterId || item.name === values.chapterName);
  if (values.unitName && !chapter && !values.chapterName) throw new Error('请先选择或填写章节');

  function publish() {
    patch(userId, KEYS.courseTree, (list = []) => {
      const previous = list.find(item => item.id === course.id);
      return previous ? list.map(item => item.id === course.id ? course : item) : [course, ...list];
    });
    [KEYS.syllabus, KEYS.examCourses, KEYS.me].forEach(key => invalidate(userId, key));
    onProgress({ courseId: course.id, chapterId: chapter?.id || '' });
  }

  if (!course) {
    const { data: profile, error: profileError } = await supabase.from('profiles')
      .select('school_id').eq('id', userId).maybeSingle();
    if (profileError) throw new Error('无法读取学校信息，请重试');
    const { data, error } = await supabase.from('courses').insert({
      name: values.courseName,
      subject: '',
      course_type: values.courseType,
      school_id: profile?.school_id || null,
      created_by: userId,
    }).select('id,name,subject,course_type,created_by').single();
    if (error || !data) throw new Error('课程创建失败，请重试');
    course = { ...data, chapters: [] };
    publish();
  }

  if (!chapter && values.chapterName) {
    const order = Math.max(0, ...(course.chapters || []).map(item => item.order_idx || 0)) + 1;
    const { data, error } = await supabase.from('chapters')
      .insert({ course_id: course.id, name: values.chapterName, order_idx: order })
      .select('id,name,order_idx').single();
    if (error || !data) throw new Error('章节添加失败，请检查课程权限后重试');
    chapter = { ...data, units: [] };
    course = { ...course, chapters: [...(course.chapters || []), chapter] };
    publish();
  }

  let unit = chapter?.units?.find(item => item.name === values.unitName);
  if (!unit && values.unitName) {
    const order = Math.max(0, ...(chapter.units || []).map(item => item.order_idx || 0)) + 1;
    const { data, error } = await supabase.from('units')
      .insert({ chapter_id: chapter.id, name: values.unitName, order_idx: order })
      .select('id,name,order_idx').single();
    if (error || !data) throw new Error('单元添加失败，请检查章节权限后重试');
    unit = data;
    chapter = { ...chapter, units: [...(chapter.units || []), unit] };
    course = { ...course, chapters: course.chapters.map(item => item.id === chapter.id ? chapter : item) };
    publish();
  }

  return { courseId: course.id, chapterId: chapter?.id || '', unitId: unit?.id || '' };
}
