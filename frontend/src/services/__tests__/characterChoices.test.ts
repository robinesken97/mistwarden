/**
 * The client's two calls for a character's choices (api.getCharacterChoices, changeCharacterChoice): the routes and bodies
 * backend/src/routes/characters.ts takes (GET and POST /api/characters/:id/choices).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AxiosInstance } from 'axios';
import { api } from '@/services/api';

const client = (api as unknown as { client: AxiosInstance }).client;

afterEach(() => vi.restoreAllMocks());

describe('the choices requests', () => {
  it('list a character\'s choices from its route', async () => {
    const get = vi.spyOn(client, 'get').mockResolvedValue({ data: { choices: [{ feature: 'class:fighter:fighting style' }] } });
    const answer = await api.getCharacterChoices('c1');
    expect(get).toHaveBeenCalledWith('/api/characters/c1/choices');
    expect(answer.choices).toHaveLength(1);
  });

  it('send a pick, with its text where the option asks for one, and answer what the server answers', async () => {
    const post = vi.spyOn(client, 'post').mockResolvedValue({ data: { character: { id: 'c1' }, choice: { feature: 'f' }, learn: { pick: { count: 3, level: 0 } } } });
    const answer = await api.changeCharacterChoice('c1', [{ action: 'pick', feature: 'class:ranger:favored enemy', option: 'Humanoids', detail: 'Gnolls, Orcs' }]);
    expect(post).toHaveBeenCalledWith('/api/characters/c1/choices', { changes: [{ action: 'pick', feature: 'class:ranger:favored enemy', option: 'Humanoids', detail: 'Gnolls, Orcs' }] });
    expect(answer.learn).toEqual({ pick: { count: 3, level: 0 } });
  });

  it('send a pick taken back', async () => {
    const post = vi.spyOn(client, 'post').mockResolvedValue({ data: { character: { id: 'c1' }, choice: { feature: 'f' } } });
    await api.changeCharacterChoice('c1', [{ action: 'unpick', feature: 'class:sorcerer:metamagic', option: 'Careful Spell' }]);
    expect(post.mock.calls[0][1]).toEqual({ changes: [{ action: 'unpick', feature: 'class:sorcerer:metamagic', option: 'Careful Spell' }] });
  });
});
