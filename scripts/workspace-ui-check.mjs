// Local fixture regression check. Requires Node.js and Chrome, no npm test dependency.
// Start frontend only: pnpm exec vite --host 127.0.0.1 --port 5185 --strictPort
// Run: node scripts/workspace-ui-check.mjs http://127.0.0.1:5185
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const rcodexVersion = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')).version;

const baseUrl = process.argv[2] ?? 'http://127.0.0.1:5185';
const chromePath = process.env.WORKSPACE_UI_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = await mkdtemp(join(tmpdir(), 'rcodex-workspace-ui-'));
const checks = [];
const pageErrors = [];
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-extensions', '--disable-sync', '--metrics-recording-only', '--mute-audio',
  '--window-size=1280,1100', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
let chromeErrors = '';
chrome.stderr.on('data', (chunk) => { chromeErrors = (chromeErrors + chunk.toString()).slice(-5000); });
let nextId = 1;
let bytes = Buffer.alloc(0);
let sessionId;
const pending = new Map();
chrome.on('error', (error) => {
  for (const task of pending.values()) task.reject(error);
  pending.clear();
});
chrome.stdio[4].on('data', (chunk) => {
  bytes = Buffer.concat([bytes, chunk]);
  let end;
  while ((end = bytes.indexOf(0)) !== -1) {
    const frame = bytes.subarray(0, end).toString();
    bytes = bytes.subarray(end + 1);
    if (!frame) continue;
    const message = JSON.parse(frame);
    if (message.id !== undefined) {
      const task = pending.get(message.id);
      if (!task) continue;
      pending.delete(message.id);
      clearTimeout(task.timer);
      if (message.error) task.reject(new Error(JSON.stringify(message.error)));
      else task.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails;
      pageErrors.push(detail.exception?.description ?? detail.text);
    }
  }
});
function call(method, params = {}, attached = true) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP timeout: ${method}; ${chromeErrors}`));
    }, 15000);
    pending.set(id, { resolve, reject, timer });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(attached && sessionId ? { sessionId } : {}) }) + '\0');
  });
}
async function evaluate(fn, ...args) {
  const result = await call('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`,
    awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(fn, ...args) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await evaluate(fn, ...args)) return;
    await delay(60);
  }
  throw new Error(`DOM wait timed out: ${fn.toString()} args=${JSON.stringify(args)}`);
}
function assert(name, condition, details = undefined) {
  const item = { name, passed: Boolean(condition), ...(details !== undefined ? { details } : {}) };
  checks.push(item);
  if (!condition) throw new Error(`Assertion failed: ${name} ${JSON.stringify(details ?? '')}`);
}
async function click(selector) {
  const clicked = await evaluate((value) => {
    const node = document.querySelector(value);
    if (!node || node.disabled) return false;
    node.click();
    return true;
  }, selector);
  if (!clicked) throw new Error(`No enabled element: ${selector}`);
}

async function navigate(query = '', reset = false) {
  if (reset) await evaluate(() => localStorage.removeItem('rcodex.fixture.workspaces'));
  await call('Page.navigate', { url: `${baseUrl}/?ui-fixture=1&no-failure=1&workspace-fixture=1${query}` });
  await waitFor(() => Boolean(document.querySelector('.space-channel-entry')) && Boolean(document.querySelector('[aria-label="新增隔离空间"]')));
  await delay(800);
}

const readBootColors = () => evaluate(() => {
  const loader = document.querySelector('.rcodex-LoadingOverlay-loader');
  const overlay = [...document.querySelectorAll('.rcodex-LoadingOverlay-overlay')]
    .find((item) => getComputedStyle(item).display !== 'none');
  const bar = loader?.firstElementChild;
  const reference = document.createElement('span');
  reference.style.color = 'var(--mantine-primary-color-filled)';
  reference.style.backgroundColor = 'color-mix(in srgb, var(--mantine-color-body) 75%, transparent)';
  document.body.append(reference);
  const actual = {
    bar: bar && getComputedStyle(bar).backgroundColor,
    backdrop: overlay && getComputedStyle(overlay).backgroundColor,
  };
  const referenceStyle = getComputedStyle(reference);
  const expected = { bar: referenceStyle.color, backdrop: referenceStyle.backgroundColor };
  reference.remove();
  return { actual, expected };
});

const tabs = () => evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.replace('●', '').trim()));
const selected = () => evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.replace('●', '').trim() ?? null);
async function selectTab(name) {
  const clicked = await evaluate((label) => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((node) => node.textContent.replace('●', '').trim() === label);
    if (!tab || tab.disabled) return false;
    tab.click(); return true;
  }, name);
  if (!clicked) throw new Error(`Unable to select tab ${name}`);
}
async function clickText(scope, text) {
  const clicked = await evaluate((selector, label) => {
    const node = [...document.querySelectorAll(selector + ' button')].find((button) => button.textContent.trim() === label);
    if (!node || node.disabled) return false;
    node.click(); return true;
  }, scope, text);
  if (!clicked) throw new Error(`No enabled button ${text} in ${scope}`);
}
async function openDeletion() {
  await click('[role="tab"][aria-selected="true"] .workspace-tab-delete');
  await waitFor(() => Boolean(document.querySelector('#workspace-delete-title')));
}
async function confirmDeletion(expectedCount) {
  await clickText('[aria-labelledby="workspace-delete-title"]', '确认永久删除');
  await waitFor((count) => document.querySelectorAll('[role="tab"]').length === count && !document.querySelector('#workspace-delete-title'), expectedCount);
}
const deleteCalls = () => evaluate(() => Number(document.documentElement.dataset.fixtureWorkspaceDeleteCalls ?? 0));
const readChannelTitleChips = () => evaluate(() => {
  const chips = [...document.querySelectorAll('.channel-row-title')].map((title) => {
    const badge = title.querySelector('.status-badge');
    const mark = title.querySelector('.current-mark');
    const badgeStyle = badge ? getComputedStyle(badge) : null;
    const markStyle = mark ? getComputedStyle(mark) : null;
    return {
      name: title.querySelector('strong')?.textContent?.trim() ?? '',
      badgeClass: badge?.className ?? '',
      badgeText: badge?.textContent?.trim() ?? '',
      badgeColor: badgeStyle?.color ?? '',
      badgeBg: badgeStyle?.backgroundColor ?? '',
      markColor: markStyle?.color ?? '',
      markBg: markStyle?.backgroundColor ?? '',
    };
  });
  return {
    theme: document.documentElement.dataset.theme ?? '',
    chips,
    ready: chips.find((chip) => chip.badgeClass.split(/\s+/).includes('ready')) ?? null,
    failed: chips.find((chip) => chip.badgeClass.split(/\s+/).includes('unauthorized') || chip.badgeClass.split(/\s+/).includes('unreachable') || chip.badgeClass.split(/\s+/).includes('degraded')) ?? null,
    login: chips.find((chip) => chip.markBg) ?? null,
  };
});
try {
  const target = await call('Target.createTarget', { url: 'about:blank' }, false);
  sessionId = (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId;
  await call('Runtime.enable');
  await call('Page.enable');
  await navigate('&boot=1');
  const lightBoot = await readBootColors();
  assert('light startup overlay uses the page color and current accent',
    lightBoot.actual.bar === lightBoot.expected.bar && lightBoot.actual.backdrop === lightBoot.expected.backdrop, lightBoot);
  await evaluate(() => {
    localStorage.setItem('rcodex.theme', 'system');
    localStorage.setItem('rcodex-accent', '#f76707');
  });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await navigate('&boot=1&hold-window-background=1');
  const orangeBoot = await readBootColors();
  assert('startup restores the saved accent', orangeBoot.actual.bar === orangeBoot.expected.bar
    && orangeBoot.actual.bar !== lightBoot.actual.bar, { lightBoot, orangeBoot });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await waitFor(() => document.documentElement.dataset.mantineColorScheme === 'dark'
    && getComputedStyle(document.body).backgroundColor === 'rgb(38, 38, 38)');
  const darkBoot = await readBootColors();
  assert('startup overlay follows a system theme change while visible', darkBoot.actual.bar === darkBoot.expected.bar
    && darkBoot.actual.backdrop === darkBoot.expected.backdrop && darkBoot.actual.backdrop !== orangeBoot.actual.backdrop
    && darkBoot.actual.bar !== orangeBoot.actual.bar, { orangeBoot, darkBoot });
  await evaluate(async () => {
    window.dispatchEvent(new Event('rcodex-fixture-window-background'));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const afterDelayedBackground = await readBootColors();
  assert('a delayed light background cannot overwrite the dark startup screen',
    afterDelayedBackground.actual.backdrop === darkBoot.actual.backdrop, { darkBoot, afterDelayedBackground });
  await evaluate(() => {
    localStorage.removeItem('rcodex.theme');
    localStorage.removeItem('rcodex-accent');
  });
  await call('Emulation.setEmulatedMedia', { features: [] });
  await navigate('&multiple-workspaces=1', true);
  assert('startup overlay dismisses when the workspace is ready',
    await evaluate(() => !document.querySelector('.rcodex-LoadingOverlay-root')));
  assert('fixed A-B-C order despite preferred-first snapshot', JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B', '隔离空间 C']));
  await waitFor(() => Boolean(document.querySelector('.channel-row-title .status-badge')));
  const lightChips = await readChannelTitleChips();
  assert('light channel title badges use theme tokens instead of fixed mint fills', Boolean(lightChips.ready && lightChips.failed && lightChips.login)
    && lightChips.theme === 'light'
    && lightChips.ready.badgeBg !== 'rgb(239, 250, 244)'
    && lightChips.login.markBg !== 'rgb(230, 245, 237)'
    && lightChips.ready.badgeBg !== lightChips.failed.badgeBg
    && lightChips.ready.badgeColor !== lightChips.failed.badgeColor, lightChips);
  await evaluate(() => localStorage.setItem('rcodex.theme', 'dark'));
  await navigate('&multiple-workspaces=1');
  await waitFor(() => document.documentElement.dataset.theme === 'dark' && Boolean(document.querySelector('.channel-row-title .status-badge.ready')) && getComputedStyle(document.body).backgroundColor === 'rgb(38, 38, 38)');
  const darkBodyBg = await evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkCardBg = await evaluate(() => {
    const card = document.querySelector('.channel-row');
    return card ? getComputedStyle(card).backgroundColor : '';
  });
  assert('dark theme page background matches the painted title bar color', darkBodyBg === 'rgb(38, 38, 38)', { darkBodyBg });
  assert('dark theme default surfaces share the same background as the page', darkCardBg === 'rgb(38, 38, 38)', { darkBodyBg, darkCardBg });
  const darkChips = await readChannelTitleChips();
  assert('dark theme recolors channel title badges while keeping status contrast', Boolean(darkChips.ready && darkChips.failed && darkChips.login)
    && darkChips.theme === 'dark'
    && darkChips.ready.badgeBg !== lightChips.ready.badgeBg
    && darkChips.ready.badgeColor !== lightChips.ready.badgeColor
    && darkChips.login.markBg !== lightChips.login.markBg
    && darkChips.ready.badgeBg !== darkChips.failed.badgeBg
    && darkChips.ready.badgeColor !== darkChips.failed.badgeColor, { lightChips, darkChips });
  await evaluate(() => localStorage.setItem('rcodex-accent', '#f76707'));
  await navigate('&multiple-workspaces=1');
  await waitFor(() => document.documentElement.dataset.theme === 'dark' && Boolean(document.querySelector('.channel-row-title .status-badge.ready')));
  const accentChips = await readChannelTitleChips();
  assert('accent color recolors ready badges and API login mark', Boolean(accentChips.ready && accentChips.login)
    && accentChips.ready.badgeColor !== darkChips.ready.badgeColor
    && accentChips.login.markColor !== darkChips.login.markColor, { darkChips, accentChips });
  await click('[aria-label="模型渠道"]');
  await waitFor(() => Boolean(document.querySelector('.provider-title .status-badge')));
  assert('channel drawer status badges follow the dark theme tokens', await evaluate(() => {
    const ready = document.querySelector('.provider-title .status-badge.ready');
    const failed = document.querySelector('.provider-title .status-badge.unauthorized, .provider-title .status-badge.degraded, .provider-title .status-badge.unreachable');
    if (!ready || !failed) return false;
    const readyStyle = getComputedStyle(ready);
    const failedStyle = getComputedStyle(failed);
    return readyStyle.backgroundColor !== 'rgb(239, 250, 244)'
      && readyStyle.backgroundColor !== failedStyle.backgroundColor
      && readyStyle.color !== failedStyle.color;
  }));
  await click('[aria-label="返回"]');
  await waitFor(() => Boolean(document.querySelector('.channel-row-title .status-badge')) && !document.querySelector('.provider-title'));
  await evaluate(() => {
    localStorage.setItem('rcodex.theme', 'light');
    localStorage.removeItem('rcodex-accent');
  });
  await navigate('&multiple-workspaces=1');
  await waitFor(() => document.documentElement.dataset.theme === 'light');
  const spaceB = await evaluate(() => JSON.parse(localStorage.getItem('rcodex.fixture.workspaces')).compositions.find((item) => item.launchPresetId === 'preset-managed-app-b'));
  for (const name of ['隔离空间 B', '隔离空间 C', '隔离空间 A', '隔离空间 C']) {
    await selectTab(name);
    await waitFor((label) => {
      const tab = document.querySelector('[role="tab"][aria-selected="true"]');
      return tab?.textContent.replace('●', '').trim() === label && ![...document.querySelectorAll('[role="tab"]')].some((item) => item.disabled);
    }, name);
    assert(`select ${name} preserves order`, JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B', '隔离空间 C']));
  }
  await navigate('&multiple-workspaces=1');
  assert('reload keeps slot order and selected space', JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B', '隔离空间 C']) && await selected() === '隔离空间 C');
  assert('deletion entry stays hidden until its tab is hovered', await evaluate(() => {
    const trash = document.querySelector('[role="tab"][aria-selected="true"] .workspace-tab-delete');
    return Boolean(trash) && !trash.classList.contains('is-disabled') && getComputedStyle(trash).visibility === 'hidden';
  }));
  const hoveredTab = await evaluate(() => {
    const tab = document.querySelector('[role="tab"][aria-selected="true"]');
    const rect = tab.getBoundingClientRect();
    return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
  });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoveredTab.x, y: hoveredTab.y });
  await delay(150);
  assert('hovering a deletable tab reveals its trash', await evaluate(() => {
    const trash = document.querySelector('[role="tab"][aria-selected="true"] .workspace-tab-delete');
    return getComputedStyle(trash).visibility === 'visible';
  }));
  await openDeletion();
  assert('permanent deletion confirmation names space and data', await evaluate(() => {
    const dialog = document.querySelector('[aria-labelledby="workspace-delete-title"]');
    return dialog.textContent.includes('隔离空间 C') && dialog.textContent.includes('无法撤销') && dialog.textContent.includes('完整请求档案') && dialog.textContent.includes('全局模型渠道与密钥');
  }));
  await clickText('[aria-labelledby="workspace-delete-title"]', '取消');
  await waitFor(() => !document.querySelector('#workspace-delete-title'));
  assert('cancel leaves all spaces and sends no deletion', await deleteCalls() === 0 && (await tabs()).length === 3);
  await openDeletion();
  await confirmDeletion(2);
  assert('confirm deletes only selected C and chooses lowest slot', JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B']) && await selected() === '隔离空间 A' && await deleteCalls() === 1);
  const spaceBAfter = await evaluate(() => JSON.parse(localStorage.getItem('rcodex.fixture.workspaces')).compositions.find((item) => item.launchPresetId === 'preset-managed-app-b'));
  assert('other space configuration stays unchanged', JSON.stringify(spaceB) === JSON.stringify(spaceBAfter));
  await click('[aria-label="新增隔离空间"]');
  await waitFor(() => document.querySelectorAll('[role="tab"]').length === 3 && !document.querySelector('[aria-label="新增隔离空间"]').disabled);
  assert('new space reuses empty slot C without renaming others', JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B', '隔离空间 C']));
  await openDeletion(); await confirmDeletion(2);
  await openDeletion(); await confirmDeletion(1);
  await openDeletion(); await confirmDeletion(0);
  assert('last space can be removed and leaves explicit empty state', await evaluate(() => document.body.textContent.includes('尚未配置工作区') && !document.querySelector('.workspace-tab-delete') && !document.querySelector('[aria-label="新增隔离空间"]').disabled));
  await navigate('&multiple-workspaces=1');
  assert('empty state survives reload without automatic recreation', (await tabs()).length === 0);
  await click('[aria-label="新增隔离空间"]');
  await waitFor(() => document.querySelectorAll('[role="tab"]').length === 1);
  assert('empty state can create a new empty A', await selected() === '隔离空间 A' && await evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('rcodex.fixture.workspaces'));
    return saved.presets.length === 1 && saved.compositions[0].models.length === 0 && saved.compositions[0].apiKeyProviderIds.length === 0;
  }));
  await navigate('&multiple-workspaces=1');
  await click('[aria-label="添加渠道"]');
  await waitFor(() => Boolean(document.querySelector('.channel-add-menu')));
  assert('unexposed channel stays listed but marked unavailable with hover hint', await evaluate(() => {
    const menu = document.querySelector('.channel-add-menu');
    const hints = [...(menu?.querySelectorAll('.disabled-hint') ?? [])];
    const spare = hints.find((node) => node.textContent.includes('Spare Relay'));
    const relay = [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])].find((node) =>
      node.textContent.includes('Team Relay'),
    );
    return Boolean(menu && spare && relay)
      && spare.textContent.includes('不可用')
      && (spare.getAttribute('aria-label') ?? '').includes('透出')
      && relay.textContent.includes('可用')
      && !relay.closest('.disabled-hint');
  }));
  await navigate('&multiple-workspaces=1&workspace-save-reject-unavailable=1', true);
  const beforeUnavailableSave = await evaluate(() => JSON.parse(localStorage.getItem('rcodex.fixture.workspaces')).compositions.find((item) => item.launchPresetId === 'preset-managed-app'));
  assert('fixture has an unavailable selected channel and model', beforeUnavailableSave.apiKeyProviderIds.includes('provider-primary') && beforeUnavailableSave.models.some((model) => model.sourceId === 'provider-primary'));
  await click('[aria-label="Team Relay 的模型"] input[type="checkbox"]');
  await waitFor(() => document.documentElement.dataset.fixtureWorkspaceSaveProviders !== undefined);
  await delay(150);
  assert('failed edit keeps an existing unavailable channel and its models', await evaluate((before) => {
    const submitted = JSON.parse(document.documentElement.dataset.fixtureWorkspaceSaveProviders);
    const submittedModels = JSON.parse(document.documentElement.dataset.fixtureWorkspaceSaveModels);
    const saved = JSON.parse(localStorage.getItem('rcodex.fixture.workspaces')).compositions.find((item) => item.launchPresetId === 'preset-managed-app');
    return submitted.includes('provider-primary') && submittedModels.some((model) => model.sourceId === 'provider-primary') && JSON.stringify(saved) === JSON.stringify(before);
  }, beforeUnavailableSave));
  await navigate('&multiple-workspaces=1', true);
  const openedRemove = await evaluate(() => {
    const row = [...document.querySelectorAll('.channel-row')].find((item) => item.textContent.includes('Primary API'));
    const button = [...(row?.querySelectorAll('button') ?? [])].find((item) => item.textContent.trim() === '移除');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!openedRemove) throw new Error('Unable to open removal for Primary API');
  await waitFor(() => Boolean(document.querySelector('.channel-remove-popover')));
  await clickText('.channel-remove-popover', '移除');
  await waitFor(() => {
    const saved = JSON.parse(localStorage.getItem('rcodex.fixture.workspaces'));
    const workspace = saved.compositions.find((item) => item.launchPresetId === 'preset-managed-app');
    return !workspace.apiKeyProviderIds.includes('provider-primary') && workspace.apiKeyProviderIds.includes('provider-relay');
  });
  assert('explicitly removing an unavailable channel keeps the other channel', true);
  await navigate('&multiple-workspaces=1', true);
  await click('[aria-label="设置"]');
  await waitFor(() => Boolean(document.querySelector('.settings-nav')));
  assert('settings nav omits model channels entry', await evaluate(() => {
    const labels = [...document.querySelectorAll('.settings-nav-item')].map((node) => node.textContent?.trim() ?? '');
    return labels.includes('外观') && labels.includes('关于') && !labels.includes('模型渠道')
      && !(document.querySelector('.settings-pane')?.textContent ?? '').includes('打开模型渠道');
  }));
  assert('brand row still opens model channels', await evaluate(() => Boolean(document.querySelector('[aria-label="模型渠道"]'))));
  assert('appearance settings expose theme, accent, and language controls', await evaluate(() => {
    const pane = document.querySelector('.settings-pane');
    return Boolean(pane?.querySelector('[aria-label="主题"]'))
      && Boolean(pane?.querySelector('[aria-label="强调色"]'))
      && Boolean(pane?.querySelector('[aria-label="界面语言"]'));
  }));
  await clickText('.settings-nav', 'Codex 运行偏好');
  await waitFor(() => document.querySelector('.settings-pane')?.textContent.includes('配置生效方式'));
  assert('runtime settings describe their actual version and permission limits', await evaluate(() => {
    const content = document.querySelector('.settings-pane')?.textContent ?? '';
    return content.includes('不同 Codex 版本可能有不同效果') && content.includes('命名权限方案') && !content.includes('按本机 Codex 版本收口写入');
  }));
  assert('settings content owns scrolling while pane keeps its height', await evaluate(() => {
    const pane = document.querySelector('.settings-pane');
    const title = document.querySelector('.settings-pane-title');
    const content = document.querySelector('.settings-pane-content');
    if (!pane || !title || !content) return false;
    const paneStyle = getComputedStyle(pane);
    const contentStyle = getComputedStyle(content);
    return paneStyle.overflow === 'hidden'
      && contentStyle.overflowY === 'auto'
      && pane.getBoundingClientRect().height > title.getBoundingClientRect().height;
  }));
  await clickText('.settings-nav', 'Gateway');
  await waitFor(() => document.querySelector('.settings-gateway-form')?.textContent.includes('推荐端口 43123'));
  assert('gateway settings expose loopback port editing', await evaluate(() => {
    const input = document.querySelector('.settings-gateway-form input');
    const description = document.querySelector('.settings-pane-content')?.textContent ?? '';
    return Boolean(input) && description.includes('127.0.0.1') && description.includes('保存端口');
  }));
  await navigate('&multiple-workspaces=1&gateway-active=1', true);
  await click('[aria-label="设置"]');
  await waitFor(() => Boolean(document.querySelector('.settings-nav')));
  await clickText('.settings-nav', 'Gateway');
  await waitFor(() => document.querySelector('.settings-gateway-form')?.textContent.includes('推荐端口 43123'));
  assert('gateway port is disabled while an instance is active', await evaluate(() => {
    const input = document.querySelector('.settings-gateway-form input');
    return Boolean(input?.disabled) && (document.querySelector('.settings-pane-content')?.textContent ?? '').includes('请先停止所有隔离实例');
  }));
  await navigate('&multiple-workspaces=1', true);
  await click('[aria-label="设置"]');
  await waitFor(() => Boolean(document.querySelector('.settings-nav')));
  await clickText('.settings-nav', '关于');
  await waitFor(() => document.querySelector('.settings-pane')?.textContent.includes('R Codex 是 Codex 的本机多渠道路由控制面'));
  assert('about settings explain product ownership and versions', await evaluate((expectedVersion) => {
    const content = document.querySelector('.settings-pane')?.textContent ?? '';
    return content.includes('R Codex 版本') && content.includes(expectedVersion)
      && content.includes('本机 Codex CLI') && content.includes('本机 Codex App') && content.includes('打开发布页');
  }, rcodexVersion));
  await navigate('&multiple-workspaces=1&probe-degraded=1');
  await click('[aria-label="添加渠道"]');
  await waitFor(() => Boolean(document.querySelector('.channel-add-menu')));
  assert('degraded upstream with exposed gpt is blocked with upstream http reason', await evaluate(() => {
    const hints = [...document.querySelectorAll('.channel-add-menu .disabled-hint')];
    const degraded = hints.find((node) => node.textContent.includes('Degraded Relay'));
    const spare = hints.find((node) => node.textContent.includes('Spare Relay'));
    return (
      Boolean(degraded && spare) &&
      Boolean(degraded.querySelector(".channel-menu-row--disabled")) &&
      degraded.textContent.includes("不可用") &&
      (degraded.getAttribute("aria-label") ?? "").includes("上游 HTTP")
    );
  }));
  await navigate('&multiple-workspaces=1&workspace-active=1', true);
  assert('active orphaned CLI prevents workspace deletion', await evaluate(() => {
    const trash = document.querySelector('[role="tab"][aria-selected="true"] .workspace-tab-delete');
    return Boolean(trash?.classList.contains('is-disabled')) && getComputedStyle(trash).display === 'none' && Boolean(trash?.getAttribute('aria-label')?.includes('先停止'));
  }));
  await navigate('&multiple-workspaces=1&workspace-selection-error=1', true);
  await selectTab('隔离空间 B');
  await delay(350);
  await waitFor(() => ![...document.querySelectorAll('[role="tab"]')].some((item) => item.disabled));
  assert('failed selection rolls back to previous space without reordering', await selected() === '隔离空间 A' && JSON.stringify(await tabs()) === JSON.stringify(['隔离空间 A', '隔离空间 B', '隔离空间 C']));
  await navigate('&multiple-workspaces=1&workspace-delete-error=1', true);
  await openDeletion();
  await clickText('[aria-labelledby="workspace-delete-title"]', '确认永久删除');
  await waitFor(() => document.querySelector('[aria-labelledby="workspace-delete-title"]')?.textContent.includes('删除未完成'));
  assert('failed deletion keeps space and explains partial deletion/retry', (await tabs()).length === 3 && await evaluate(() => {
    const dialog = document.querySelector('[aria-labelledby="workspace-delete-title"]');
    return dialog.textContent.includes('测试目录暂不可用') && dialog.textContent.includes('部分数据可能无法恢复') && [...dialog.querySelectorAll('button')].some((button) => button.textContent.trim() === '确认永久删除' && !button.disabled);
  }));
  assert('no uncaught browser errors', pageErrors.length === 0, pageErrors);
  console.log(JSON.stringify({ passed: true, checks }, null, 2));
} catch (error) {
  let pageText = '';
  try { pageText = await evaluate(() => document.body.innerText.slice(0, 6000)); } catch {}
  console.log(JSON.stringify({ passed: false, error: String(error), checks, pageErrors, pageText, chromeErrors }, null, 2));
  process.exitCode = 1;
} finally {
  for (const task of pending.values()) clearTimeout(task.timer);
  pending.clear();
  if (chrome.exitCode === null) {
    chrome.kill('SIGTERM');
    await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), delay(2000)]);
    if (chrome.exitCode === null) chrome.kill('SIGKILL');
  }
  await rm(profile, { recursive: true, force: true });
}
