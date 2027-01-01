// Added for Mistwarden on 2027-01-01.
import { RulesSchema, UpdateCampaignSchema } from '../campaigns';
import { OPTIONAL_TABLE_RULES } from '../../utils/rules/tableRules';

describe('the house rules in a campaign update', () => {
  it.each(OPTIONAL_TABLE_RULES)('%s takes true or false and nothing else', (rule) => {
    expect(RulesSchema.parse({ [rule]: true })).toEqual({ [rule]: true });
    expect(RulesSchema.safeParse({ [rule]: 'yes' }).error?.issues[0]?.message).toBe(`${rule} must be true or false`);
  });
});

describe('the in-game date in a campaign update', () => {
  it('takes a day and a minute, or null', () => {
    expect(UpdateCampaignSchema.safeParse({ calendar: { day: 400, minute: 1439 } }).success).toBe(true);
    expect(UpdateCampaignSchema.safeParse({ calendar: null }).success).toBe(true);
    for (const calendar of [{ day: -1, minute: 0 }, { day: 1, minute: 1440 }, { day: 1.5, minute: 0 }, { day: 1 }, { day: 1, minute: 0, year: 2 }, 'today']) {
      expect(UpdateCampaignSchema.safeParse({ calendar }).success).toBe(false);
    }
  });
});
