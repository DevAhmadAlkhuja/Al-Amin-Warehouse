const assert = require('node:assert/strict');
const { dirname, resolve } = require('node:path');
const { _electron: electron } = require('playwright');

// Use the packaged executable directly, with no working-tree app argument or working directory.
async function launchDesktop(profile, extraArgs = [], forceHeadless = false) {
  const configuredExe = process.env.IT_INVENTORY_TEST_PACKAGED_EXE;
  const executablePath = configuredExe ? resolve(configuredExe) : require('electron');
  const args = [`--user-data-dir=${profile}`, ...extraArgs];
  if (forceHeadless || process.env.IT_INVENTORY_TEST_HEADLESS === '1') args.push('--ozone-platform=headless');
  if (!configuredExe) args.push(resolve(process.env.IT_INVENTORY_TEST_APP || '.'));
  const desktop = await electron.launch({
    executablePath, args, ...(configuredExe ? { cwd: dirname(executablePath) } : {}),
    chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
  });
  if (configuredExe) {
    try {
      assert.equal(await desktop.evaluate(({ app }) => app.isPackaged), true);
    } catch (error) {
      await desktop.close();
      throw error;
    }
  }
  return desktop;
}
module.exports = { launchDesktop };
