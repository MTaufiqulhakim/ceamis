import { WarningsService } from './warnings.service';

describe('WarningsService', () => {
  let inserted: any[];
  let existingRows: any[];
  let supabaseMock: any;
  let service: WarningsService;

  beforeEach(() => {
    inserted = [];
    existingRows = [];

    supabaseMock = {
      from: jest.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              gte: async () => ({ data: existingRows, error: null }),
              order: async () => ({ data: existingRows, error: null }),
            }),
          }),
        }),
        insert: (row: any) => ({
          select: () => ({
            single: async () => {
              const saved = { id: `w-${inserted.length + 1}`, ...row };
              inserted.push(saved);
              existingRows.push(saved);
              return { data: saved, error: null };
            },
          }),
        }),
      })),
    };

    service = new WarningsService(supabaseMock);
  });

  it('generates health_score, impulsif, wants_high, and dti_high warnings', async () => {
    const nowIso = new Date().toISOString();
    const res = await service.generateWarnings(
      'u1',
      35,
      [
        { tag: 'wants', created_at: nowIso },
        { tag: 'wants', created_at: nowIso },
        { tag: 'wants', created_at: nowIso },
      ],
      0.45,
      0.35,
    );

    const types = res.map((w) => w.type).sort();
    expect(types).toEqual(['dti_high', 'health_score', 'impulsif', 'wants_high']);
    expect(inserted).toHaveLength(4);
  });

  it('deduplicates unresolved warnings of the same type within 24 hours', async () => {
    const nowIso = new Date().toISOString();
    existingRows = [
      { id: 'old-1', user_id: 'u1', type: 'health_score', is_resolved: false, created_at: nowIso },
      { id: 'old-2', user_id: 'u1', type: 'wants_high', is_resolved: false, created_at: nowIso },
    ];

    const first = await service.generateWarnings('u1', 35, [], 0.48, 0.36);
    expect(first.map((w) => w.type)).toEqual(['dti_high']);
    expect(inserted).toHaveLength(1);

    // Second immediate reload should insert 0 duplicates
    const second = await service.generateWarnings('u1', 35, [], 0.48, 0.36);
    expect(second).toHaveLength(0);
    expect(inserted).toHaveLength(1);
  });

  it('aborts without inserting duplicates when deduplication SELECT returns a Supabase error', async () => {
    supabaseMock.from = jest.fn(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            gte: async () => ({ data: null, error: { message: 'connection timeout' } }),
          }),
        }),
      }),
      insert: jest.fn(),
    }));
    service = new WarningsService(supabaseMock);

    await expect(service.generateWarnings('u1', 35, [], 0.48, 0.36)).rejects.toThrow(
      /Failed to check existing warnings/,
    );
    expect(inserted).toHaveLength(0);
  });

  it('serializes concurrent generateWarnings calls for the same user without inserting duplicates', async () => {
    supabaseMock.from = jest.fn(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            gte: async () => {
              await new Promise((r) => setTimeout(r, 15));
              return { data: [...existingRows], error: null };
            },
          }),
        }),
      }),
      insert: (row: any) => ({
        select: () => ({
          single: async () => {
            await new Promise((r) => setTimeout(r, 10));
            const saved = { id: `w-${inserted.length + 1}`, ...row };
            inserted.push(saved);
            existingRows.push(saved);
            return { data: saved, error: null };
          },
        }),
      }),
    }));
    service = new WarningsService(supabaseMock);

    const [a, b] = await Promise.all([
      service.generateWarnings('u1', 35, [], 0.48, 0.36),
      service.generateWarnings('u1', 35, [], 0.48, 0.36),
    ]);

    expect(a.length + b.length).toBe(3);
    expect(inserted).toHaveLength(3);
  });
});
