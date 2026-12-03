import { expect, test } from '@playwright/test';
import { innSessionStart, innSessionView } from '../packages/protocol/src/index.ts';

test('a player strikes once on their turn and the session recovers the same roll after reload', async ({ page, request }) => {
  const { gm } = innSessionStart.parse(await (await request.post('/api/inn-sessions', { data: {} })).json());
  const headers = { Authorization: `Bearer ${gm}` };
  let commandIndex = 0;
  async function command(intent: object) {
    const { viewVersion } = innSessionView.parse(await (await request.get('/api/inn-session', { headers })).json());
    const commandId = `00000000-0000-4000-8000-${String(++commandIndex).padStart(12, '0')}`;
    const result = await request.post('/api/inn-session/commands', { headers, data: { ...intent, viewVersion, commandId } });
    expect(await result.json()).toEqual({ result: 'applied' });
  }
  await command({ type: 'damage-wall', wallId: 'stone-south', damage: 30 });
  await command({ type: 'move', actorId: 'scout', destinationId: 'store' });
  await command({
    type: 'start-encounter', entries: [
      { actorId: 'scout', mode: 'manual', score: 20 },
      { actorId: 'sentry', mode: 'manual', score: 10 },
    ],
  });
  await page.goto(`/inn#${gm}`);
  await page.getByText('Combat profiles', { exact: true }).click();
  await page.getByLabel('Combatant').selectOption('scout');
  await page.getByLabel('Attack modifier').fill('7');
  await page.getByRole('button', { name: 'Save combat profile' }).click();
  await expect(page.getByText('Action applied.', { exact: true })).toBeVisible();
  const issued = await request.post('/api/inn-session/seats/scout/invite', { headers });
  const { invite } = await issued.json();
  await page.goto(`/inn#invite=${invite}`);
  await page.getByRole('button', { name: 'Join session' }).click();
  const combat = page.getByRole('region', { name: 'Combat' });
  await expect(combat.getByLabel('Scout’s target')).toHaveValue('sentry');
  await combat.getByRole('button', { name: 'Strike', exact: true }).click();
  const result = combat.getByText(/Scout → Storehouse Sentry · (miss|hit|critical) · d20/);
  await expect(result).toBeVisible();
  const saved = await result.textContent();
  expect(saved).toContain('+ 7 =');
  await expect(combat.getByRole('button', { name: 'Strike', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(result).toHaveText(saved!);
  await expect(combat.getByRole('button', { name: 'Strike', exact: true })).toHaveCount(0);
});
