import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom';
import E4ReportBuilderPage from '../src/pages/e4/E4ReportBuilderPage.jsx';
import { getReport, updateReport } from '../src/lib/e4Store.js';
import { useAuth } from '../src/lib/useAuth.js';

jest.mock('../src/lib/e4Store.js', () => ({
  getReport: jest.fn(),
  updateReport: jest.fn(),
}));
jest.mock('../src/lib/useAuth.js', () => ({ useAuth: jest.fn() }));

const pathTo = (id) => `/e4/reports/${id}/build`;
const stepButton = (label) => screen.findByRole('button', { name: label });
const originalIntersectionObserver = global.IntersectionObserver;

beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
});

afterAll(() => {
  global.IntersectionObserver = originalIntersectionObserver;
});

function renderBuilder(id) {
  return render(
    <MemoryRouter initialEntries={[pathTo(id)]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Link to={pathTo('draft-b')}>打开另一份报告</Link>
      <Routes>
        <Route path="/e4/reports/:reportId/build" element={<E4ReportBuilderPage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
  useAuth.mockReturnValue({ profile: { id: 'mentor-a' } });
  getReport.mockImplementation(async (id) => ({ id, status: 'draft' }));
  updateReport.mockResolvedValue({});
});

it('restores the last step only for the same mentor and draft', async () => {
  const first = renderBuilder('draft-a');
  expect(await stepButton('1 会议信息')).toHaveClass('active');
  expect(screen.queryByText('已回到上次编辑的位置')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '下一步：核对矩阵' }));
  expect(screen.queryByText('已回到上次编辑的位置')).toBeNull();
  first.unmount();

  const reopened = renderBuilder('draft-a');
  expect(await stepButton('2 核对矩阵')).toHaveClass('active');
  expect(screen.getByText('已回到上次编辑的位置')).toBeVisible();
  fireEvent.click(await stepButton('3 综合判断'));
  expect(screen.queryByText('已回到上次编辑的位置')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: '打开另一份报告' }));
  expect(await stepButton('1 会议信息')).toHaveClass('active');
  reopened.unmount();

  useAuth.mockReturnValue({ profile: { id: 'mentor-b' } });
  renderBuilder('draft-a');
  expect(await stepButton('1 会议信息')).toHaveClass('active');
});

it('keeps a final report on the locked finish step', async () => {
  const first = renderBuilder('draft-a');
  fireEvent.click(await stepButton('3 综合判断'));
  first.unmount();

  getReport.mockImplementation(async (id) => ({ id, status: 'final' }));
  renderBuilder('draft-a');
  const finish = await stepButton('4 完成');
  expect(finish).toHaveClass('active');
  expect(finish).toBeDisabled();
  expect(screen.queryByText('已回到上次编辑的位置')).toBeNull();
});

it('ignores a previous report load that resolves after navigation', async () => {
  let resolveFirst;
  getReport.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
  renderBuilder('draft-a');
  fireEvent.click(screen.getByRole('link', { name: '打开另一份报告' }));
  fireEvent.click(await stepButton('3 综合判断'));

  await act(async () => resolveFirst({ id: 'draft-a', status: 'final' }));
  expect(await stepButton('3 综合判断')).toHaveClass('active');
});
