import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import E4TodosPage from '../src/pages/e4/E4TodosPage.jsx';
import E4StudentDetailPage from '../src/pages/e4/E4StudentDetailPage.jsx';
import { listReports, listStudents } from '../src/lib/y4api.js';
import { getE4Student } from '../src/lib/e4Store.js';
import { localIsoDate } from '../src/lib/e4Todos.js';
import { supabase } from '../src/__mocks__/supabase.js';

jest.mock('../src/lib/useAuth.js', () => ({
  useAuth: () => ({ profile: { id: 'mentor-1', role: 2 } }),
}));
jest.mock('../src/lib/y4api.js', () => ({
  ...jest.requireActual('../src/lib/y4api.js'),
  listReports: jest.fn(),
  listStudents: jest.fn(),
}));

const queue = '/e4/todos';
const detail = '/e4/students/student-1';
const y4Student = { id: 48, name: 'Sean', gender: '男', report_count: 1 };
const y4Report = { id: 46, report_date: '2026-10-08', created_at: '2026-10-08T06:56:30' };

const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return localIsoDate(date);
};

function setStudent(fields) {
  supabase.__setTableData('e4_students', [{
    id: 'student-1',
    display_name: '学生档案',
    advisor_id: 'mentor-1',
    gender: '女',
    next_meeting_type: 'first',
    next_meeting_date: daysAgo(4),
    ...fields,
  }]);
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  supabase.__resetMocks();
  setStudent({ y4_student_id: 48, y4_student_name: 'Sean' });
  supabase.__setTableData('e4_reports', []);
  listReports.mockResolvedValue([y4Report]);
  listStudents.mockResolvedValue([y4Student]);
});

function renderEntry(path) {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path={queue} element={<E4TodosPage />} />
        <Route path="/e4/students/:studentId" element={<E4StudentDetailPage />} />
        <Route path="/e4/students/:studentId/new-first" element={<h1>生成首次学习力分析报告</h1>} />
        <Route path="/e4/reports/draft-1/build" element={<h1>现有首次报告草稿</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

test.each([queue, detail])('links an overdue first assessment and continues from %s', async (path) => {
  renderEntry(path);
  fireEvent.click(await screen.findByRole('button', { name: /关联 Y4 (测评|报告)/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Y4 报告 #46/ }));
  expect(listStudents).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认关联' }));
  await screen.findByRole('heading', { name: '生成首次学习力分析报告' });
  expect(await getE4Student('student-1')).toMatchObject({ y4_report_id: 46, gender: '女' });
});

test('a missing assessment shows the waiting state and keeps the queue available', async () => {
  setStudent({});
  listReports.mockResolvedValue([]);
  renderEntry(queue);
  fireEvent.click(await screen.findByRole('button', { name: /关联 Y4 (测评|报告)/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Sean/ }));
  expect(await screen.findByRole('status')).toHaveTextContent('等待 Y4 测评报告');
  fireEvent.click(screen.getByRole('button', { name: '先关联学生' }));
  await screen.findByRole('heading', { name: '待办事项' });
  expect(await getE4Student('student-1')).toMatchObject({ y4_student_id: 48, y4_report_id: null, gender: '女' });
  expect(screen.queryByRole('heading', { name: '生成首次学习力分析报告' })).not.toBeInTheDocument();
});

test.each([queue, detail])('opens first-report generation directly from %s when an assessment is linked', async (path) => {
  setStudent({ y4_student_id: 48, y4_report_id: 46 });
  renderEntry(path);
  fireEvent.click(await screen.findByRole('button', { name: /填写首次会议记录报告|写首次报告|续写首次报告/ }));
  await screen.findByRole('heading', { name: '生成首次学习力分析报告' });
  expect(listReports).not.toHaveBeenCalled();
});

test.each([queue, detail])('opens a draft directly from %s even if Y4 has no report linked', async (path) => {
  supabase.__setTableData('e4_reports', [{
    id: 'draft-1',
    e4_student_id: 'student-1',
    report_type: 'first',
    status: 'draft',
    created_at: daysAgo(5),
  }]);
  renderEntry(path);
  fireEvent.click(await screen.findByRole('button', { name: /填写首次会议记录报告|写首次报告|续写首次报告/ }));
  await screen.findByRole('heading', { name: '现有首次报告草稿' });
  expect(listReports).not.toHaveBeenCalled();
});
