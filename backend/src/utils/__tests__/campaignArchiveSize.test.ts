const MB = 1024 * 1024;

function load(envMb: string | undefined, stored: number | undefined) {
  let mod!: typeof import('../campaignArchiveSize');
  jest.isolateModules(() => {
    if (envMb === undefined) delete process.env.CAMPAIGN_ARCHIVE_MAX_MB;
    else process.env.CAMPAIGN_ARCHIVE_MAX_MB = envMb;
    jest.doMock('../../config/database', () => ({
      prisma: { systemSettings: { findFirst: jest.fn().mockResolvedValue(stored === undefined ? null : { campaignExportSizeLimit: stored }) } },
    }));
    mod = require('../campaignArchiveSize');
  });
  return mod;
}

describe('campaign archive size limit', () => {
  const saved = process.env.CAMPAIGN_ARCHIVE_MAX_MB;
  afterAll(() => {
    if (saved === undefined) delete process.env.CAMPAIGN_ARCHIVE_MAX_MB;
    else process.env.CAMPAIGN_ARCHIVE_MAX_MB = saved;
  });

  it('defaults to 500 MB', async () => {
    const m = load(undefined, 500 * MB);
    expect(m.CAMPAIGN_ARCHIVE_MAX_BYTES).toBe(500 * MB);
    expect(await m.getCampaignArchiveSizeLimit()).toBe(500 * MB);
  });

  it('raises the limit from the environment past the stored default', async () => {
    const m = load('2000', 500 * MB);
    expect(await m.getCampaignArchiveSizeLimit()).toBe(2000 * MB);
  });

  it('keeps a stored setting that was lowered', async () => {
    expect(await load('2000', 100 * MB).getCampaignArchiveSizeLimit()).toBe(100 * MB);
  });

  it('never goes above the environment cap', async () => {
    expect(await load('50', 500 * MB).getCampaignArchiveSizeLimit()).toBe(50 * MB);
    expect(await load('50', undefined).getCampaignArchiveSizeLimit()).toBe(50 * MB);
  });
});
