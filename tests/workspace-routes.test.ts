import assert from 'node:assert/strict';
import test from 'node:test';
import { canOpenWorkspace, workspaceParent, workspaceRoutes } from '../src/workspaceRoutes';

test('workspace groups expose only the pages that match the signed-in role', () => {
  for (const view of Object.keys(workspaceRoutes) as (keyof typeof workspaceRoutes)[]) {
    assert.equal(canOpenWorkspace(view, undefined), false);
    assert.equal(canOpenWorkspace(view, 'admin'), true);
  }
  assert.equal(canOpenWorkspace('backups', 'technician'), false);
  assert.equal(canOpenWorkspace('audit', 'technician'), true);
  assert.equal(canOpenWorkspace('reports', 'viewer'), true);
  assert.equal(canOpenWorkspace('edit', 'viewer'), false);
  assert.equal(canOpenWorkspace('details', 'viewer'), true);
  assert.equal(workspaceParent('edit'), 'add');
  assert.equal(workspaceParent('details'), 'inventory');
});
