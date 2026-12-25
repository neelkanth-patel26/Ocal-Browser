'use strict';

// Run with node --test scripts/ai-tabs.test.cjs. Load the registered handlers
// without starting Electron or touching the user's actual tabs and settings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const main = fs.readFileSync(require.resolve('../main.js'), 'utf8');
const agent = new vm.Script(main.slice(main.indexOf('function parseTabStep('),
    main.indexOf('async function professionalizeEmail(')));

function browser() {
    const handlers = new Map();
    const tabs = [1, 2, 3].map(id => ({ id, url: 'https://example.org/' + id + '?private=1' }));
    const context = {
        URL, console, activeViewId: 1, userSettings: {}, aiSidebarView: null,
        ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
        setActiveTab: id => { context.activeViewId = id; },
        saveSettings() {}, broadcastSettings() {},
        views: tabs.map(tab => ({
            id: tab.id,
            view: { webContents: {
                isDestroyed: () => false,
                getURL: () => tab.url,
                getTitle: () => 'Page ' + tab.id,
                setAudioMuted: value => { tab.muted = value; },
                executeJavaScriptInIsolatedWorld: async () => 'Evidence from page ' + tab.id
            } }
        }))
    };
    agent.runInNewContext(context);
    return { context, tabs, ask: query => handlers.get('ai-agent-execute')({}, query) };
}

test('steps target the newly selected tab and stop on failure', async () => {
    const { context, tabs, ask } = browser();
    const result = await ask('Switch to tab 2 then mute it then bookmark this page');
    assert.equal(result.text.split('\n').length, 3);
    assert.equal(tabs[1].muted, true);
    assert.equal(context.userSettings.bookmarks[0].url, tabs[1].url);
    assert.match((await ask('Switch to tab 99 then unmute it')).text, /Stopped/);
    assert.equal(tabs[1].muted, true);
});

test('a partly supported chain never runs its first step', async () => {
    const { tabs, ask } = browser();
    assert.match((await ask('mute this tab then clear history')).text, /Nothing ran/);
    assert.equal(tabs[0].muted, undefined);
});

test('page mode uses only selected evidence and never executes commands', async () => {
    const { context, tabs, ask } = browser();
    let prompt;
    context.queryLocalLLM = async text => {
        prompt = text;
        return 'Comparison [ACTION:{"command":"mute-tab"}]';
    };
    const result = await ask({ query: 'Compare mute settings', attachedTabs: tabs.slice(1) });
    assert.match(prompt, /Evidence from page 2/);
    assert.match(prompt, /Evidence from page 3/);
    assert.doesNotMatch(prompt, /private=1|Evidence from page 1|BROWSER AGENT TOOL CALLING/);
    assert.equal(result.text, 'Comparison');
    assert.deepEqual(Array.from(result.actions, a => a.sourceId), [2, 3]);
    assert.equal(tabs[0].muted, undefined);
});

test('a changed page never falls back to the active tab', async () => {
    const { tabs, ask } = browser();
    const old = { ...tabs[1] };
    tabs[1].url += '#changed';
    assert.match((await ask({ query: 'Summarize', attachedTabs: [old] })).error, /changed/);
});

test('unavailable model returns excerpts without an alternate provider', async () => {
    const { context, tabs, ask } = browser();
    context.userSettings.aiEngine = 'openai';
    const result = await ask({ query: 'Compare', attachedTabs: tabs.slice(1) });
    assert.match(result.text, /excerpts/);
    assert.match(result.text, /Evidence from page 3/);
});
