import handler from '../api/y4/index.js';

// 线上回归（2026-10-09）：Vercel 只把「一段」路径交给 api/y4/[...path].js，
// /api/y4/students/48/reports 被 Vercel 直接 404（函数未执行）。
// 因此路由固定为单段 /api/y4，子路径经 ?path= 传入；这里同时覆盖两种形态。
function makeRes() {
  return {
    code: null,
    headers: {},
    body: null,
    status(code) {
      this.code = code;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    },
    send(data) {
      this.body = data;
    },
    json(data) {
      this.body = data;
    },
  };
}

const ORIGINAL_ENV = { ...process.env };

describe('Y4 代理 handler 的路径解析', () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key';
    process.env.Y4_API_KEY = 'y4-key';
  });
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    delete global.fetch;
  });

  function mockUpstream({ y4Body = '{"students":[]}' } = {}) {
    const calls = [];
    global.fetch = jest.fn(async (url) => {
      calls.push(String(url));
      const u = String(url);
      if (u.includes('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'uid-1' }) };
      if (u.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 2 }] };
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from(y4Body),
        headers: { get: () => 'application/json; charset=utf-8' },
      };
    });
    return calls;
  }

  test('req.query.path 缺失时按 req.url 解析并转发（线上回归）', async () => {
    const calls = mockUpstream();
    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4/students', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(200);
    expect(calls.some((u) => u === 'https://report.p4learning-ark.app/api/v1/students')).toBe(true);
  });

  test('非 students 白名单路径被拒（400），不触达 Y4', async () => {
    const calls = mockUpstream();
    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4/courses', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(400);
    expect(calls.every((u) => !u.includes('p4learning-ark'))).toBe(true);
  });

  test('query 为数组形态时同样可用（Next 风格路由）', async () => {
    const calls = mockUpstream();
    const res = makeRes();
    await handler(
      { method: 'GET', url: 'https://x.vercel.app/api/y4/students/25/reports', headers: { authorization: 'Bearer t' }, query: { path: ['students', '25', 'reports'] } },
      res
    );
    expect(res.code).toBe(200);
    expect(calls.some((u) => u.endsWith('/api/v1/students/25/reports'))).toBe(true);
  });

  test('query 字符串与查询串一起保留', async () => {
    const calls = mockUpstream();
    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4/reports/27/y4-md?include_raw=1', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(200);
    expect(calls.some((u) => u.endsWith('/api/v1/reports/27/y4-md?include_raw=1'))).toBe(true);
  });

  // 代理侧短缓存：默认关闭，开启后重复查询不再打上游（不依赖上游/Cloudflare 任何改动）
  test('Y4_CACHE_TTL_MS 开启后，第二次相同 Markdown 请求命中缓存', async () => {
    process.env.Y4_CACHE_TTL_MS = '5000';
    const calls = mockUpstream();
    const upstreamHits = () => calls.filter((u) => u.includes('p4learning-ark')).length;

    const res1 = makeRes();
    await handler({ method: 'GET', url: '/api/y4/reports/46/y4-md', headers: { authorization: 'Bearer t' }, query: {} }, res1);
    expect(res1.code).toBe(200);
    expect(res1.headers['X-Y4-Cache']).toBe('MISS');
    const afterFirst = upstreamHits();

    const res2 = makeRes();
    await handler({ method: 'GET', url: '/api/y4/reports/46/y4-md', headers: { authorization: 'Bearer t' }, query: {} }, res2);
    expect(res2.code).toBe(200);
    expect(res2.headers['X-Y4-Cache']).toBe('HIT');
    expect(upstreamHits()).toBe(afterFirst); // 第二次没再打上游
  });

  test('默认（未设 Y4_CACHE_TTL_MS）不缓存，两次请求都打上游', async () => {
    delete process.env.Y4_CACHE_TTL_MS;
    const calls = mockUpstream();
    const upstreamHits = () => calls.filter((u) => u.includes('p4learning-ark')).length;

    await handler({ method: 'GET', url: '/api/y4/students', headers: { authorization: 'Bearer t' }, query: {} }, makeRes());
    const afterFirst = upstreamHits();
    await handler({ method: 'GET', url: '/api/y4/students', headers: { authorization: 'Bearer t' }, query: {} }, makeRes());
    expect(upstreamHits()).toBeGreaterThan(afterFirst);
  });

  test.each(['students', 'students/48/reports'])('始终获取最新列表：%s', async (path) => {
    process.env.Y4_CACHE_TTL_MS = '5000';
    const calls = mockUpstream();
    const req = { method: 'GET', url: `/api/y4?path=${encodeURIComponent(path)}`, headers: { authorization: 'Bearer t' } };
    await handler(req, makeRes());
    const res = makeRes();
    await handler(req, res);
    expect(calls.filter((url) => url.endsWith(`/api/v1/${path}`))).toHaveLength(2);
    expect(res.headers['Cache-Control']).toBe('private, no-store');
  });

  test('e4-protocol 永不缓存（即使开了 Y4_CACHE_TTL_MS）', async () => {
    process.env.Y4_CACHE_TTL_MS = '5000';
    const calls = mockUpstream({ y4Body: '{"ok":true,"protocol":"..."}' });
    const upstreamHits = () => calls.filter((u) => u.includes('p4learning-ark')).length;

    await handler({ method: 'GET', url: '/api/y4/reports/46/e4-protocol', headers: { authorization: 'Bearer t' }, query: {} }, makeRes());
    const afterFirst = upstreamHits();
    const res2 = makeRes();
    await handler({ method: 'GET', url: '/api/y4/reports/46/e4-protocol', headers: { authorization: 'Bearer t' }, query: {} }, res2);
    expect(upstreamHits()).toBe(afterFirst + 1); // 又打了一次上游
    expect(res2.headers['X-Y4-Cache']).toBeUndefined();
  });

  // 线上症状回归：上游对报告列表返回 404 时，代理原样透传并留下可排障的结构化日志
  test('上游 404 原样透传，并打印 subpath/status/耗时日志', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    global.fetch = jest.fn(async (url) => {
      const u = String(url);
      if (u.includes('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'uid-1' }) };
      if (u.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 2 }] };
      return {
        ok: false,
        status: 404,
        arrayBuffer: async () => Buffer.from('{"ok":false,"code":"NOT_FOUND","error":"报告不存在"}'),
        headers: { get: () => 'application/json; charset=utf-8' },
      };
    });

    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4/students/48/reports', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(404);
    expect(String(res.body)).toContain('报告不存在');
    expect(warn).toHaveBeenCalledWith(
      '[y4-proxy] upstream',
      expect.objectContaining({ subpath: 'students/48/reports', status: 404 }),
    );
    warn.mockRestore();
  });

  // 生产主形态：/api/y4?path=<子路径>（Vercel 只把单段路径交给函数，见文件头注释）
  test('子路径经 ?path= 传入时正确转发（生产主形态）', async () => {
    const calls = mockUpstream({ y4Body: '{"ok":true,"reports":[{"id":46}]}' });
    const res = makeRes();
    await handler(
      { method: 'GET', url: '/api/y4?path=students%2F48%2Freports', headers: { authorization: 'Bearer t' }, query: {} },
      res,
    );
    expect(res.code).toBe(200);
    expect(calls.some((u) => u === 'https://report.p4learning-ark.app/api/v1/students/48/reports')).toBe(true);
  });

  test('?path= 里自带的查询串一并转给上游（y4-md?include_raw=1）', async () => {
    const calls = mockUpstream({ y4Body: '# 报告' });
    const res = makeRes();
    const packed = encodeURIComponent('reports/46/y4-md?include_raw=1');
    await handler({ method: 'GET', url: `/api/y4?path=${packed}`, headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(200);
    expect(calls.some((u) => u.endsWith('/api/v1/reports/46/y4-md?include_raw=1'))).toBe(true);
  });

  test('?path= 白名单外仍被拒（400），不触达 Y4', async () => {
    const calls = mockUpstream();
    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4?path=courses', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(400);
    expect(calls.every((u) => !u.includes('p4learning-ark'))).toBe(true);
  });

  test('?path= 缺失时仍报「缺少 Y4 接口路径」', async () => {
    mockUpstream();
    const res = makeRes();
    await handler({ method: 'GET', url: '/api/y4', headers: { authorization: 'Bearer t' }, query: {} }, res);
    expect(res.code).toBe(400);
    expect(String(res.body?.error)).toContain('缺少');
  });
});