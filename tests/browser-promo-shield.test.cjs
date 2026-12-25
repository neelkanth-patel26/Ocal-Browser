const test = require('node:test');
const assert = require('node:assert/strict');
const { isPromoSearchPage, injectBrowserPromoShield, BROWSER_PROMO_CLEANER_SCRIPT } = require('../browser-promo-shield');

test('Google sign-in must keep its Chrome guest-mode help link and form', () => {
    const href = 'https://accounts.google.com/v3/signin/identifier?continue=https://www.google.com/search?q=test';
    const calls = [];
    injectBrowserPromoShield({
        isDestroyed: () => false,
        getURL: () => href,
        insertCSS: async () => calls.push('css'),
        executeJavaScript: async () => calls.push('script')
    });
    assert.deepEqual(calls, []);
    // A navigation can also finish between checking the URL and running the script.
    const document = { querySelectorAll: () => { calls.push('scan'); return []; } };
    new Function('window', 'document', BROWSER_PROMO_CLEANER_SCRIPT)({ location: new URL(href) }, document);
    assert.deepEqual(calls, []);
});

test('only search origins and Google search paths receive promo filtering', () => {
    for (const url of ['https://www.google.com/search?q=test', 'https://google.co.in/', 'https://search.brave.com/search', 'https://duckduckgo.com/']) {
        assert.equal(isPromoSearchPage(url), true, url);
    }
    for (const url of ['https://myaccount.google.com/', 'https://www.google.com/recaptcha/', 'https://accounts.google.com/', 'https://example.org/?next=https://www.google.com/', 'file:///search']) {
        assert.equal(isPromoSearchPage(url), false, url);
    }
});
