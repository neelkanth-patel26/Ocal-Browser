const test = require('node:test');
const assert = require('node:assert/strict');
const { createRejectionHandler } = require('../google-signin.cjs');

test('Google Accounts skips ordinary page scripts and reports rejection once', () => {
    const source = require('node:fs').readFileSync(require.resolve('../preload.js'), 'utf8');
    const run = require('node:vm').compileFunction(source, ['window', 'location', 'document', 'MutationObserver', 'require']);
    const messages = [];
    const win = {};
    win.top = win;
    const location = new URL('https://accounts.google.com/v3/signin/identifier');
    let check;
    class Observer {
        constructor(callback) { check = callback; }
        observe() {}
        disconnect() { check = null; }
    }
    const document = { addEventListener: (_, cb) => cb(), querySelector: () => null };
    run(win, location, document, Observer, () => ({ ipcRenderer: { send: (...args) => messages.push(args) } }));
    assert.deepEqual(messages, []);
    location.pathname = '/v3/signin/deniedsigninrejected';
    check();
    assert.equal(check, null);
    assert.deepEqual(messages, [['google-signin-rejected']]);
});

function fixture(response, isDefault = true) {
    const actions = [];
    const senderFrame = { url: 'https://accounts.google.com/v3/signin/deniedsigninrejected?continue=https://example.org' };
    const sender = { mainFrame: senderFrame, isDestroyed: () => false };
    const handle = createRejectionHandler({
        app: { isDefaultProtocolClient: protocol => protocol === 'https' && isDefault },
        shell: { openExternal: async url => actions.push(['open', url]) },
        dialog: { showMessageBox: async () => { actions.push('asked'); return { response }; } },
        clipboard: { writeText: url => actions.push(url) }
    });
    return { actions, handle, sender, senderFrame };
}

test('opens only a fresh Google sign-in when another browser handles HTTPS', async () => {
    for (const [response, expected] of [[0, [['open', 'https://accounts.google.com/']]], [1, ['https://accounts.google.com/']], [2, []]]) {
        const f = fixture(response, false);
        await f.handle(f);
        assert.deepEqual(f.actions, ['asked', ...expected]);
    }
});

test('ignores unrelated origins and subframes', async () => {
    const f = fixture(0);
    await f.handle({ ...f, senderFrame: { ...f.senderFrame } });
    f.senderFrame.url = 'https://accounts.google.com.example.org/';
    await f.handle(f);
    assert.deepEqual(f.actions, []);
});

test('asks once and copies only the public address with consent', async () => {
    for (const [response, expected] of [[0, ['https://accounts.google.com/']], [1, []]]) {
        const f = fixture(response);
        await Promise.all([f.handle(f), f.handle(f)]);
        assert.deepEqual(f.actions, ['asked', ...expected]);
    }
});
