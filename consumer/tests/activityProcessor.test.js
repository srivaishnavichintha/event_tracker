const { parseMessage, saveActivity, processMessage } = require('../src/services/activityProcessor');

// Mock the Activity model
jest.mock('../src/models/activity', () => {
  const mockSave = jest.fn();
  function Activity(data) {
    Object.assign(this, data);
    this.save = mockSave;
  }
  Activity.mockSave = mockSave;
  return Activity;
});

const Activity = require('../src/models/activity');

const VALID_EVENT = {
  id: 'test-uuid-1234',
  userId: 'user-abc',
  eventType: 'user_login',
  timestamp: '2023-10-27T10:00:00Z',
  payload: { device: 'desktop' },
};

beforeEach(() => {
  Activity.mockSave.mockReset();
});

// ─── parseMessage ─────────────────────────────────────────────────────────────

describe('parseMessage()', () => {
  it('parses a valid JSON buffer', () => {
    const buf = Buffer.from(JSON.stringify(VALID_EVENT));
    const result = parseMessage(buf);
    expect(result.id).toBe(VALID_EVENT.id);
    expect(result.userId).toBe(VALID_EVENT.userId);
  });

  it('throws on null content', () => {
    expect(() => parseMessage(null)).toThrow('Empty message content');
  });

  it('throws on invalid JSON', () => {
    expect(() => parseMessage(Buffer.from('not-json'))).toThrow('not valid JSON');
  });

  it('throws when required field is missing', () => {
    const bad = { ...VALID_EVENT, id: undefined };
    expect(() => parseMessage(Buffer.from(JSON.stringify(bad)))).toThrow('Missing required field: id');
  });

  it('throws for each missing required field', () => {
    for (const field of ['id', 'userId', 'eventType', 'timestamp']) {
      const bad = { ...VALID_EVENT, [field]: undefined };
      expect(() => parseMessage(Buffer.from(JSON.stringify(bad)))).toThrow(field);
    }
  });
});

// ─── saveActivity ─────────────────────────────────────────────────────────────

describe('saveActivity()', () => {
  it('saves a valid event and returns the document', async () => {
    Activity.mockSave.mockResolvedValueOnce(undefined);
    const result = await saveActivity(VALID_EVENT);
    expect(Activity.mockSave).toHaveBeenCalledTimes(1);
    expect(result.id).toBe(VALID_EVENT.id);
  });

  it('returns null on duplicate key error (idempotency)', async () => {
    const dupError = Object.assign(new Error('dup'), { code: 11000 });
    Activity.mockSave.mockRejectedValueOnce(dupError);
    const result = await saveActivity(VALID_EVENT);
    expect(result).toBeNull();
  });

  it('re-throws non-duplicate errors', async () => {
    Activity.mockSave.mockRejectedValueOnce(new Error('DB connection lost'));
    await expect(saveActivity(VALID_EVENT)).rejects.toThrow('DB connection lost');
  });
});

// ─── processMessage ───────────────────────────────────────────────────────────

describe('processMessage()', () => {
  it('parses and saves a valid message buffer', async () => {
    Activity.mockSave.mockResolvedValueOnce(undefined);
    const buf = Buffer.from(JSON.stringify(VALID_EVENT));
    const { event } = await processMessage(buf);
    expect(event.id).toBe(VALID_EVENT.id);
    expect(Activity.mockSave).toHaveBeenCalledTimes(1);
  });

  it('throws when message is unparseable', async () => {
    await expect(processMessage(Buffer.from('garbage'))).rejects.toThrow('not valid JSON');
  });

  it('throws when DB save fails', async () => {
    Activity.mockSave.mockRejectedValueOnce(new Error('write failed'));
    const buf = Buffer.from(JSON.stringify(VALID_EVENT));
    await expect(processMessage(buf)).rejects.toThrow('write failed');
  });
});
